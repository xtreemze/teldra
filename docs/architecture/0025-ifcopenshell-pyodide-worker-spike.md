# ADR 0025: IfcOpenShell in a Pyodide Web Worker for topology-sensitive wall edits (spike #161)

Status: proposed (spike result; decision below needs owner sign-off before it becomes accepted)

## Context

`@teldra/ifc-edit` (web-ifc, #155) edits walls in TypeScript. It has no mitre, no T-junction recomputation, no hosted-opening re-host and no space recompute (`docs/research/capability-matrix.md`). IfcOpenShell already encodes those behaviours and is the native authority (ADR 0016 pins 0.9.0). Issue #161 asks whether browser Studio can run the same Python in a Pyodide Web Worker, loaded lazily, instead of reimplementing it.

## Decision

**GO, conditionally, for an opt-in, lazily loaded, self-hosted engine behind an asynchronous seam. NO-GO for bundling it into the Studio install/precache or for replacing `@teldra/ifc-edit` for simple edits.**

Conditions that must hold before it is wired into Studio UI (each has an owner issue or is listed in "Open items"):

1. Wheels are self-hosted from Teldra-controlled storage with SHA-256 pins and notices (the prototype pins and verifies them but fetches the org host).
2. Legal sign-off on the LGPL/OpenCascade/CGAL composition (below).
3. Cache API behaviour on the production https origin in WebKit/Safari is verified (Chromium and Firefox pass; see "Cross-engine status").
4. The 21D-scale memory ceiling is measured (not possible in this spike, see "Not measured").

## Evidence

Prototype: `tools/research/pyodide-worker/` (module worker, pinned lock, Python edit, native reference), `packages/ifc-edit/src/topology-engine.ts` (engine-agnostic client), `apps/studio/test/pyodide/wall-edit-worker.spec.ts` (real browser). Host for the numbers: macOS arm64, Playwright 1.63 Chromium headless shell, Node 24.18, network to jsDelivr and github.io. Three consecutive runs; ranges shown.

### Version compatibility

| Item | Value |
|---|---|
| Pyodide | exactly 0.29.3 (Python 3.13.2), CDN `https://cdn.jsdelivr.net/pyodide/v0.29.3/full/`, `pyodide.mjs` hash-checked before import, other core files hash-recorded and verified by the test |
| IfcOpenShell WASM | `0.9.1+a963c38` modular wheels from `https://ifcopenshell.github.io/wasm-wheels/modular/0.9.1%2Ba963c38/`, 6 files, SHA-256 in `wheels.lock.json` |
| Tag | wheels are tagged `cp313-pyemscripten_2025_0_wasm32`; Pyodide 0.29.3 only installs them as `pyodide_2025_0_wasm32`. The worker re-tags the file name at install time; content is unchanged |
| Install order | must be lock order (schema parser, mapping, kernels, core, pure Python). Concurrent installs fail with `Failed to find dynamic library "ifcopenshell_parse_schema_ifc4.so"` |
| Reported version | the WASM wheel reports `ifcopenshell.version == "0.0.0"` (dev build); identity is the lock hash, not the runtime string |
| API drift vs native 0.9.0 | `ifcopenshell.util.placement.get_local_placement` does not exist in `0.9.1+a963c38` (renamed `get_placement`). Spike code avoids util helpers that moved; one shared Python file runs in both runtimes. Any shared Teldra Python must be run against both before release |
| Not needed | `isodate`, `lark` (declared dependencies) were not required by the edit path; installing with `deps=False` and the lock's Pyodide package set (micropip, numpy, shapely, python-dateutil, pyparsing) is sufficient for wall edits. `ifcopenshell.validate`/express paths were not exercised in the browser here |

### Correctness (acceptance: result equals native)

Input: `fixtures/projects/golden-home/building.ifc` (17 kB, 4 mitred walls, one door hosted in `wall:wall0` via `IfcRelVoidsElement` + `IfcRelFillsElement`). Edit: extend `wall0` to 6 m, move the east wall and extend the north wall (one transaction, `golden-home-door-wall-edit.json`), two regeneration passes over edited and connected walls.

- Native IfcOpenShell 0.9.0 output and Pyodide `0.9.1+a963c38` output are **byte-identical** (17,034 bytes, SHA-256 `91c1f8d2...6d1e`), including header, entity numbering and float formatting. No tolerance needed for this case.
- Evidence equal: per-wall volume and bounding box before/after (e.g. wall0 0.79575 m3 to 0.99731 m3 with the 0.9 x 0.075 x 2.1 m door void still cut), 1 void, 1 fill, 4 path connections, 48 GlobalIds with identical set hash.
- Pinned by `python/packages/teldra-ifc/tests/test_pyodide_spike_reference.py` (native side, runs in the normal Python CI) and the Playwright spec (WASM side), both against `native-reference.json`.
- The 21D `building.ifc` is not available in this environment (`examples/21d-sweethome3d` holds Git LFS pointers) and the current 21D IFC has no `Axis` representation, no opening bodies and no connections on its 82 walls (#160), so regeneration cannot run on it yet. The golden-home fixture is the smallest deterministic case with a hosted door and is the committed acceptance fixture.

### Timings (Chromium, three runs)

| Metric | Value | Proposed budget |
|---|---|---|
| Cold start, uncached (fetch + boot + packages + wheels + install + import) | 3.5 to 4.2 s (boot 1.0 to 1.2 s, packages 0.3 s, wheel fetch 0.3 s, install 0.9 to 1.1 s, import 0.9 to 1.2 s) | < 30 s (network-dependent, shown progress) |
| Start with wheels in Cache API and Pyodide in HTTP cache | 2.7 to 3.1 s | < 12 s |
| First edit after start (includes JIT/first-geometry warm-up, 0.76 to 1.35 s open) | 1.2 to 1.9 s | < 5 s |
| Warm edit, 3 walls plus neighbours, round trip incl. postMessage copy | median 93 to 129 ms, p95 149 to 240 ms (n = 10 per run) | p95 < 2 s |
| Python edit portion (regenerate x2 with mitre) | 150 to 220 ms | n/a |
| Worker WASM linear memory after edits | 108.5 MB (small file; grows, never shrinks) | to be set from the 21D measurement |

The browser cold start is slower than the Node figure in the capability matrix (0.9 + 0.6 + 0.3 s) because Node used local files; the browser path includes verification and network.

Budgets above are **proposed** for the spike and are not added to `quality/budgets.json` (shared with the CI budget workstream, #73). They are enforced as hard assertions in the spec for cold start, first edit and warm p95. ADR 0011 has no engine-load budget; the existing 5 s cold project and 2 s cached project startup budgets apply to the project, which does not wait for the engine (lazy).

### Download size

| Part | Raw | Notes |
|---|---|---|
| Pyodide runtime + stdlib + micropip + numpy + shapely + dateutil + pyparsing | 16.8 MB | jsDelivr, compressible |
| IfcOpenShell wheels (6) | 12.7 MB | core 3.2, schema 0.6, OpenCascade kernel 5.4, CGAL kernel 1.8, mapping and pure Python the rest |
| Total raw | 29.5 MB | 19 responses |
| Total on the wire (Chromium `responseBodySize`) | 22.5 MB | |

For scale, the Studio PWA precache is already 53.4 MiB (ADR 0022). Adding 29.5 MB to install-time precache is rejected: precache the engine only after the user first uses a topology edit (or an explicit "enable advanced editing" action), with a failed cache write not interrupting editing, exactly as ADR 0022 already requires for large derived assets. The 1800 KiB brotli lazy 3D runtime budget does not apply (separate lazy engine) but a separate engine-size budget should be set when the entry is added to `quality/budgets.json`.

### Failure behaviour

Verified in a real browser: unknown wall id and non-IFC input reject with `engine-failed`, the input bytes are untouched (the worker owns a transferred copy), and the same worker still serves a valid edit afterwards; a wheel whose bytes are altered is rejected with `integrity-failed` before install. `editWithFallback` maps any failure to the TypeScript path or an explicit `unsupported` result carrying the original bytes; a failed load is retryable (offline, then online) because the cached promise is cleared and the worker terminated.

### Seam finding (important)

`IfcWallAdapter` (`packages/application/src/ifc-wall-editor.ts`) is **synchronous**, and a worker is asynchronous. Making a worker synchronous needs `SharedArrayBuffer` + `Atomics.wait`, which requires cross-origin isolation headers that GitHub Pages cannot send and which would constrain embedding. The prototype instead keeps the seam unchanged: the async engine result is computed first, then `createPreparedWallAdapter` feeds it to the unmodified `IfcWallEditor`, which keeps its pre-edit snapshot. Tested (`packages/ifc-edit/test/topology-engine.test.ts`): apply gives the engine bytes, undo restores byte-identical input, redo re-applies, and a stale prepared result is refused with history untouched. The follow-up amendment to ADR 0023 is to add an async `prepare` step (engine call plus preview) before the synchronous commit rather than an async `apply`. No Pyodide, Python or Worker type appears in domain/application/projection; the client imports nothing outside `@teldra/ifc-edit` and its `WorkerLike` is structural.

## Platform constraints

- **CSP**: a CSP-hardened Studio needs `script-src 'wasm-unsafe-eval'` (Pyodide and the WASM wheels compile WebAssembly), `worker-src 'self' blob:` and `script-src blob:` while `pyodide.mjs` is imported from a verified blob, and `connect-src`/`script-src` for the CDN and wheel host unless everything is self-hosted. Self-hosting all assets removes the third-party origins. The prototype page sets no CSP; no CSP exists in Studio today, so this is a requirement for when one is added.
- **Isolation headers**: none required (no SharedArrayBuffer, no threads). The prototype server sends no COOP/COEP and the tests pass.
- **Offline (ADR 0022)**: wheels are cached verified-bytes-only in Cache API `teldra-wasm-wheels-v1` (stand-in for a service-worker precache). Pyodide core files rely on the HTTP cache in the prototype and must move into the versioned service-worker cache when self-hosted.
- **Memory**: WASM linear memory only grows. The worker should be terminated after an idle period; see Open items.

## Licence review (engineering review, not legal advice)

- IfcOpenShell is LGPL-3.0-or-later; every wheel carries `COPYING` and `COPYING.LESSER` in `dist-info/licenses`. Teldra uses it through public Python APIs, loaded dynamically from separately downloadable wheel files, which is the conventional LGPL shape: users can replace the wheels and the source is available. The WASM wheels statically contain OpenCascade and CGAL. Their licences were **not** audited here; CGAL packages are frequently GPL-3.0-or-later or commercial, which would change the conclusion if the shipped kernel links such packages. That is an unresolved compliance question, not an assumption of compatibility.
- Pyodide is MPL-2.0 and numpy/shapely are BSD-3-Clause per upstream; not re-verified here.
- Required before release: legal review of the kernel wheel contents; ship `COPYING`, `COPYING.LESSER` and a NOTICE listing wheel versions, hashes and the upstream source commit `a963c38`; keep the wheels as separate files the user can substitute (a documented developer override of `wheelBase` plus lock is implemented in the prototype for tests); a written source offer in the release notes.
- Outcome: no blocker found in package metadata for the IfcOpenShell part; **conditional**, pending the OpenCascade/CGAL review. Bonsai/Blender remain GPL-zone tools and an optional certification oracle only (ADR 0012).

## Provenance and pinning

`tools/research/pyodide-worker/wheels.lock.json` pins the Pyodide version and base URL, the SHA-256 and size of the Pyodide core files and of every wheel, and the Pyodide package versions with their upstream hashes. No wheel or runtime asset is committed. Adding these to `toolchain/manifest.json` (as ADR 0016 asks) is deferred to the integration change: the manifest SHA-256 is recorded in provenance fixtures, so editing it now would force unrelated fixture churn. The wheels remain "IfcOpenShell-org test wheels" outside PyPI (PEP 783 pending); the exact version differs from the 0.9.0 native pin, so certification must keep comparing native 0.9.0 and WASM `0.9.1+a963c38` outputs (as the committed test does) until both move to one released version.

## Cross-engine status

Run in `.github/workflows/pyodide-spike.yml` on ubuntu-latest (2 vCPU) with Playwright 1.63 engines. The byte-equality test passed in all three; numbers below are from that run (single run, shared runner, so noisier than the local ranges).

| Engine | Cold start | First edit | Warm edit median / p95 | Wire bytes |
|---|---|---|---|---|
| Chromium | 5.3 s | 2.0 s | 166 / 200 ms | 22.45 MB |
| Firefox | 5.3 s | 0.31 s | 127 / 143 ms | 22.44 MB |
| WebKit | 4.2 s | 0.34 s | 129 / 142 ms | 22.45 MB |

Engine differences: in Playwright WebKit on the http test origin the second worker start re-downloaded all six wheels (Cache API gave no hits although nothing threw), so the worker silently runs network-only there; Chromium and Firefox hit the cache for every wheel. The spec requires cache hits only for Chromium and Firefox. The production origin is https and must be re-checked in WebKit/Safari before relying on the offline claim. Playwright WebKit is a web-platform signal, not Safari certification (`quality/budgets.json`). The workflow is manual or path-triggered, not part of the required `ci.yml` jobs.

## Not measured

- 21D scale (64 MB IFC, 82 walls): memory ceiling, open time and edit latency in a browser. Node figures from the research (open 2.1 s, walls 0.1 s) are the only data; the file is not in this environment and the IFC lacks the prerequisites (#160).
- Mobile browsers and low-memory devices; behaviour when the WASM heap exceeds the tab limit (the worker would crash; `TopologyEngineError("engine-failed")` surfaces it, but the crash path has no test).
- Service-worker precache integration and quota-failure handling.
- `ifcopenshell.validate`, space footprint recompute and opening re-host (no IfcOpenShell API for the last two; #162).

## Open items

1. Self-hosted, hash-pinned storage for the wheels and Pyodide core, plus notices and source offer (release workstream).
2. Legal review of the kernel wheels (OpenCascade, CGAL).
3. Async `prepare` amendment in ADR 0023 and a Studio UI entry with explicit loading, offline and unsupported states.
4. Idle termination and memory ceiling policy after the 21D measurement.
5. Python edit service shared with #162 (`teldra-ifc`), tested against native 0.9.0 and the WASM wheel set.
6. Add the toolchain manifest entry and the engine-size and latency budgets once #73 lands.
