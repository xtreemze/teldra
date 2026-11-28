import { readFile, writeFile } from "node:fs/promises";
import { brotliCompressSync } from "node:zlib";
import { evaluateBuildMetrics, formatReport } from "../quality/budget-gates.mjs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const dist = resolve(root,"apps/studio/dist");
const manifest = JSON.parse(await readFile(resolve(dist,".vite/manifest.json"),"utf8"));
const budget = JSON.parse(await readFile(resolve(root,"quality/budgets.json"),"utf8"));
const initial = new Set();
function visit(key) { if (initial.has(key)) return; initial.add(key); for(const value of manifest[key]?.imports ?? []) visit(value); }
for(const [key,value] of Object.entries(manifest)) if(value.isEntry) visit(key);
const shellFiles = new Set([...initial].map(key=>manifest[key].file));
const cssFiles = new Set([...initial].flatMap(key=>manifest[key].css??[]));
const size = async files => { let bytes=0; for(const file of files) bytes += brotliCompressSync(await readFile(resolve(dist,file))).byteLength; return bytes/1024; };
// Everything reachable only through dynamic import (3D runtime, IFC loaders, lazy UI) counts against the lazy runtime budget.
const lazyJsFiles = new Set(Object.values(manifest).map(value=>value.file).filter(file=>file.endsWith(".js") && !shellFiles.has(file)));
const metrics = {initialShellBrotliKiB: await size(shellFiles), initialCssBrotliKiB: await size(cssFiles), lazyThreeDRuntimeBrotliKiB: await size(lazyJsFiles), sourceCommit: process.env.GITHUB_SHA ?? null,
  note: "Actual Brotli-compressed initial static import graph; lazyThreeDRuntimeBrotliKiB is every other JS chunk; WASM excluded."};
const violations = evaluateBuildMetrics(budget, metrics);
await writeFile(resolve(dist,"build-metrics.json"),JSON.stringify({...metrics, violations},null,2));
if (violations.length) throw new Error(formatReport(violations));
console.log(JSON.stringify(metrics));
