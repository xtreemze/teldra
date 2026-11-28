import type { DiagnosticEvent } from "@teldra/diagnostics";

export type ImportLossStatus = "unsupported" | "preserved-in-source-only";

export interface ImportLossItem {
  readonly path: string;
  /** True when the SH3D completeness contract does not classify this feature (a parser gap, not a known loss). */
  readonly unclassified: boolean;
}

export interface ImportLossGroup {
  readonly status: ImportLossStatus;
  readonly title: string;
  readonly explanation: string;
  readonly items: readonly ImportLossItem[];
}

export interface ImportLossView {
  readonly level: "info" | "warn";
  readonly headline: string;
  readonly sourceRetained: boolean;
  readonly sourceNote: string;
  readonly unclassifiedCount: number;
  readonly groups: readonly ImportLossGroup[];
}

const LOSS_CODE = "sh3d.import.loss";

function strings(event: DiagnosticEvent, name: string): readonly string[] {
  const value = event.fields[name]?.value;
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** Read-only projection of the SH3D import loss event for display; never canonical data. */
export function describeImportLoss(events: readonly DiagnosticEvent[] | undefined): ImportLossView | undefined {
  const event = events?.find((candidate) => candidate.code === LOSS_CODE);
  if (event === undefined) return undefined;
  const unclassified = new Set(strings(event, "unclassifiedPaths"));
  const toItems = (paths: readonly string[]): ImportLossItem[] =>
    paths.map((path) => ({ path, unclassified: unclassified.has(path) }));
  const sourceRetained = event.fields.sourceRetained?.value === true;
  const candidates: ImportLossGroup[] = [
    {
      status: "unsupported",
      title: "Unsupported",
      explanation: "Not converted and not modelled by Teldra. Check these in the original Sweet Home 3D file.",
      items: toItems(strings(event, "unsupportedPaths")),
    },
    {
      status: "preserved-in-source-only",
      title: "Preserved in source only",
      explanation: "Not converted into the building or twin, but kept in the source Sweet Home 3D data.",
      items: toItems(strings(event, "preservedInSourceOnlyPaths")),
    },
  ];
  return {
    level: event.level === "warn" ? "warn" : "info",
    headline: event.userMessage ?? "Some Sweet Home 3D features were not converted.",
    sourceRetained,
    sourceNote: sourceRetained
      ? "Source-only data remains in the packaged source.sh3d."
      : "Source-only data remains only in the original .sh3d file (not packaged in this project).",
    unclassifiedCount: unclassified.size,
    groups: candidates.filter((group) => group.items.length > 0),
  };
}
