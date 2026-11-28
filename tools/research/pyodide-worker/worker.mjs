// Spike #161: IfcOpenShell in Pyodide inside a module Web Worker (no Pyodide types leak out of this file).
//
// Protocol (structured clone, IFC bytes transferred):
//   in : { id, type: "init", lockUrl?, wheelBase?, pyodideBase? }
//        { id, type: "edit", bytes: ArrayBuffer, edits: [...] }
//   out: { id, type: "ready", timings, downloads }
//        { id, type: "result", bytes: ArrayBuffer, evidence }
//        { id, type: "error", code, message }
//
// Fail closed: an edit either returns complete new bytes or an error; the caller's input is never
// modified (the worker owns a copy), so a failure cannot mutate canonical IFC.
let py = null;
let lock = null;
let initPromise = null;
const downloads = { wheelBytes: 0, wheelCacheHits: 0, wheelNetwork: 0, cacheApi: true };
const timings = {};
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (buf) => hex(await crypto.subtle.digest("SHA-256", buf));

async function fetchVerified(url, expectedSha, expectedBytes) {
  // Cache API stands in for the PWA precache (ADR 0022): verified bytes only.
  let cache = null;
  try { cache = await caches.open("teldra-wasm-wheels-v1"); } catch { downloads.cacheApi = false; /* network only */ }
  const hit = cache && (await cache.match(url));
  let buf;
  if (hit) { buf = await hit.arrayBuffer(); downloads.wheelCacheHits++; }
  else {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw Object.assign(new Error(`fetch ${url}: ${res.status}`), { code: "download-failed" });
    buf = await res.arrayBuffer();
    downloads.wheelNetwork++;
  }
  if (buf.byteLength !== expectedBytes || (await sha256(buf)) !== expectedSha) {
    if (cache) await cache.delete(url);
    throw Object.assign(new Error(`hash mismatch for ${url}`), { code: "integrity-failed" });
  }
  if (cache && !hit) { try { await cache.put(url, new Response(buf.slice(0))); } catch { downloads.cacheApi = false; } }
  downloads.wheelBytes += buf.byteLength;
  return buf;
}

async function init(msg) {
  const t0 = performance.now();
  lock = await (await fetch(msg.lockUrl ?? "./wheels.lock.json")).json();
  const base = msg.pyodideBase ?? lock.pyodide.base;
  const mjs = lock.pyodide.files.find((f) => f.file === "pyodide.mjs");
  const mjsBuf = await (await fetch(base + "pyodide.mjs")).arrayBuffer();
  if ((await sha256(mjsBuf)) !== mjs.sha256) throw Object.assign(new Error("pyodide.mjs hash mismatch"), { code: "integrity-failed" });
  const blobUrl = URL.createObjectURL(new Blob([mjsBuf], { type: "text/javascript" }));
  const { loadPyodide } = await import(blobUrl);
  timings.fetchLoaderMs = Math.round(performance.now() - t0);

  let t = performance.now();
  py = await loadPyodide({ indexURL: base });
  timings.bootMs = Math.round(performance.now() - t);

  t = performance.now();
  const pkgs = Object.keys(lock.pyodide.packages);
  await py.loadPackage(pkgs, { messageCallback: () => {} });
  timings.pyodidePackagesMs = Math.round(performance.now() - t);

  t = performance.now();
  const wheelBase = msg.wheelBase;
  const bufs = await Promise.all(lock.ifcopenshell.wheels.map((w) =>
    fetchVerified(wheelBase ? wheelBase + w.file : w.url, w.sha256, w.bytes)));
  // Install order is the lock order: mapping/kernels dlopen the schema parser, which must exist first.
  const staged = lock.ifcopenshell.wheels.map((w, i) => {
    py.FS.writeFile(`/tmp/${w.installAs}`, new Uint8Array(bufs[i]));
    return `emfs:/tmp/${w.installAs}`;
  });
  timings.wheelFetchMs = Math.round(performance.now() - t);

  t = performance.now();
  const micropip = py.pyimport("micropip");
  for (const wheel of staged) await micropip.install(wheel, { deps: false });
  timings.wheelInstallMs = Math.round(performance.now() - t);

  t = performance.now();
  const src = await (await fetch(msg.editSourceUrl ?? "./wall_edit.py")).text();
  py.FS.writeFile("/tmp/wall_edit.py", src);
  const version = await py.runPythonAsync("import sys; sys.path.insert(0,'/tmp'); import wall_edit, ifcopenshell; ifcopenshell.version");
  timings.importMs = Math.round(performance.now() - t);
  timings.coldStartMs = Math.round(performance.now() - t0);
  return { version, pyodide: py.version };
}

async function edit(msg) {
  const t0 = performance.now();
  py.FS.writeFile("/tmp/in.ifc", new Uint8Array(msg.bytes));
  py.globals.set("_edits_json", JSON.stringify(msg.edits));
  let evidenceJson;
  try {
    evidenceJson = await py.runPythonAsync("wall_edit.run_paths('/tmp/in.ifc','/tmp/out.ifc',_edits_json)");
  } catch (e) {
    throw Object.assign(new Error(String(e.message).split("\n").slice(-3).join(" ").slice(0, 400)), { code: "engine-failed" });
  }
  const out = py.FS.readFile("/tmp/out.ifc");
  const evidence = JSON.parse(evidenceJson);
  evidence.workerMs = Math.round(performance.now() - t0);
  evidence.wasmHeapBytes = py._module?.HEAPU8?.length ?? null; // linear-memory size (grows, never shrinks)
  const bytes = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
  return { bytes, evidence };
}

self.onmessage = async (event) => {
  const msg = event.data;
  try {
    if (msg.type === "init") {
      initPromise ??= init(msg);
      const info = await initPromise;
      self.postMessage({ id: msg.id, type: "ready", info, timings, downloads, wasmHeapBytes: py._module?.HEAPU8?.length ?? null });
    } else if (msg.type === "edit") {
      if (!py) throw Object.assign(new Error("engine not initialised"), { code: "not-ready" });
      const { bytes, evidence } = await edit(msg);
      self.postMessage({ id: msg.id, type: "result", bytes, evidence }, [bytes]);
    }
  } catch (e) {
    self.postMessage({ id: msg.id, type: "error", code: e.code ?? "engine-failed", message: String(e.message ?? e) });
  }
};
