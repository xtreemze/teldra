// Spike #161 acceptance: IfcOpenShell (WASM) in a Pyodide Web Worker edits a wall that hosts a door
// in the golden-home fixture, and the result byte-equals the native IfcOpenShell output.
// Runtime assets come from the pinned CDN / org wheel host (network required); every byte is
// verified against tools/research/pyodide-worker/wheels.lock.json.
import {createHash} from "node:crypto";
import {mkdirSync, readFileSync, writeFileSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {expect, test} from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(here, "../../../../tools/research/pyodide-worker");
const lock = JSON.parse(readFileSync(path.join(dir, "wheels.lock.json"), "utf8"));
const reference = JSON.parse(readFileSync(path.join(dir, "native-reference.json"), "utf8"));
const edits = JSON.parse(readFileSync(path.join(dir, "golden-home-door-wall-edit.json"), "utf8"));
const fixture = readFileSync(path.resolve(dir, "../../../fixtures/projects/golden-home/building.ifc"));
const sha = (b: Buffer | Uint8Array) => createHash("sha256").update(b).digest("hex");

// Spike budgets proposed in docs/architecture/0025-ifcopenshell-pyodide-worker-spike.md (not yet in quality/budgets.json).
const BUDGET = {coldStartUncachedMs: 30_000, coldStartCachedMs: 12_000, warmEditP95Ms: 2_000, firstEditMs: 5_000};
const percentile = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(p * xs.length) - 1)]!;

type Reply = {ready: {timings: Record<string, number>; downloads: Record<string, number>; info: {version: string; pyodide: string}}; coldMs: number};
async function open(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.waitForFunction(() => (window as unknown as {spikeReady?: boolean}).spikeReady);
}

test("wall with hosted door: WASM result byte-equals native, with timings", async ({page, browserName}, testInfo) => {
  const responses: {url: string; bytes: number; sha: string; encoded: number | null}[] = [];
  page.on("response", async (res) => {
    const url = res.url();
    if (!/jsdelivr|ifcopenshell\.github\.io/.test(url)) return;
    try {
      const body = await res.body();
      let encoded: number | null = null;
      try { encoded = (await res.request().sizes()).responseBodySize; } catch { /* engine-dependent */ }
      responses.push({url, bytes: body.length, sha: sha(body), encoded});
    } catch { /* redirects have no body */ }
  });
  await open(page);

  const run = await page.evaluate(async ({fx, edits, N}) => {
    const spike = (window as unknown as {spike: {start(): {init(): Promise<unknown>; edit(b: Uint8Array, e: unknown): Promise<{bytes: ArrayBuffer; evidence: {workerMs: number; editMs: number; ifcopenshell: string}}>; terminate(): void}}}).spike;
    const input = Uint8Array.from(atob(fx), (c) => c.charCodeAt(0));
    const t0 = performance.now();
    const w = spike.start();
    const ready = (await w.init()) as {info: {version: string; pyodide: string}; timings: Record<string, number>; downloads: Record<string, number>};
    const coldMs = performance.now() - t0;
    const lat: number[] = [];
    let first = 0, out: Uint8Array | null = null, evidence: unknown = null;
    for (let i = 0; i < N; i++) {
      const t = performance.now();
      const r = await w.edit(input, edits);
      const ms = performance.now() - t;
      if (i === 0) { first = ms; out = new Uint8Array(r.bytes); evidence = r.evidence; } else lat.push(ms);
    }
    const bin = Array.from(out!, (b) => String.fromCharCode(b)).join("");
    const heap = (performance as unknown as {memory?: {usedJSHeapSize: number}}).memory?.usedJSHeapSize ?? null;
    w.terminate();
    return {ready, coldMs, first, lat, outB64: btoa(bin), evidence, heap};
  }, {fx: fixture.toString("base64"), edits, N: 11});

  const out = Buffer.from(run.outB64, "base64");
  // Acceptance: byte equality with native IfcOpenShell on the same input.
  expect(sha(fixture)).toBe(reference.inputSha256);
  expect(sha(out)).toBe(reference.outputSha256);
  expect(out.length).toBe(reference.outputBytes);
  const ev = run.evidence as Record<string, unknown>;
  for (const k of ["before", "after", "relationsBefore", "relationsAfter"]) expect(ev[k]).toEqual(reference.evidence[k]);
  // Identity and hosting preserved: same GlobalIds, one void, one fill.
  expect((ev.relationsAfter as {globalIdSha256: string}).globalIdSha256).toBe((ev.relationsBefore as {globalIdSha256: string}).globalIdSha256);
  expect(run.ready.info.pyodide).toBe(lock.pyodide.version);

  // Integrity of everything fetched from CDNs (pyodide core + wheels).
  const known = new Map<string, string>([...lock.pyodide.files.map((f: {file: string; sha256: string}) => [f.file, f.sha256]), ...lock.ifcopenshell.wheels.map((w: {url: string; sha256: string}) => [decodeURIComponent(w.url.split("/").pop()!), w.sha256])]);
  for (const r of responses) {
    const name = decodeURIComponent(r.url.split("/").pop()!.split("?")[0]!);
    if (known.has(name)) expect(r.sha, name).toBe(known.get(name));
  }
  const pyodideFiles = responses.filter((r) => r.url.includes("/pyodide/v0.29.3/"));
  expect(pyodideFiles.length).toBeGreaterThan(0);
  const sum = (xs: typeof responses, k: "bytes" | "encoded") => xs.reduce((a, r) => a + (r[k] ?? 0), 0);
  const wheels = responses.filter((r) => r.url.includes("wasm-wheels"));
  expect(wheels.map((w) => w.bytes).sort()).toEqual(lock.ifcopenshell.wheels.map((w: {bytes: number}) => w.bytes).sort());

  const metrics = {
    browser: browserName, pyodide: run.ready.info.pyodide, ifcopenshell: ev.ifcopenshell,
    coldStartMs: Math.round(run.coldMs), stages: run.ready.timings,
    firstEditMs: Math.round(run.first), warmEditMs: {n: run.lat.length, median: Math.round(percentile(run.lat, 0.5)), p95: Math.round(percentile(run.lat, 0.95)), max: Math.round(Math.max(...run.lat))},
    pythonEditMs: ev.editMs, pythonOpenMs: ev.openMs,
    downloadBytes: {pyodideRaw: sum(pyodideFiles, "bytes"), wheelsRaw: sum(wheels, "bytes"), allRaw: sum(responses, "bytes"), allOnTheWire: responses.every((r) => r.encoded !== null) ? sum(responses, "encoded") : null},
    wasmHeapBytesAfterEdits: ev.wasmHeapBytes, pageJsHeapBytes: run.heap, responses: responses.length,
  };
  mkdirSync(path.resolve(here, "../../test-results"), {recursive: true});
  writeFileSync(path.resolve(here, `../../test-results/pyodide-metrics-${browserName}.json`), JSON.stringify(metrics, null, 2));
  console.log("PYODIDE_METRICS", JSON.stringify(metrics));

  expect(run.coldMs).toBeLessThan(BUDGET.coldStartUncachedMs);
  expect(run.first).toBeLessThan(BUDGET.firstEditMs);
  expect(percentile(run.lat, 0.95)).toBeLessThan(BUDGET.warmEditP95Ms);
});

test("second start in the same profile reuses cached wheels (PWA-style precache stand-in)", async ({page, browserName}) => {
  await open(page);
  const starts = await page.evaluate(async () => {
    const spike = (window as unknown as {spike: {start(): {init(): Promise<{downloads: Record<string, number | boolean>; timings: Record<string, number>}>; terminate(): void}}}).spike;
    const out = [];
    for (let i = 0; i < 2; i++) {
      const t = performance.now(); const w = spike.start(); const r = await w.init(); out.push({ms: performance.now() - t, downloads: r.downloads, timings: r.timings}); w.terminate();
    }
    return out;
  });
  const [cold, warm] = starts as [typeof starts[0], typeof starts[0]];
  // Cache API behaviour differs by engine: in Playwright WebKit on the http test origin the worker's second
  // start re-downloaded every wheel although no Cache API call threw (observed in CI, #161). The worker still
  // works (network-only); only Chromium and Firefox are required to hit the cache. Re-check on https/Safari.
  if (browserName !== "webkit") {
    expect(warm.downloads.wheelNetwork).toBe(0);
    expect(warm.downloads.wheelCacheHits).toBe(lock.ifcopenshell.wheels.length);
  }
  console.log("PYODIDE_CACHED_START", browserName, JSON.stringify({wheelNetwork: warm.downloads.wheelNetwork, wheelCacheHits: warm.downloads.wheelCacheHits, coldMs: Math.round(cold.ms), cachedMs: Math.round(warm.ms), cachedStages: warm.timings}));
  expect(warm.ms).toBeLessThan(BUDGET.coldStartCachedMs);
});

test("failures are explicit, leave canonical bytes untouched, and the worker survives engine errors", async ({page}) => {
  await open(page);
  const res = await page.evaluate(async ({fx, edits}) => {
    const spike = (window as unknown as {spike: {start(): {init(): Promise<unknown>; edit(b: Uint8Array, e: unknown): Promise<{bytes: ArrayBuffer}>; terminate(): void}}}).spike;
    const input = Uint8Array.from(atob(fx), (c) => c.charCodeAt(0));
    const before = Array.from(input.slice(0, 64)).join();
    const w = spike.start();
    await w.init();
    const outcome: Record<string, unknown> = {};
    try { await w.edit(input, [{globalId: "0000000000000000000000", length: 3}]); outcome.unknownWall = "resolved"; } catch (e) { outcome.unknownWall = (e as {code: string}).code; }
    try { await w.edit(new TextEncoder().encode("not ifc"), edits); outcome.garbage = "resolved"; } catch (e) { outcome.garbage = (e as {code: string}).code; }
    const ok = await w.edit(input, edits); // still alive
    outcome.afterErrors = ok.bytes.byteLength;
    outcome.inputUntouched = Array.from(input.slice(0, 64)).join() === before && input.length > 0;
    w.terminate();
    return outcome;
  }, {fx: fixture.toString("base64"), edits});
  expect(res).toMatchObject({unknownWall: "engine-failed", garbage: "engine-failed", afterErrors: reference.outputBytes, inputUntouched: true});
});

test("a tampered wheel is rejected before install (integrity-failed), nothing is installed", async ({page, context}) => {
  await context.clearCookies();
  await open(page);
  const target = lock.ifcopenshell.wheels[0].url as string;
  await page.route(target, async (route) => {
    const r = await route.fetch();
    const body = Buffer.from(await r.body());
    body[body.length - 10] ^= 0xff;
    await route.fulfill({response: r, body});
  });
  const code = await page.evaluate(async () => {
    const w = (window as unknown as {spike: {start(): {init(): Promise<unknown>; terminate(): void}}}).spike.start();
    try { await w.init(); return "resolved"; } catch (e) { return (e as {code: string}).code; } finally { w.terminate(); }
  });
  expect(code).toBe("integrity-failed");
});
