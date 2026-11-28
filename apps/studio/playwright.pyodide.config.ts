import {defineConfig} from "@playwright/test";

// Spike #161: real-browser test for IfcOpenShell-in-Pyodide in a Web Worker. Chromium by default;
// set TELDRA_PYODIDE_BROWSER=firefox|webkit for the cross-engine run (.github/workflows/pyodide-spike.yml).
const browserName = (process.env.TELDRA_PYODIDE_BROWSER ?? "chromium") as "chromium" | "firefox" | "webkit";
export default defineConfig({
  testDir: "./test/pyodide",
  timeout: 180_000,
  expect: {timeout: 60_000},
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {browserName, baseURL: "http://127.0.0.1:4181/", trace: "retain-on-failure"},
  webServer: {command: "node ../../tools/research/pyodide-worker/serve.mjs 4181", port: 4181, reuseExistingServer: !process.env.CI},
});
