import { beforeAll, describe, expect, it } from "vite-plus/test";
import fixture from "../../../fixtures/ifc/connected-walls/building.ifc?raw";
import { IfcAPI } from "web-ifc";
import { IfcWallEditor, type IfcWallAdapter } from "@teldra/application";
import { createIfcWallAdapter } from "../src/index.js";
import { emitIfcForValidation } from "./emit-ifc.js";

const SOURCE = "fixtures/ifc/connected-walls/building.ifc";

const A = "0TeldraWallAAAAAAAAAA1", B = "0TeldraWallBBBBBBBBBB1", C = "0TeldraWallCCCCCCCCCC1", D = "0TeldraWallDDDDDDDDDD1";
const STOREY = "0TeldraStoreyAAAAAAAA1", NEW = "0TeldraNewWallAAAAAAA1";
const bytes = new TextEncoder().encode(fixture);
const geom = (sx: number, sy: number, ex: number, ey: number) => ({ start: [sx, sy] as const, end: [ex, ey] as const, thickness: 0.2, height: 2.5, elevation: 0 });
let adapter: IfcWallAdapter;
beforeAll(async () => { const api = new IfcAPI(); await api.Init(); adapter = createIfcWallAdapter(api); });

describe("IfcWallEditor over the real IFC wall writer", () => {
  it("moves a connected endpoint; undo restores byte-identical IFC and redo reapplies", () => {
    const editor = new IfcWallEditor(bytes, adapter);
    const preview = editor.preview({ kind: "update", globalId: A, geometry: geom(0, 0, 4, 1) });
    expect(preview.changes.map((c) => c.globalId)).toEqual([A, B]);
    expect([...editor.bytes]).toEqual([...bytes]);
    editor.apply({ kind: "update", globalId: A, geometry: geom(0, 0, 4, 1) });
    expect(editor.read(B).start[1]).toBeCloseTo(1);
    const edited = [...editor.bytes];
    emitIfcForValidation("wall-move-connected-endpoint", editor.bytes, {
      source: SOURCE, walls: { [A]: { volume: Math.hypot(4, 1) * 0.2 * 2.5,
        // Wall thickness extends to the left of the (0,0)->(4,1) axis: offset 0.2 * (-1,4)/hypot(4,1).
        bbox: [-0.2 / Math.hypot(4, 1), 0, 0, 4, 1 + (0.2 * 4) / Math.hypot(4, 1), 2.5] } },
    });
    expect(edited).not.toEqual([...bytes]);
    expect(editor.undo()).toBe(true);
    expect([...editor.bytes]).toEqual([...bytes]);
    expect(editor.redo()).toBe(true);
    expect([...editor.bytes]).toEqual(edited);
  });
  it("creates a wall on the storey that IfcOpenShell can measure", () => {
    const editor = new IfcWallEditor(bytes, adapter);
    editor.apply({ kind: "create", globalId: NEW, storeyGlobalId: STOREY, name: "New", geometry: geom(0, 8, 5, 8) });
    emitIfcForValidation("wall-create", editor.bytes, {
      source: SOURCE, allowedAdded: [NEW], walls: { [NEW]: { volume: 5 * 0.2 * 2.5, bbox: [0, 8, 0, 5, 8.2, 2.5] } },
    });
  });
  it("rejects unsupported edits with no change to bytes or history", () => {
    const editor = new IfcWallEditor(bytes, adapter);
    expect(() => editor.apply({ kind: "update", globalId: D, geometry: geom(0, 5, 3, 6) })).toThrow(/opening/);
    expect(() => editor.apply({ kind: "update", globalId: A, geometry: geom(0, 0, 0, 0) })).toThrow(/length/);
    expect(() => editor.apply({ kind: "remove", globalId: A })).toThrow(/relationship/);
    expect([...editor.bytes]).toEqual([...bytes]);
    expect(editor.history).toMatchObject({ revision: 0, canUndo: false });
  });
  it("batches create + update + remove as one atomic undo unit", () => {
    const editor = new IfcWallEditor(bytes, adapter);
    editor.apply([
      { kind: "create", globalId: NEW, storeyGlobalId: STOREY, name: "New", geometry: geom(0, 8, 5, 8) },
      { kind: "update", globalId: C, geometry: geom(10, 1, 12, 1) },
      { kind: "remove", globalId: NEW },
    ]);
    expect(editor.history.undoDepth).toBe(1);
    expect(editor.read(C).start[1]).toBeCloseTo(1);
    emitIfcForValidation("wall-batch-create-update-remove", editor.bytes, {
      source: SOURCE, walls: { [C]: { volume: 2 * 0.2 * 2.5, bbox: [10, 1, 0, 12, 1.2, 2.5] } },
    });
    editor.undo();
    expect([...editor.bytes]).toEqual([...bytes]);
  });
  it("rolls back a batch whose later operation fails", () => {
    const editor = new IfcWallEditor(bytes, adapter);
    expect(() => editor.apply([
      { kind: "update", globalId: C, geometry: geom(10, 1, 12, 1) },
      { kind: "update", globalId: B, geometry: { ...geom(4, 0, 4, 3), thickness: 0 } },
    ])).toThrow();
    expect([...editor.bytes]).toEqual([...bytes]);
    expect(editor.history.canUndo).toBe(false);
  });
});
