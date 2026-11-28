/**
 * Worker boundary for topology-sensitive wall edits (spike #161, ADR 0023 amendment).
 *
 * The engine (IfcOpenShell in Pyodide) runs in a Web Worker and is loaded lazily on the first edit.
 * This module is deliberately engine-agnostic: it knows only the structured-clone message protocol,
 * never Pyodide, so domain/application/projection stay free of it (AGENTS.md dependency direction).
 *
 * Fail-closed contract: `edit` never mutates its input and either resolves with complete new IFC
 * bytes or rejects with a {@link TopologyEngineError}. {@link editWithFallback} turns a rejection
 * into the TypeScript path or an explicit `unsupported` state, so canonical IFC is never half-written.
 */

/** A wall edit in IFC local-placement metres; both fields optional. Mirrors `wall_edit.edit_walls`. */
export interface TopologyWallEdit {
  readonly globalId: string;
  readonly origin?: readonly [number, number];
  readonly length?: number;
}

export type TopologyEngineErrorCode =
  | "download-failed" | "integrity-failed" | "engine-failed" | "not-ready" | "terminated" | "unavailable";

export class TopologyEngineError extends Error {
  readonly code: TopologyEngineErrorCode;
  constructor(code: TopologyEngineErrorCode, message: string) { super(message); this.name = "TopologyEngineError"; this.code = code; }
}

/** Structural subset of `Worker`, so tests can supply a fake and no DOM lib is required. */
export interface WorkerLike {
  onmessage: ((event: { readonly data: WorkerReply }) => void) | null;
  onerror: ((event: { readonly message?: string }) => void) | null;
  postMessage(message: WorkerRequest, transfer?: ArrayBuffer[]): void;
  terminate(): void;
}
export type WorkerRequest =
  | { readonly id: number; readonly type: "init" }
  | { readonly id: number; readonly type: "edit"; readonly bytes: ArrayBuffer; readonly edits: readonly TopologyWallEdit[] };
export type WorkerReply =
  | { readonly id: number; readonly type: "ready"; readonly info?: unknown; readonly timings?: Readonly<Record<string, number>> }
  | { readonly id: number; readonly type: "result"; readonly bytes: ArrayBuffer; readonly evidence?: unknown }
  | { readonly id: number; readonly type: "error"; readonly code?: string; readonly message: string };

export interface TopologyEditResult { readonly bytes: Uint8Array; readonly evidence: unknown }
export interface TopologyEngine {
  /** Idempotent; starts the worker and loads the runtime on first call. */
  ensureReady(): Promise<{ readonly timings?: Readonly<Record<string, number>> }>;
  edit(bytes: Uint8Array, edits: readonly TopologyWallEdit[]): Promise<TopologyEditResult>;
  dispose(): void;
}

const CODES: readonly TopologyEngineErrorCode[] = ["download-failed", "integrity-failed", "engine-failed", "not-ready"];

export function createWorkerTopologyEngine(createWorker: () => WorkerLike): TopologyEngine {
  let worker: WorkerLike | null = null;
  let ready: Promise<{ timings?: Readonly<Record<string, number>> }> | null = null;
  let seq = 0;
  const pending = new Map<number, { resolve(reply: WorkerReply): void; reject(error: Error): void }>();

  const fail = (error: Error) => { for (const p of pending.values()) p.reject(error); pending.clear(); };
  const start = (): WorkerLike => {
    if (worker) return worker;
    let w: WorkerLike;
    try { w = createWorker(); } catch (e) { throw new TopologyEngineError("unavailable", `Worker could not start: ${String(e)}`); }
    w.onmessage = (event) => {
      const reply = event.data, p = pending.get(reply.id);
      if (!p) return;
      pending.delete(reply.id);
      if (reply.type === "error") {
        const code = (CODES as readonly string[]).includes(reply.code ?? "") ? (reply.code as TopologyEngineErrorCode) : "engine-failed";
        p.reject(new TopologyEngineError(code, reply.message));
      } else p.resolve(reply);
    };
    w.onerror = (event) => fail(new TopologyEngineError("engine-failed", event.message ?? "Worker crashed."));
    worker = w;
    return w;
  };
  type Body = { readonly type: "init" } | { readonly type: "edit"; readonly bytes: ArrayBuffer; readonly edits: readonly TopologyWallEdit[] };
  const call = (message: Body, transfer?: ArrayBuffer[]): Promise<WorkerReply> =>
    new Promise((resolve, reject) => {
      const w = start();
      const id = ++seq;
      pending.set(id, { resolve, reject });
      w.postMessage({ ...message, id } as WorkerRequest, transfer);
    });

  return {
    ensureReady() {
      ready ??= call({ type: "init" }).then((r) => ({ ...(r.type === "ready" && r.timings ? { timings: r.timings } : {}) }));
      // A failed load must be retryable (offline, then online), not cached forever.
      ready.catch(() => { ready = null; worker?.terminate(); worker = null; });
      return ready;
    },
    async edit(bytes, edits) {
      await this.ensureReady();
      const copy = bytes.slice(); // the worker owns the transferred copy; the caller's bytes stay intact
      const reply = await call({ type: "edit", bytes: copy.buffer as ArrayBuffer, edits }, [copy.buffer as ArrayBuffer]);
      if (reply.type !== "result") throw new TopologyEngineError("engine-failed", "Unexpected worker reply.");
      return { bytes: new Uint8Array(reply.bytes), evidence: reply.evidence };
    },
    dispose() {
      fail(new TopologyEngineError("terminated", "Engine disposed."));
      worker?.terminate(); worker = null; ready = null;
    },
  };
}

export type TopologyEditOutcome =
  | { readonly kind: "engine"; readonly bytes: Uint8Array; readonly evidence: unknown }
  | { readonly kind: "fallback"; readonly bytes: Uint8Array; readonly reason: TopologyEngineError }
  | { readonly kind: "unsupported"; readonly bytes: Uint8Array; readonly reason: TopologyEngineError };

/**
 * Runs the engine; on any failure uses the optional TypeScript fallback, otherwise reports `unsupported`.
 * `bytes` on a non-engine outcome is the untouched input for `unsupported` (no canonical mutation).
 */
export async function editWithFallback(
  engine: TopologyEngine,
  bytes: Uint8Array,
  edits: readonly TopologyWallEdit[],
  fallback?: (bytes: Uint8Array) => Uint8Array,
): Promise<TopologyEditOutcome> {
  try {
    const result = await engine.edit(bytes, edits);
    return { kind: "engine", bytes: result.bytes, evidence: result.evidence };
  } catch (e) {
    const reason = e instanceof TopologyEngineError ? e : new TopologyEngineError("engine-failed", String(e));
    if (!fallback) return { kind: "unsupported", bytes, reason };
    try { return { kind: "fallback", bytes: fallback(bytes.slice()), reason }; }
    catch { return { kind: "unsupported", bytes, reason }; }
  }
}

/**
 * Bridges the async engine to the synchronous `IfcWallAdapter` seam: the engine result is computed
 * first (await), then handed to `IfcWallEditor` as a prepared adapter. `IfcWallEditor` keeps the
 * pre-edit snapshot, so undo is byte-identical regardless of which engine produced the edit.
 * Structurally implements `IfcWallAdapter` (like createIfcWallAdapter, no @teldra/application import).
 */
export function createPreparedWallAdapter<Op, Change, Record>(
  base: { read(bytes: Uint8Array, globalId: string): Record; plan(bytes: Uint8Array, op: Op): readonly Change[]; apply(bytes: Uint8Array, op: Op): Uint8Array },
  prepared: { readonly input: Uint8Array; readonly output: Uint8Array; readonly changes: readonly Change[] },
) {
  const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
  return {
    read: (bytes: Uint8Array, globalId: string) => base.read(bytes, globalId),
    plan: (bytes: Uint8Array, _op: Op): readonly Change[] => {
      if (!same(bytes, prepared.input)) throw new TopologyEngineError("engine-failed", "Prepared engine result is stale for this IFC state.");
      return prepared.changes;
    },
    apply: (bytes: Uint8Array, _op: Op): Uint8Array => {
      if (!same(bytes, prepared.input)) throw new TopologyEngineError("engine-failed", "Prepared engine result is stale for this IFC state.");
      return prepared.output.slice();
    },
  };
}
