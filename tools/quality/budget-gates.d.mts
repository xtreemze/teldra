export interface BudgetViolation { budget: string; measured: number | null; limit: number; detail: string }
export function median(values: number[]): number;
export function evaluateBuildMetrics(policy: unknown, metrics: Record<string, unknown>): BudgetViolation[];
export function evaluateAxeViolations(policy: unknown, pageId: string, violations: { id: string; impact?: string | null; nodes?: unknown[] }[]): BudgetViolation[];
export function evaluateReducedMotion(policy: unknown, pageId: string, activeAnimations: number): BudgetViolation[];
export function evaluateLoadSamples(policy: unknown, pageId: string, samplesMs: number[]): BudgetViolation[];
export function formatReport(violations: BudgetViolation[]): string;
export function validateGatePolicy(policy: unknown): string[];
export function gateLockDigest(policy: unknown): string;
