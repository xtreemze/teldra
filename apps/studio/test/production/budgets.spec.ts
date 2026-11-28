import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  evaluateAxeViolations,
  evaluateLoadSamples,
  evaluateReducedMotion,
  formatReport,
  type BudgetViolation,
} from "../../../../tools/quality/budget-gates.mjs";

// PR-lane accessibility and performance gates (#73). Every threshold comes from
// quality/budgets.json; this file only measures and reports.
const policy = JSON.parse(
  readFileSync(new URL("../../../../quality/budgets.json", import.meta.url), "utf8"),
);
const { accessibility, performance } = policy.ciGates;
const report: Record<string, { violations: BudgetViolation[]; loadSamplesMs?: number[] }> = {};

test.afterAll(() => {
  mkdirSync("test-results", { recursive: true });
  writeFileSync("test-results/budget-report.json", JSON.stringify(report, null, 2));
});

for (const entry of accessibility.pages as { id: string; path: string }[]) {
  test(`budget gates: ${entry.id}`, async ({ page, baseURL }) => {
    const url = new URL(entry.path, baseURL!).href;
    const found: BudgetViolation[] = [];
    const samples: number[] = [];

    // Load-time budget: median of N cold navigations (no-store server, local), so one slow sample cannot flake.
    for (let i = 0; i < performance.samples; i++) {
      await page.goto(url, { waitUntil: "load" });
      samples.push(
        await page.evaluate(() => {
          const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
          return nav.loadEventEnd - nav.startTime;
        }),
      );
    }
    found.push(...evaluateLoadSamples(policy, entry.id, samples));

    const axe = await new AxeBuilder({ page }).withTags(accessibility.axeTags).analyze();
    found.push(...evaluateAxeViolations(policy, entry.id, axe.violations));

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(url, { waitUntil: "load" });
    await page.waitForTimeout(300);
    const running = await page.evaluate(
      () => document.getAnimations().filter((a) => a.playState === "running").length,
    );
    found.push(...evaluateReducedMotion(policy, entry.id, running));

    report[entry.id] = { violations: found, loadSamplesMs: samples };
    expect(found, formatReport(found)).toEqual([]);
  });
}
