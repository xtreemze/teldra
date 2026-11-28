import { readFile, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  evaluateAxeViolations,
  evaluateBuildMetrics,
  evaluateLoadSamples,
  evaluateReducedMotion,
  formatReport,
} from "./budget-gates.mjs";

/** Evaluates build metrics and the Playwright budget report against quality/budgets.json. */
export function evaluateReports(policy, metrics, browserReport) {
  const violations = evaluateBuildMetrics(policy, metrics);
  for (const page of policy.ciGates.accessibility.pages) {
    const entry = browserReport[page.id];
    if (!entry) {
      violations.push({ budget: "ciGates.accessibility.pages", measured: null, limit: 1, detail: `${page.id}: no browser measurements recorded` });
      continue;
    }
    violations.push(
      ...evaluateAxeViolations(policy, page.id, entry.axeViolations),
      ...evaluateReducedMotion(policy, page.id, entry.runningAnimationsReduced),
      ...evaluateLoadSamples(policy, page.id, entry.loadSamplesMs),
    );
  }
  return violations;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const read = async (path) => JSON.parse(await readFile(resolve(root, path), "utf8"));
  const policy = await read("quality/budgets.json");
  const metrics = await read("apps/studio/dist/build-metrics.json");
  const browserReport = await read("apps/studio/budget-reports/budget-report.json");
  const violations = evaluateReports(policy, metrics, browserReport);
  await writeFile(resolve(root, "apps/studio/budget-reports/budget-verdict.json"), JSON.stringify({ violations }, null, 2));
  console.log(formatReport(violations));
  process.exit(violations.length ? 1 : 0);
}
