// Tiny static server for the spike: serves only this directory (started by apps/studio/playwright.pyodide.config.ts).
// Sends no COOP/COEP headers on purpose: the worker must not depend on SharedArrayBuffer.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const types = { ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript", ".json": "application/json", ".py": "text/plain", ".ifc": "text/plain" };
export function serve(port) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    const file = path.join(here, url.pathname === "/" ? "harness.html" : decodeURIComponent(url.pathname.slice(1)));
    if (!path.resolve(file).startsWith(here + path.sep)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream" }).end(data);
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { await serve(Number(process.argv[2] ?? 4181)); console.log("listening"); }
