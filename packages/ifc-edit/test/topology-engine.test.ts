import { describe, expect, it } from "vite-plus/test";
import fixture from "../../../fixtures/ifc/connected-walls/building.ifc?raw";
import { IfcWallEditor, type IfcWallAdapter, type IfcWallChange, type IfcWallOperation } from "@teldra/application";
import {
  TopologyEngineError, createPreparedWallAdapter, createWorkerTopologyEngine, editWithFallback,
  type WorkerLike, type WorkerReply, type WorkerRequest,
} from "../src/index.js";

const EDITS = [{ globalId: "0TeldraWallAAAAAAAAAA1", length: 6 }];

/** Fake worker: scripted replies, records everything it receives. */
function fakeWorker(script: (request: WorkerRequest) => WorkerReply | null) {
  const log: WorkerRequest[] = [];
  const state = { created: 0, terminated: 0 };
  const create = (): WorkerLike => {
    state.created++;
    const w: WorkerLike = {
      onmessage: null, onerror: null,
      postMessage(message) { log.push(message); const reply = script(message); if (reply) queueMicrotask(() => w.onmessage?.({ data: reply })); },
      terminate() { state.terminated++; },
    };
    return w;
  };
  return { create, log, state };
}
const echoUpper = (r: WorkerRequest): WorkerReply =>
  r.type === "init" ? { id: r.id, type: "ready", timings: { coldStartMs: 1 } }
    : { id: r.id, type: "result", bytes: new TextEncoder().encode(new TextDecoder().decode(r.bytes).toUpperCase()).buffer as ArrayBuffer, evidence: { ok: true } };

describe("worker topology engine client", () => {
  it("is lazy: no worker exists until the first edit, then one worker serves all edits", async () => {
    const f = fakeWorker(echoUpper);
    const engine = createWorkerTopologyEngine(f.create);
    expect(f.state.created).toBe(0);
    const input = new TextEncoder().encode("abc");
    const a = await engine.edit(input, EDITS);
    await engine.edit(input, EDITS);
    expect(new TextDecoder().decode(a.bytes)).toBe("ABC");
    expect(f.state.created).toBe(1);
    expect(f.log.filter((m) => m.type === "init")).toHaveLength(1);
  });

  it("never mutates or transfers the caller's bytes", async () => {
    const f = fakeWorker(echoUpper);
    const engine = createWorkerTopologyEngine(f.create);
    const input = new TextEncoder().encode("keep");
    await engine.edit(input, EDITS);
    expect(new TextDecoder().decode(input)).toBe("keep");
    expect(input.buffer.byteLength).toBeGreaterThan(0); // not detached by a transfer
  });

  it("maps worker errors to typed codes and lets a later edit retry init after a failed load", async () => {
    let attempt = 0;
    const f = fakeWorker((r) => r.type === "init"
      ? (++attempt === 1 ? { id: r.id, type: "error", code: "download-failed", message: "offline" } : { id: r.id, type: "ready" })
      : { id: r.id, type: "result", bytes: new ArrayBuffer(1) });
    const engine = createWorkerTopologyEngine(f.create);
    await expect(engine.edit(new Uint8Array(1), EDITS)).rejects.toMatchObject({ code: "download-failed" });
    expect(f.state.terminated).toBe(1);
    await expect(engine.edit(new Uint8Array(1), EDITS)).resolves.toBeDefined();
    expect(f.state.created).toBe(2);
  });

  it("rejects pending calls as terminated on dispose", async () => {
    const f = fakeWorker(() => null);
    const engine = createWorkerTopologyEngine(f.create);
    const pending = engine.edit(new Uint8Array(1), EDITS);
    engine.dispose();
    await expect(pending).rejects.toMatchObject({ code: "terminated" });
  });

  it("reports unavailable when workers cannot be constructed", async () => {
    const engine = createWorkerTopologyEngine(() => { throw new Error("no Worker"); });
    await expect(engine.ensureReady()).rejects.toBeInstanceOf(TopologyEngineError);
  });
});

describe("editWithFallback", () => {
  const failing = () => fakeWorker((r) => ({ id: r.id, type: "error", code: "engine-failed", message: "boom" }));
  it("returns unsupported with the input bytes untouched when no fallback exists", async () => {
    const input = new TextEncoder().encode("canonical");
    const out = await editWithFallback(createWorkerTopologyEngine(failing().create), input, EDITS);
    expect(out.kind).toBe("unsupported");
    expect(out.bytes).toBe(input);
  });
  it("uses the TypeScript fallback on a copy when the engine fails", async () => {
    const input = new TextEncoder().encode("canonical");
    const out = await editWithFallback(createWorkerTopologyEngine(failing().create), input, EDITS, (b) => { b[0] = 0; return b; });
    expect(out.kind).toBe("fallback");
    expect(new TextDecoder().decode(input)).toBe("canonical");
  });
  it("falls back to unsupported when the fallback itself throws", async () => {
    const input = new Uint8Array([1, 2]);
    const out = await editWithFallback(createWorkerTopologyEngine(failing().create), input, EDITS, () => { throw new Error("nope"); });
    expect(out.kind).toBe("unsupported");
  });
});

describe("prepared adapter on the IfcWallEditor seam", () => {
  const A = "0TeldraWallAAAAAAAAAA1";
  const bytes = new TextEncoder().encode(fixture);
  const op: IfcWallOperation = { kind: "update", globalId: A, geometry: { start: [0, 0], end: [6, 0], thickness: 0.2, height: 2.5, elevation: 0 } };
  const base: IfcWallAdapter = { read: () => { throw new Error("unused"); }, plan: () => [], apply: () => { throw new Error("unused"); } };
  const changes: IfcWallChange[] = [{ globalId: A, kind: "updated", cause: "requested", before: null, after: op.kind === "update" ? op.geometry : null }];

  it("applies the engine bytes, undoes byte-identically and redoes the engine bytes", () => {
    const engineOutput = new TextEncoder().encode(fixture + "\n/* engine result */");
    const editor = new IfcWallEditor(bytes, createPreparedWallAdapter(base, { input: bytes, output: engineOutput, changes }));
    editor.apply(op);
    expect([...editor.bytes]).toEqual([...engineOutput]);
    expect(editor.undo()).toBe(true);
    expect([...editor.bytes]).toEqual([...bytes]);
    expect(editor.redo()).toBe(true);
    expect([...editor.bytes]).toEqual([...engineOutput]);
  });
  it("refuses a stale prepared result and leaves history untouched", () => {
    const stale = new TextEncoder().encode("different");
    const editor = new IfcWallEditor(bytes, createPreparedWallAdapter(base, { input: stale, output: stale, changes }));
    expect(() => editor.apply(op)).toThrow(/stale/);
    expect([...editor.bytes]).toEqual([...bytes]);
    expect(editor.history.canUndo).toBe(false);
  });
});
