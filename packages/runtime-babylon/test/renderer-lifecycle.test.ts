import { describe, it, expect } from "vite-plus/test";
import { RendererLifecycle, classifyEngineInitFailure, planEngineInit } from "../src/renderer-lifecycle";

describe("renderer lifecycle contract", () => {
  it("walks created -> loading -> ready -> stopped -> ready and records events", () => {
    const lc = new RendererLifecycle();
    expect(lc.state).toBe("created");
    lc.beginLoad(); expect(lc.state).toBe("loading");
    lc.loadSucceeded(); expect(lc.state).toBe("ready");
    lc.stop(); expect(lc.state).toBe("stopped");
    lc.start(); expect(lc.state).toBe("ready");
    expect(lc.events.map(e => e.to)).toEqual(["loading", "ready", "stopped", "ready"]);
  });
  it("a failed load returns to ready-less failed-load state without becoming failed device", () => {
    const lc = new RendererLifecycle();
    lc.beginLoad(); lc.loadFailed(new Error("boom"));
    expect(lc.state).toBe("created");
    expect(lc.events.at(-1)?.reason).toBe("boom");
  });
  it("is the single owner of loop-versus-immediate frame submission", () => {
    const lc = new RendererLifecycle();
    expect(lc.frameMode()).toBe("none");
    lc.start(); expect(lc.frameMode()).toBe("none"); // nothing loaded yet
    lc.beginLoad(); expect(lc.frameMode()).toBe("none");
    expect(lc.mayRenderImmediate()).toBe(true); // load warm-up frame
    lc.loadSucceeded(); expect(lc.frameMode()).toBe("loop");
    expect(lc.mayRenderImmediate()).toBe(false); // loop owns submission
    lc.stop(); expect(lc.frameMode()).toBe("none");
    expect(lc.mayRenderImmediate()).toBe(true);
    lc.start(); lc.deviceLost("synthetic");
    expect(lc.frameMode()).toBe("none");
    expect(lc.mayRenderImmediate()).toBe(false);
  });
  it("loss -> recovering -> ready resumes the loop when it was running", () => {
    const lc = new RendererLifecycle();
    lc.beginLoad(); lc.loadSucceeded(); lc.start();
    lc.deviceLost("synthetic", true);
    expect(lc.state).toBe("recovering"); expect(lc.recoveryEpoch).toBe(1);
    lc.recovered(); expect(lc.state).toBe("ready"); expect(lc.frameMode()).toBe("loop");
    expect(lc.events.filter(e => e.synthetic).length).toBe(1);
  });
  it("stop during recovery is honoured when recovery completes", () => {
    const lc = new RendererLifecycle();
    lc.beginLoad(); lc.loadSucceeded(); lc.start();
    lc.deviceLost("x"); lc.stop(); lc.recovered();
    expect(lc.state).toBe("stopped");
  });
  it("recovery failure is terminal except dispose; disposed is absorbing", () => {
    const lc = new RendererLifecycle();
    lc.beginLoad(); lc.loadSucceeded();
    lc.deviceLost("x"); lc.recoveryFailed(new Error("no device"));
    expect(lc.state).toBe("failed");
    expect(() => lc.start()).toThrow(/failed/);
    lc.dispose(); expect(lc.state).toBe("disposed");
    lc.deviceLost("late"); lc.recovered(); lc.stop();
    expect(lc.state).toBe("disposed");
    expect(() => lc.beginLoad()).toThrow(/disposed/);
  });
  it("rejects illegal transitions", () => {
    const lc = new RendererLifecycle();
    expect(() => lc.loadSucceeded()).toThrow(/loading/);
    lc.beginLoad(); expect(() => lc.beginLoad()).toThrow(/loading/);
  });
  it("notifies listeners and supports unsubscribe", () => {
    const lc = new RendererLifecycle(); const seen: string[] = [];
    const off = lc.subscribe(e => seen.push(e.to));
    lc.beginLoad(); off(); lc.loadSucceeded();
    expect(seen).toEqual(["loading"]);
  });
});

describe("engine initialization fallback policy", () => {
  it("falls back only for adapter/device availability failures", () => {
    expect(classifyEngineInitFailure(new Error("Failed to request WebGPU adapter"))).toBe("unavailable");
    expect(classifyEngineInitFailure(new DOMException("lost", "OperationError"))).toBe("unavailable");
    expect(classifyEngineInitFailure(new TypeError("x is not a function"))).toBe("programming");
    expect(classifyEngineInitFailure(new RangeError("bad"))).toBe("programming");
    expect(classifyEngineInitFailure("string")).toBe("programming");
  });
  it("plans webgpu then a single webgl fallback with evidence", async () => {
    const calls: string[] = [];
    const ok = await planEngineInit({ forceWebGL: false, webgpuSupported: true,
      create: async b => { calls.push(b); if (b === "webgpu") throw new Error("Failed to request WebGPU device"); return b; } });
    expect(calls).toEqual(["webgpu", "webgl"]);
    expect(ok).toEqual({ engine: "webgl", backend: "webgl", fallback: { from: "webgpu", reason: "Failed to request WebGPU device" } });
  });
  it("does not hide programming errors behind fallback", async () => {
    const calls: string[] = [];
    await expect(planEngineInit({ forceWebGL: false, webgpuSupported: true,
      create: async b => { calls.push(b); throw new TypeError("bug"); } })).rejects.toThrow("bug");
    expect(calls).toEqual(["webgpu"]);
  });
  it("propagates webgl failure and honours forceWebGL / unsupported without fallback evidence", async () => {
    await expect(planEngineInit({ forceWebGL: true, webgpuSupported: true, create: async () => { throw new Error("no gl"); } })).rejects.toThrow("no gl");
    const r = await planEngineInit({ forceWebGL: false, webgpuSupported: false, create: async b => b });
    expect(r).toEqual({ engine: "webgl", backend: "webgl", fallback: null });
  });
  it("can forbid fallback (required-WebGPU tier)", async () => {
    await expect(planEngineInit({ forceWebGL: false, webgpuSupported: true, allowFallback: false,
      create: async () => { throw new Error("Failed to request WebGPU adapter"); } })).rejects.toThrow(/adapter/);
    await expect(planEngineInit({ forceWebGL: false, webgpuSupported: false, allowFallback: false,
      create: async b => b })).rejects.toThrow(/WebGPU is required/);
  });
});
