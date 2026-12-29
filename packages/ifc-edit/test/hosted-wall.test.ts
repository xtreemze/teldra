import { IfcFurnitureEditor } from "@teldra/application";
import { frameStoreyPlan, overlayWallChanges, projectStoreyPlan, type ElementMesh } from "@teldra/projection";
import { beforeAll, expect, it } from "vite-plus/test";
import { IfcAPI } from "web-ifc";
import { emitIfcForValidation } from "./emit-ifc.js";
import hosted from "../../../fixtures/ifc/hosted-openings/building.ifc?raw";
import { changedWallSceneElements, createIfcWallAdapter, readPlanSource, readWall, tessellateElements, type WallGeometry } from "../src/index.js";

const encode = (text: string) => new TextEncoder().encode(text);
const bytes = encode(hosted);
const wall = "0TeldraWallAAAAAAAAAA1";
const neighbour = "0TeldraWallBBBBBBBBBB1";
const door = "0TeldraDoorA1111111111";
const windowId = "0TeldraWindowB11111111";
const storey = "0TeldraStoreyAAAAAAAA1";
const target: WallGeometry = { start: [2, 2], end: [2, 6], thickness: 0.2, height: 2.5, elevation: 0 };
const moved = { kind: "update", globalId: wall, geometry: target } as const;

let api: IfcAPI;
beforeAll(async () => { api = new IfcAPI(); await api.Init(); });

function editor(input: Uint8Array = bytes) {
  return new IfcFurnitureEditor(input, {
    walls: createIfcWallAdapter(api),
    read() { throw new Error("Unexpected furniture read"); },
    write() { throw new Error("Unexpected furniture write"); },
  });
}

function meshVolume(mesh: ElementMesh): number {
  let volume = 0;
  for (const { positions, indices } of mesh.parts) {
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i]! * 3, indices[i + 1]! * 3, indices[i + 2]! * 3] as const;
      volume += positions[a]! * (positions[b + 1]! * positions[c + 2]! - positions[b + 2]! * positions[c + 1]!)
        + positions[a + 1]! * (positions[b + 2]! * positions[c]! - positions[b]! * positions[c + 2]!)
        + positions[a + 2]! * (positions[b]! * positions[c + 1]! - positions[b + 1]! * positions[c]!);
    }
  }
  return Math.abs(volume / 6);
}

function minimum(mesh: ElementMesh, axis: number) {
  return Math.min(...mesh.parts.flatMap(p => [...p.positions].filter((_, i) => i % 3 === axis)));
}

it("moves and rotates the host, keeps both cuts and projected filling identities, and replays one history entry", () => {
  const instance = editor();
  const adapter = createIfcWallAdapter(api);
  const changes = adapter.plan(bytes, moved);
  expect(changes.map(c => c.globalId)).toEqual([wall, neighbour]);
  expect(changes[0]?.hostedOpenings?.map(o => o.fillingGlobalId)).toEqual([door, windowId]);

  const source = readPlanSource(api, bytes);
  const viewport = frameStoreyPlan(source, storey, { width: 640, height: 480 });
  const identities = { canonicalIdByGlobalId: new Map([[wall, "wall:a"], [door, "door:a"], [windowId, "window:b"]]) };
  const draft = overlayWallChanges(projectStoreyPlan(source, storey, viewport, identities), changes);
  expect(instance.bytes).toEqual(bytes);
  expect(instance.history.undoDepth).toBe(0);
  instance.editWall(moved);
  expect(instance.history.undoDepth).toBe(1);
  expect(instance.lastAffectedGlobalIds).toEqual([wall, door, windowId, neighbour]);
  const edited = instance.bytes;
  emitIfcForValidation("hosted-door-window-wall-move", edited, {
    source: "fixtures/ifc/hosted-openings/building.ifc",
    walls: { [wall]: { volume: 1.568, bbox: [1.8, 2, 0, 2, 6, 2.5] } },
  });
  expect(changedWallSceneElements(api, bytes, edited)).toEqual([wall, neighbour, door, windowId]);

  const reopened = editor(edited);
  const next = readPlanSource(api, reopened.bytes);
  const plan = projectStoreyPlan(next, storey, viewport, identities);
  expect(plan.openings.map(o => [o.fillingCanonicalId, o.hostWallGlobalId])).toEqual([["door:a", wall], ["window:b", wall]]);
  expect(plan.openings.map(o => o.ifcGlobalId)).toEqual(source.openings.map(o => o.globalId));
  for (const [i, opening] of plan.openings.entries()) {
    opening.footprint.flat().forEach((value, j) => expect(value).toBeCloseTo(draft.openings[i]!.footprint.flat()[j]!, 8));
  }
  expect(readWall(api, edited, neighbour).start).toEqual([2, 6]);

  // Both void/fill relations and the placement chains are the same IFC entities after serializing and parsing.
  const geometry = (data: Uint8Array) => {
    const id = api.OpenModel(data);
    try {
      return [92, 102, 110, 113, 116, 119, 129, 137, 140, 143, 146].map(line => api.GetRawLineData(id, line));
    } finally { api.CloseModel(id); }
  };
  expect(geometry(edited)).toEqual(geometry(bytes));
  const meshes = tessellateElements(api, reopened.bytes, [wall, door, windowId]);
  expect(meshVolume(meshes.get(wall)!)).toBeCloseTo(1.568, 4);
  expect(minimum(meshes.get(door)!, 1)).toBeCloseTo(2.6, 5);
  expect(minimum(meshes.get(windowId)!, 1)).toBeCloseTo(4.2, 5);
  expect(minimum(meshes.get(windowId)!, 2)).toBeCloseTo(0.9, 5);
  expect(instance.undo()).toBe(true);
  expect(instance.bytes).toEqual(bytes);
  expect(instance.lastAffectedGlobalIds).toContain(door);
  expect(instance.redo()).toBe(true);
  expect(instance.bytes).toEqual(edited);
  expect(instance.lastAffectedGlobalIds).toContain(windowId);
});

it.each([
  ["end clearance", hosted, { end: [2, 4.905] }, "opening-clearance"],
  ["head clearance", hosted, { height: 2.005 }, "opening-clearance"],
  ["host thickness", hosted, { thickness: 0.22 }, "hosted-wall-dimension"],
  ["host elevation", hosted, { elevation: 3 }, "hosted-wall-dimension"],
  ["cross-storey filling", hosted.replace("(#40,#57,#74,#91,#116,#143),#17", "(#40,#57,#74,#91,#116),#17").replace(
    "ENDSEC;\nEND-ISO", "#150=IFCBUILDINGSTOREY('0TeldraOtherStorey1111',$,'Other',$,$,#23,$,$,$,$);\n#151=IFCRELCONTAINEDINSPATIALSTRUCTURE('0TeldraOtherContain111',$,$,$,(#143),#150);\nENDSEC;\nEND-ISO"), {}, "hosted-opening"],
  ["sibling clearance", hosted.replace("(2.2,-0.01,0.9)", "(1.405,-0.01,0.9)"), {}, "opening-clearance"],
  ["shallow cut", hosted.replace("0.8,0.22);", "0.8,0.19);"), {}, "opening-clearance"],
  ["recess", hosted.replace("'Door opening',$,$,#102,#108,$,.OPENING.", "'Door opening',$,$,#102,#108,$,.RECESS."), {}, "hosted-opening"],
  ["absolutely placed fill", hosted.replace("IFCLOCALPLACEMENT(#102,#112)", "IFCLOCALPLACEMENT(#23,#112)"), {}, "hosted-opening"],
  ["shared host placement", hosted.replace("#62=IFCLOCALPLACEMENT(#23,#61)", "#62=IFCLOCALPLACEMENT(#28,#61)"), {}, "shared-geometry"],
  ["representation-less filler", hosted.replace("#113,#118,$,2.0,0.8", "#113,$,$,2.0,0.8"), {}, "hosted-opening"],
  ["non-rectangular cut", hosted.replace("IFCRECTANGLEPROFILEDEF(.AREA.,$,#104,0.8,0.22)", "IFCCIRCLEPROFILEDEF(.AREA.,$,#104,0.11)"), {}, "hosted-opening"],
  ["two fills", hosted.replace("#119=IFCRELFILLSELEMENT", "#148=IFCRELFILLSELEMENT('0TeldraExtraFill111111',$,$,$,#109,#143);\n#119=IFCRELFILLSELEMENT"), {}, "hosted-opening"],
] as const)("rejects %s without writing or creating history", (_case, input, patch, code) => {
  const inputBytes = encode(input);
  const instance = editor(inputBytes);
  const op = { ...moved, geometry: { ...target, ...patch } };
  expect(() => createIfcWallAdapter(api).plan(inputBytes, op)).toThrow(expect.objectContaining({ code }));
  expect(() => instance.editWall(op)).toThrow(expect.objectContaining({ code }));
  expect(instance.bytes).toEqual(inputBytes);
  expect(instance.history.undoDepth).toBe(0);
});

it("validates a hosted wall when it is moved by the connected-wall tool", () => {
  const instance = editor();
  const other = readWall(api, bytes, neighbour);
  const op = { kind: "update", globalId: neighbour, geometry: { ...other, start: [2.8, 0] } } as const;
  expect(() => instance.editWall(op)).toThrow(expect.objectContaining({ code: "opening-clearance" }));
  expect(instance.bytes).toEqual(bytes);
  instance.editWall({ ...op, geometry: { ...other, start: [4, 1] } });
  expect(instance.lastAffectedGlobalIds).toEqual([neighbour, wall, door, windowId]);
});

it("refuses deletion of a wall that still hosts a door or window", () => {
  const instance = editor();
  expect(() => instance.editWall({ kind: "remove", globalId: wall })).toThrow(expect.objectContaining({ code: "hosted-opening" }));
  expect(instance.bytes).toEqual(bytes);
});
