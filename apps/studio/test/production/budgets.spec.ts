import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// PR-lane accessibility and performance measurements (#73). Thresholds live only in
// quality/budgets.json and are enforced against the written report by
// tools/quality/check-budgets.mjs, which names each violated budget.
const policy = JSON.parse(
  readFileSync(new URL("../../../../quality/budgets.json", import.meta.url), "utf8"),
);
const { accessibility, performance } = policy.ciGates;
const report: Record<string, { loadSamplesMs: number[]; axeViolations: unknown[]; runningAnimationsReduced: number }> = {};

test.afterAll(() => {
  mkdirSync("budget-reports", { recursive: true });
  writeFileSync("budget-reports/budget-report.json", JSON.stringify(report, null, 2));
});

for (const entry of accessibility.pages as { id: string; path: string }[]) {
  test(`budget gates: ${entry.id}`, async ({ page, baseURL }) => {
    const url = new URL(entry.path, baseURL!).href;
    const samples: number[] = [];

    // Load-time: N cold navigations; the gate uses the median so one slow sample cannot flake.
    for (let i = 0; i < performance.samples; i++) {
      await page.goto(url, { waitUntil: "load" });
      samples.push(
        await page.evaluate(() => {
          const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
          return nav.loadEventEnd - nav.startTime;
        }),
      );
    }

    const axe = await new AxeBuilder({ page }).withTags(accessibility.axeTags).analyze();

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(url, { waitUntil: "load" });
    await page.waitForTimeout(300);
    const running = await page.evaluate(
      () => document.getAnimations().filter((a) => a.playState === "running").length,
    );

    report[entry.id] = {
      loadSamplesMs: samples,
      axeViolations: axe.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target) })),
      runningAnimationsReduced: running,
    };
  });
}
