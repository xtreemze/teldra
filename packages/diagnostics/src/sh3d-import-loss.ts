import { publicField, type DiagnosticEvent } from "./index.js";

export interface Sh3dImportLossSummary {
  readonly preservedInSourceOnly: number;
  readonly unsupported: number;
  readonly unclassified: number;
  readonly sourceRetained: boolean;
  readonly preservedInSourceOnlyPaths: readonly string[];
  readonly unsupportedPaths: readonly string[];
  readonly unclassifiedPaths: readonly string[];
}

export interface Sh3dImportLossEventContext {
  readonly eventId: string;
  readonly timestamp: string;
  readonly correlationId: string;
  readonly operationId?: string;
}

interface LossEntry {
  readonly path: string;
  readonly status: "preserved-in-source-only" | "unsupported";
  readonly classified: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseEntry(value: unknown): LossEntry | undefined {
  if (!isRecord(value)) return undefined;
  const { path, status, classified } = value;
  if (typeof path !== "string" || path.length === 0) return undefined;
  if (status !== "preserved-in-source-only" && status !== "unsupported") return undefined;
  if (typeof classified !== "boolean") return undefined;
  return { path, status, classified };
}

/**
 * Reads the `lossReport` of an `import-report.json` (ADR 0007). Returns
 * undefined when the report predates the contract or is malformed, so callers
 * never present guessed numbers.
 */
export function summarizeSh3dImportLoss(report: unknown): Sh3dImportLossSummary | undefined {
  if (!isRecord(report) || !Array.isArray(report.lossReport)) return undefined;
  const entries: LossEntry[] = [];
  for (const raw of report.lossReport) {
    const entry = parseEntry(raw);
    if (entry === undefined) return undefined;
    entries.push(entry);
  }
  const paths = (select: (entry: LossEntry) => boolean): string[] =>
    entries
      .filter(select)
      .map((entry) => entry.path)
      .sort();
  return {
    preservedInSourceOnly: entries.filter((entry) => entry.status === "preserved-in-source-only")
      .length,
    unsupported: entries.filter((entry) => entry.status === "unsupported").length,
    unclassified: entries.filter((entry) => !entry.classified).length,
    sourceRetained: report.sourceRetained === true,
    preservedInSourceOnlyPaths: paths((entry) => entry.status === "preserved-in-source-only"),
    unsupportedPaths: paths((entry) => entry.status === "unsupported"),
    unclassifiedPaths: paths((entry) => !entry.classified),
  };
}

/** A diagnostic event for Studio's diagnostics surface, or undefined for a lossless import. */
export function createSh3dImportLossEvent(
  report: unknown,
  context: Sh3dImportLossEventContext,
): DiagnosticEvent | undefined {
  const summary = summarizeSh3dImportLoss(report);
  if (summary === undefined || summary.preservedInSourceOnly + summary.unsupported === 0) {
    return undefined;
  }
  const level = summary.unsupported > 0 ? "warn" : "info";
  const where = summary.sourceRetained
    ? "the packaged source.sh3d"
    : "the original .sh3d file (not packaged)";
  return {
    schemaVersion: "0.1.0",
    eventId: context.eventId,
    timestamp: context.timestamp,
    level,
    subsystem: "sh3d-import",
    code: "sh3d.import.loss",
    correlationId: context.correlationId,
    ...(context.operationId === undefined ? {} : { operationId: context.operationId }),
    userMessage:
      `Sweet Home 3D import: ${summary.unsupported} unsupported and ` +
      `${summary.preservedInSourceOnly} source-only feature kinds were not converted.`,
    detail: `Source-only data remains only in ${where}.`,
    fields: {
      preservedInSourceOnly: publicField(summary.preservedInSourceOnly),
      unsupported: publicField(summary.unsupported),
      unclassified: publicField(summary.unclassified),
      sourceRetained: publicField(summary.sourceRetained),
      preservedInSourceOnlyPaths: publicField([...summary.preservedInSourceOnlyPaths]),
      unsupportedPaths: publicField([...summary.unsupportedPaths]),
      unclassifiedPaths: publicField([...summary.unclassifiedPaths]),
    },
  };
}
