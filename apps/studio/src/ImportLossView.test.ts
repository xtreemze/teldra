import { describe, expect, it } from "vite-plus/test";
import { createSh3dImportLossEvent } from "@teldra/diagnostics";
import { describeImportLoss } from "./ImportLossView";

const context = { eventId: "e:1", timestamp: "2026-11-28T10:00:00Z", correlationId: "c:1" };
const report = {
  sourceRetained: false,
  lossReport: [
    { path: "sash", kind: "element", count: 16, status: "unsupported", classified: true },
    { path: "baseboard", kind: "element", count: 75, status: "preserved-in-source-only", classified: true },
    { path: "futureThing", kind: "element", count: 1, status: "unsupported", classified: false },
  ],
};

describe("describeImportLoss (#164)", () => {
  it("is undefined when there are no loss events", () => {
    expect(describeImportLoss(undefined)).toBeUndefined();
    expect(describeImportLoss([])).toBeUndefined();
  });

  it("groups lost features by status with unclassified paths flagged", () => {
    const view = describeImportLoss([createSh3dImportLossEvent(report, context)!])!;
    expect(view.level).toBe("warn");
    expect(view.groups.map((g) => g.status)).toEqual(["unsupported", "preserved-in-source-only"]);
    expect(view.groups[0]!.items).toEqual([
      { path: "futureThing", unclassified: true },
      { path: "sash", unclassified: false },
    ]);
    expect(view.groups[1]!.items).toEqual([{ path: "baseboard", unclassified: false }]);
    expect(view.unclassifiedCount).toBe(1);
  });

  it("states whether the source file is retained in the project", () => {
    const lost = describeImportLoss([createSh3dImportLossEvent(report, context)!])!;
    expect(lost.sourceRetained).toBe(false);
    expect(lost.sourceNote).toMatch(/not packaged/);
    const kept = describeImportLoss([createSh3dImportLossEvent({ ...report, sourceRetained: true }, context)!])!;
    expect(kept.sourceRetained).toBe(true);
    expect(kept.sourceNote).toMatch(/source\.sh3d/);
  });

  it("omits empty groups and is info when nothing is unsupported", () => {
    const view = describeImportLoss([createSh3dImportLossEvent({ sourceRetained: true, lossReport: [report.lossReport[1]] }, context)!])!;
    expect(view.level).toBe("info");
    expect(view.groups.map((g) => g.status)).toEqual(["preserved-in-source-only"]);
  });

  it("ignores events that are not SH3D import loss events", () => {
    const other = { ...createSh3dImportLossEvent(report, context)!, code: "other.thing" };
    expect(describeImportLoss([other])).toBeUndefined();
  });
});
