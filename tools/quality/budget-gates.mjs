import { createHash } from "node:crypto";

/**
 * Pure evaluators for the PR-lane accessibility and performance gates (#73).
 * Thresholds live only in quality/budgets.json; every violation names the
 * policy key it breached so reports point at the budget, not at a test.
 * Reference-harness budgets (interaction, startup, scale) stay in the
 * release-certification lane (see ADR 0011).
 */

const violation = (budget, measured, limit, detail) => ({ budget, measured, limit, detail });

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export const ASSET_GATES = ["initialShellBrotliKiB", "initialCssBrotliKiB", "lazyThreeDRuntimeBrotliKiB"];

export function evaluateBuildMetrics(policy, metrics) {
  const out = [];
  for (const key of ASSET_GATES) {
    const limit = policy.assetBudgets[key];
    const measured = metrics?.[key];
    const budget = `assetBudgets.${key}`;
    if (typeof measured !== "number" || !Number.isFinite(measured)) {
      out.push(violation(budget, null, limit, "metric missing from build-metrics.json"));
    } else if (measured > limit) {
      out.push(violation(budget, measured, limit, `${measured.toFixed(1)} KiB exceeds ${limit} KiB`));
    }
  }
  return out;
}

export function evaluateAxeViolations(policy, pageId, violations) {
  const limit = policy.ciGates.accessibility.maxViolations;
  if (violations.length <= limit) return [];
  const detail = `${pageId}: ${violations
    .map((v) => `${v.id}${v.impact ? ` (${v.impact})` : ""} x${v.nodes?.length ?? 1}`)
    .join(", ")}`;
  return [violation("ciGates.accessibility.maxViolations", violations.length, limit, detail)];
}

export function evaluateReducedMotion(policy, pageId, activeAnimations) {
  const limit = policy.ciGates.reducedMotion.maxActiveAnimations;
  return activeAnimations > limit
    ? [violation("ciGates.reducedMotion.maxActiveAnimations", activeAnimations, limit,
        `${pageId}: ${activeAnimations} animations still running under prefers-reduced-motion`)]
    : [];
}

export function evaluateLoadSamples(policy, pageId, samplesMs) {
  const limit = policy.ciGates.performance.shellLoadMedianMs;
  const budget = "ciGates.performance.shellLoadMedianMs";
  if (samplesMs.length === 0) return [violation(budget, null, limit, `${pageId}: no timing samples`)];
  const measured = median(samplesMs);
  return measured > limit
    ? [violation(budget, measured, limit, `${pageId}: median load ${measured.toFixed(0)} ms exceeds ${limit} ms`)]
    : [];
}

export function formatReport(violations) {
  if (violations.length === 0) return "all budgets within limits";
  return violations
    .map((v) => `BUDGET VIOLATION ${v.budget}: ${v.detail} (limit ${v.limit}, measured ${v.measured ?? "n/a"}) - ` +
      "fix the regression or change quality/budgets.json with measured evidence and review")
    .join("\n");
}

export function validateGatePolicy(policy) {
  const errors = [];
  const g = policy.ciGates;
  if (!g) return ["ciGates missing"];
  const a = g.accessibility;
  if (!Array.isArray(a?.axeTags) || a.axeTags.length === 0) errors.push("ciGates.accessibility.axeTags must be non-empty");
  else if (!a.axeTags.includes("wcag22aa")) errors.push("ciGates.accessibility.axeTags must include wcag22aa");
  if (!Number.isInteger(a?.maxViolations) || a.maxViolations < 0) errors.push("ciGates.accessibility.maxViolations must be a non-negative integer");
  else if (a.maxViolations !== 0) errors.push("ciGates.accessibility.maxViolations must remain 0");
  if (!Array.isArray(a?.pages) || a.pages.length === 0) errors.push("ciGates.accessibility.pages must be non-empty");
  else if (new Set(a.pages.map((p) => p.id)).size !== a.pages.length) errors.push("ciGates.accessibility.pages ids must be unique");
  if (!Number.isInteger(g.reducedMotion?.maxActiveAnimations) || g.reducedMotion.maxActiveAnimations < 0)
    errors.push("ciGates.reducedMotion.maxActiveAnimations must be a non-negative integer");
  const p = g.performance;
  if (!(p?.shellLoadMedianMs > 0)) errors.push("ciGates.performance.shellLoadMedianMs must be positive");
  if (!Number.isInteger(p?.samples) || p.samples < 3 || p.samples % 2 === 0) errors.push("ciGates.performance.samples must be an odd integer >= 3");
  return errors;
}

/** Digest over every gated threshold; changing one needs an explicit lock update in review. */
export function gateLockDigest(policy) {
  const gated = {
    accessibility: policy.accessibility,
    assetBudgets: policy.assetBudgets,
    interactionBudgets: policy.interactionBudgets,
    startupBudgets: policy.startupBudgets,
    referenceScale: policy.referenceScale,
    ciGates: policy.ciGates,
  };
  return createHash("sha256").update(JSON.stringify(gated)).digest("hex");
}
