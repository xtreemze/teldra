import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { createSh3dImportLossEvent } from "@teldra/diagnostics";
import { ImportDiagnostics } from "./ImportDiagnostics";

const context = { eventId: "story:loss", timestamp: "2026-11-28T10:00:00Z", correlationId: "story:import" };
const lossReport = [
  { path: "sash", kind: "element", count: 16, status: "unsupported", classified: true },
  { path: "futureThing", kind: "element", count: 1, status: "unsupported", classified: false },
  { path: "baseboard", kind: "element", count: 75, status: "preserved-in-source-only", classified: true },
  { path: "pieceOfFurniture@catalogId", kind: "attribute", count: 129, status: "preserved-in-source-only", classified: true },
];
const withLosses = [createSh3dImportLossEvent({ sourceRetained: false, lossReport }, context)!];
const sourceRetained = [createSh3dImportLossEvent({ sourceRetained: true, lossReport: lossReport.slice(2) }, context)!];

const meta = {
  title: "Studio/ImportDiagnostics",
  component: ImportDiagnostics,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof ImportDiagnostics>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Unsupported features, source-only features, an unclassified flag, and the source not packaged. */
export const WithLosses: Story = { args: { events: withLosses, initiallyOpen: true } };
/** Informational: everything unmodelled is preserved in the packaged source.sh3d. */
export const SourceRetained: Story = { args: { events: sourceRetained, initiallyOpen: true } };
/** Trigger only; the dialog opens on demand. */
export const Closed: Story = { args: { events: withLosses } };
/** A lossless import renders nothing. */
export const Lossless: Story = { args: { events: [] } };
