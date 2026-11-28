/**
 * Pure renderer lifecycle contract (no Babylon import). The renderer adapter owns GPU
 * resources and frame submission; this module owns the legal state transitions, the
 * single decision of who may submit a frame, and the bounded WebGPU->WebGL2
 * initialization policy. Nothing here touches canonical IFC or twin data.
 */
export type RendererState = "created" | "loading" | "ready" | "stopped" | "recovering" | "failed" | "disposed";

export interface RendererLifecycleEvent {
  readonly from: RendererState;
  readonly to: RendererState;
  readonly reason?: string;
  /** True when the loss was injected by a test, not a physical device/context loss. */
  readonly synthetic?: boolean;
  readonly epoch: number;
}

export type FrameMode = "loop" | "none";

const message = (reason: unknown): string => reason instanceof Error ? reason.message.slice(0, 240) : String(reason).slice(0, 240);

export class RendererLifecycle {
  private current: RendererState = "created";
  private running = false;
  private stopRequested = false;
  private resumeLoading = false;
  private epoch = 0;
  private readonly log: RendererLifecycleEvent[] = [];
  private readonly listeners = new Set<(event: RendererLifecycleEvent) => void>();

  get state(): RendererState { return this.current; }
  get recoveryEpoch(): number { return this.epoch; }
  get events(): readonly RendererLifecycleEvent[] { return this.log; }

  subscribe(listener: (event: RendererLifecycleEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** The only place that decides whether the RAF/render loop should be running. */
  frameMode(): FrameMode { return this.running && this.current === "ready" ? "loop" : "none"; }

  /** Immediate (non-loop) frames: load warm-up and idle; never during loop, recovery, failure. */
  mayRenderImmediate(): boolean {
    if (this.current === "loading") return true;
    if (this.current === "ready") return !this.running;
    return this.current === "created" || this.current === "stopped";
  }

  beginLoad(): void {
    if (this.current === "disposed") throw new Error("Cannot load a disposed renderer.");
    if (this.current !== "created") throw new Error(`Cannot begin load while ${this.current}; expected created.`);
    this.go("loading");
  }
  loadSucceeded(): void {
    if (this.current === "disposed") return;
    this.expectLoading();
    this.go(this.stopRequested ? "stopped" : "ready");
  }
  loadFailed(reason: unknown): void {
    if (this.current === "disposed") return;
    this.expectLoading();
    this.go("created", message(reason));
  }
  start(): void {
    if (this.current === "disposed") return;
    if (this.current === "failed") throw new Error("Cannot start a failed renderer; recreate it.");
    this.running = true; this.stopRequested = false;
    if (this.current === "stopped") this.go("ready");
  }
  stop(): void {
    if (this.current === "disposed") return;
    this.running = false; this.stopRequested = true;
    if (this.current === "ready") this.go("stopped");
  }
  deviceLost(reason: unknown, synthetic = false): void {
    if (this.current === "disposed" || this.current === "failed" || this.current === "recovering") return;
    this.resumeLoading = this.current === "loading";
    this.epoch++;
    this.go("recovering", message(reason), synthetic);
  }
  recovered(): void {
    if (this.current !== "recovering") return;
    this.go(this.resumeLoading ? "loading" : this.stopRequested ? "stopped" : "ready");
  }
  recoveryFailed(reason: unknown): void {
    if (this.current !== "recovering" && this.current !== "loading" && this.current !== "created") return;
    this.go("failed", message(reason));
  }
  dispose(): void {
    if (this.current === "disposed") return;
    this.running = false;
    this.go("disposed");
  }

  private expectLoading(): void {
    if (this.current !== "loading") throw new Error(`Expected loading state, found ${this.current}.`);
  }
  private go(to: RendererState, reason?: string, synthetic?: boolean): void {
    const event: RendererLifecycleEvent = { from: this.current, to, epoch: this.epoch,
      ...(reason === undefined ? {} : { reason }), ...(synthetic ? { synthetic: true } : {}) };
    this.current = to;
    this.log.push(event);
    for (const listener of [...this.listeners]) listener(event);
  }
}

export type EngineInitFailureKind = "unavailable" | "programming";

/** Adapter/device availability failures are recoverable by fallback; anything else is a bug. */
export function classifyEngineInitFailure(error: unknown): EngineInitFailureKind {
  if (typeof DOMException !== "undefined" && error instanceof DOMException) return "unavailable";
  if (error instanceof TypeError || error instanceof RangeError || error instanceof ReferenceError || error instanceof SyntaxError) return "programming";
  if (error instanceof Error && /webgpu|adapter|device|gpu|canvas context/i.test(error.message)) return "unavailable";
  return "programming";
}

export interface EngineInitFallback { readonly from: "webgpu"; readonly reason: string }
export interface EngineInitPlanInput<T> {
  readonly forceWebGL: boolean;
  readonly webgpuSupported: boolean;
  /** Set false for the required-WebGPU tier: fallback or absence is a failure. */
  readonly allowFallback?: boolean;
  readonly create: (backend: "webgpu" | "webgl") => Promise<T>;
}
export interface EngineInitPlanResult<T> { readonly engine: T; readonly backend: "webgpu" | "webgl"; readonly fallback: EngineInitFallback | null }

export async function planEngineInit<T>(input: EngineInitPlanInput<T>): Promise<EngineInitPlanResult<T>> {
  const allowFallback = input.allowFallback ?? true;
  if (!input.forceWebGL && input.webgpuSupported) {
    try {
      return { engine: await input.create("webgpu"), backend: "webgpu", fallback: null };
    } catch (error) {
      if (!allowFallback || classifyEngineInitFailure(error) !== "unavailable") throw error;
      return { engine: await input.create("webgl"), backend: "webgl", fallback: { from: "webgpu", reason: message(error) } };
    }
  }
  if (!allowFallback && !input.forceWebGL) throw new Error("WebGPU is required but unavailable.");
  return { engine: await input.create("webgl"), backend: "webgl", fallback: null };
}
