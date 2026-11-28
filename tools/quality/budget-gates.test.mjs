import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateAxeViolations,
  evaluateBuildMetrics,
  evaluateLoadSamples,
  evaluateReducedMotion,
  formatReport,
  gateLockDigest,
  median,
  validateGatePolicy,
} from "./budget-gates.mjs";

const policy = JSON.parse(readFileSync(new URL("../../quality/budgets.json", import.meta.url), "utf8"));
const lock = JSON.parse(readFileSync(new URL("../../quality/budget-lock.json", import.meta.url), "utf8"));
const gates = policy.ciGates;

test("the checked-in gate policy is valid and matches its lock digest", () => {
  assert.deepEqual(validateGatePolicy(policy), []);
  assert.equal(lock.sha256, gateLockDigest(policy), "budget change requires `node tools/quality/check-policy.mjs --update-lock`");
});

test("silently loosening a budget breaks the lock digest", () => {
  const loosened = structuredClone(policy);
  loosened.assetBudgets.initialShellBrotliKiB *= 2;
  assert.notEqual(gateLockDigest(loosened), lock.sha256);
  const noGates = structuredClone(policy);
  noGates.ciGates.accessibility.maxViolations = 5;
  assert.notEqual(gateLockDigest(noGates), lock.sha256);
});

test("policy validation rejects a gate that cannot fail", () => {
  const bad = structuredClone(policy);
  bad.ciGates.accessibility.maxViolations = -1;
  bad.ciGates.accessibility.axeTags = [];
  bad.ciGates.accessibility.pages = [];
  const errors = validateGatePolicy(bad);
  assert.ok(errors.length >= 3, errors.join("; "));
});

test("in-budget build metrics pass", () => {
  const ok = { initialShellBrotliKiB: 117, initialCssBrotliKiB: 8, lazyThreeDRuntimeBrotliKiB: 1200 };
  assert.deepEqual(evaluateBuildMetrics(policy, ok), []);
});

test("over-budget build metrics fail naming each violated budget", () => {
  const over = {
    initialShellBrotliKiB: policy.assetBudgets.initialShellBrotliKiB + 1,
    initialCssBrotliKiB: 1,
    lazyThreeDRuntimeBrotliKiB: policy.assetBudgets.lazyThreeDRuntimeBrotliKiB + 0.5,
  };
  const violations = evaluateBuildMetrics(policy, over);
  assert.deepEqual(violations.map((v) => v.budget).sort(), [
    "assetBudgets.initialShellBrotliKiB",
    "assetBudgets.lazyThreeDRuntimeBrotliKiB",
  ]);
  assert.match(formatReport(violations), /assetBudgets\.initialShellBrotliKiB.*exceeds/);
});

test("missing build metrics are a violation, not a silent pass", () => {
  const violations = evaluateBuildMetrics(policy, { initialShellBrotliKiB: 1 });
  assert.ok(violations.some((v) => v.budget === "assetBudgets.initialCssBrotliKiB"));
});

test("axe violations beyond the gate fail with rule ids", () => {
  assert.deepEqual(evaluateAxeViolations(policy, "studio-shell", []), []);
  const found = evaluateAxeViolations(policy, "studio-shell", [
    { id: "color-contrast", impact: "serious", nodes: [{}, {}] },
  ]);
  assert.equal(found.length, 1);
  assert.equal(found[0].budget, "ciGates.accessibility.maxViolations");
  assert.match(found[0].detail, /color-contrast/);
});

test("active animations under reduced motion fail", () => {
  assert.deepEqual(evaluateReducedMotion(policy, "studio-shell", 0), []);
  const found = evaluateReducedMotion(policy, "studio-shell", 2);
  assert.equal(found[0].budget, "ciGates.reducedMotion.maxActiveAnimations");
});

test("load timing gate uses the median so one noisy sample does not flake", () => {
  const limit = gates.performance.shellLoadMedianMs;
  assert.equal(median([5, 1, 3]), 3);
  assert.deepEqual(evaluateLoadSamples(policy, "studio-shell", [100, limit * 10, 120]), []);
  const slow = evaluateLoadSamples(policy, "studio-shell", [limit + 1, limit + 2, limit + 3]);
  assert.equal(slow[0].budget, "ciGates.performance.shellLoadMedianMs");
  assert.ok(evaluateLoadSamples(policy, "studio-shell", []).length === 1, "no samples must fail");
});

test("report evaluation fails an axe-violating, over-budget run end to end", async () => {
  const { evaluateReports } = await import("./check-budgets.mjs");
  const pages = Object.fromEntries(gates.accessibility.pages.map((p) => [p.id, { loadSamplesMs: [10, 12, 11], axeViolations: [], runningAnimationsReduced: 0 }]));
  const metrics = { initialShellBrotliKiB: 100, initialCssBrotliKiB: 10, lazyThreeDRuntimeBrotliKiB: 1000 };
  assert.deepEqual(evaluateReports(policy, metrics, pages), []);
  const bad = structuredClone(pages);
  bad["studio-shell"].axeViolations = [{ id: "button-name", impact: "critical", nodes: [["button"]] }];
  delete bad.onboarding;
  const found = evaluateReports(policy, { ...metrics, initialCssBrotliKiB: 1e6 }, bad);
  assert.equal(found.length, 3);
});
