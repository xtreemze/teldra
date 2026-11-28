import { createSignal, onCleanup, onMount } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { createBabylonTwinRuntime, type BabylonTwinRuntime } from "@teldra/runtime-babylon";

const manifest = {
  schemaVersion: "0.1.0",
  coordinateSystem: { unit: "metre", handedness: "right", upAxis: "Z" },
  source: { buildingPath: "fixture.ifc", buildingSha256: "a".repeat(64) },
  scene: { assetPath: "/fixtures/twin-pick.glb", assetSha256: "b".repeat(64), format: "glb",
    canonicalToScene: [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1] },
  nodes: [{ nodeKey: "ifc:missing:body", canonicalId: "wall:missing",
    ifcGlobalId: "1234567890123456789012", kind: "building", renderPart: "body" }],
};

const fixtureManifest = { ...manifest,
  nodes: [{ nodeKey: "ifc:fixture-wall:body", canonicalId: "wall:fixture",
    ifcGlobalId: "1234567890123456789012", kind: "building", renderPart: "body" }] };

const frames = (count: number) => new Promise<void>(resolve => {
  const step = (left: number) => left <= 0 ? resolve() : requestAnimationFrame(() => step(left - 1));
  step(count);
});
const waitFor = async (predicate: () => boolean, ms = 8000) => {
  const end = performance.now() + ms;
  while (!predicate() && performance.now() < end) await new Promise(r => setTimeout(r, 20));
  return predicate();
};
const outcome = (promise: Promise<unknown>) => promise.then(() => "accepted", (e: unknown) => String(e));

function RecoveryHarness() {
  let canvas!: HTMLCanvasElement;
  const runtimes: BabylonTwinRuntime[] = [];
  const [result, setResult] = createSignal("pending");
  onMount(() => { void (async () => {
    try {
      const report: Record<string, unknown> = {};
      // Deterministic initialization rejection and bounded fallback policy.
      report.programmingFault = await outcome(createBabylonTwinRuntime(canvas, fixtureManifest, { injectInitFault: "webgpu-programming" }).then(r => { runtimes.push(r); }));
      const supported = typeof navigator.gpu !== "undefined" && !!(await navigator.gpu.requestAdapter().catch(() => null));
      report.webgpuSupported = supported;
      {
        const fb = await createBabylonTwinRuntime(canvas, fixtureManifest, { injectInitFault: "webgpu-unavailable" });
        runtimes.push(fb);
        report.fallback = { backend: fb.backend, from: fb.initFallback?.from ?? null, hasReason: !!fb.initFallback?.reason };
        fb.dispose();
        report.noFallbackTier = await outcome(createBabylonTwinRuntime(canvas, fixtureManifest, { injectInitFault: "webgpu-unavailable", allowWebGLFallback: false }));
      }
      // Real runtime: load, loss, Babylon recovery, stop/resume, identity unchanged.
      const runtime = await createBabylonTwinRuntime(canvas, fixtureManifest);
      runtimes.push(runtime);
      report.backend = runtime.backend;
      await runtime.load("/fixtures/twin-pick.glb");
      runtime.start();
      await frames(3);
      const manifestBefore = JSON.stringify(runtime.manifest);
      const point = runtime.projectNode("ifc:fixture-wall:body");
      const pickedBefore = point ? runtime.pick(point.clientX, point.clientY)?.canonicalId ?? null : null;
      report.stateAfterLoad = runtime.lifecycleState();
      report.lossInjected = runtime.injectContextLoss();
      report.recovered = await waitFor(() => runtime.lifecycleEvents().some(e => e.to === "ready" && e.from === "recovering"));
      await frames(3);
      const point2 = runtime.projectNode("ifc:fixture-wall:body");
      const pickedAfter = point2 ? runtime.pick(point2.clientX, point2.clientY)?.canonicalId ?? null : null;
      const gpu = point2 ? await runtime.inspectGpuAt(point2.clientX, point2.clientY) : null;
      report.identity = { pickedBefore, pickedAfter, manifestUnchanged: JSON.stringify(runtime.manifest) === manifestBefore };
      report.framebufferReadable = gpu ? gpu.framebufferError === null && gpu.framebufferRgb !== null : false;
      report.stateAfterRecovery = runtime.lifecycleState();
      // Loss while stopped must stay stopped after recovery.
      runtime.stop();
      const stoppedState = runtime.lifecycleState();
      const stoppedCount = runtime.lifecycleEvents().length;
      report.lossWhileStopped = runtime.injectContextLoss();
      await waitFor(() => runtime.lifecycleEvents().slice(stoppedCount).some(e => e.to === "stopped" && e.from === "recovering"));
      report.stoppedStates = [stoppedState, runtime.lifecycleState()];
      runtime.start(); await frames(2);
      report.resumed = runtime.lifecycleState();
      report.events = runtime.lifecycleEvents().map(e => ({ from: e.from, to: e.to, synthetic: e.synthetic === true, epoch: e.epoch }));
      runtime.dispose();
      report.disposed = runtime.lifecycleState();
      setResult(JSON.stringify(report));
    } catch (error) { setResult(`error: ${String(error)}`); }
  })(); });
  onCleanup(() => { for (const runtime of runtimes) runtime.dispose(); });
  return <><canvas ref={canvas} width="320" height="200" /><output data-testid="recovery-result">{result()}</output></>;
}

function LifecycleHarness() {
  let canvas!: HTMLCanvasElement;
  const runtimes: BabylonTwinRuntime[] = [];
  const [result, setResult] = createSignal("pending");
  onMount(() => { void (async () => {
    try {
      const runtime = await createBabylonTwinRuntime(canvas, manifest);
      runtimes.push(runtime);
      const first = runtime.load("/fixtures/twin-pick.glb");
      const overlap = await runtime.load("/fixtures/twin-pick.glb").then(() => "accepted", () => "rejected");
      const failed = await first.then(() => "accepted", () => "rejected");
      const repeated = await runtime.load("/fixtures/twin-pick.glb").then(() => "accepted", () => "rejected");
      const summary = runtime.assetSummary();
      const layers = runtime.layers();
      runtime.dispose();
      const second = await createBabylonTwinRuntime(canvas, manifest);
      runtimes.push(second);
      const pending = second.load("/fixtures/twin-pick.glb");
      second.dispose();
      const disposed = await pending.then(() => "accepted", () => "rejected");
      setResult(JSON.stringify({overlap, failed, repeated, meshParts: summary.meshParts,
        layers: layers.length, disposed}));
    } catch (error) { setResult(`error: ${String(error)}`); }
  })(); });
  onCleanup(() => { for (const runtime of runtimes) runtime.dispose(); });
  return <><canvas ref={canvas} width="320" height="200" /><output data-testid="lifecycle-result">{result()}</output></>;
}

const meta = { title: "Studio/RendererLifecycle", component: LifecycleHarness } satisfies Meta<typeof LifecycleHarness>;
export default meta;
type Story = StoryObj<typeof meta>;
export const FailureAndDisposal: Story = {};

export const InitializationFaultsAndSyntheticLoss: Story = { render: () => <RecoveryHarness /> };
