import { describe, expect, it } from "vite-plus/test";
import { validateDiagnosticEvent } from "../src/index.js";
import {
  createSh3dImportLossEvent,
  summarizeSh3dImportLoss,
} from "../src/sh3d-import-loss.js";

const report = {
  sourceRetained: false,
  lossReport: [
    { path: "sash", kind: "element", count: 16, status: "unsupported", classified: true },
    { path: "baseboard", kind: "element", count: 75, status: "preserved-in-source-only", classified: true },
    { path: "pieceOfFurniture@catalogId", kind: "attribute", count: 129, status: "preserved-in-source-only", classified: true },
    { path: "futureThing", kind: "element", count: 1, status: "unsupported", classified: false },
  ],
};
const context = {
  eventId: "event:sh3d-loss:1",
  timestamp: "2026-11-28T10:00:00Z",
  correlationId: "correlation:import-1",
};

describe("SH3D import loss diagnostics (#164)", () => {
  it("summarises the loss report by contract status", () => {
    expect(summarizeSh3dImportLoss(report)).toEqual({
      preservedInSourceOnly: 2,
      unsupported: 2,
      unclassified: 1,
      sourceRetained: false,
      preservedInSourceOnlyPaths: ["baseboard", "pieceOfFurniture@catalogId"],
      unsupportedPaths: ["futureThing", "sash"],
      unclassifiedPaths: ["futureThing"],
    });
  });

  it("returns undefined for reports without a loss report (older projects)", () => {
    expect(summarizeSh3dImportLoss({})).toBeUndefined();
    expect(summarizeSh3dImportLoss(null)).toBeUndefined();
    expect(summarizeSh3dImportLoss({ lossReport: "nope" })).toBeUndefined();
  });

  it("rejects malformed entries instead of guessing", () => {
    expect(
      summarizeSh3dImportLoss({ lossReport: [{ path: "x", status: "bogus" }] }),
    ).toBeUndefined();
  });

  it("creates a valid warn event naming unsupported paths", () => {
    const event = createSh3dImportLossEvent(report, context);
    expect(event).toBeDefined();
    expect(validateDiagnosticEvent(event)).toEqual({ valid: true, issues: [] });
    expect(event?.level).toBe("warn");
    expect(event?.subsystem).toBe("sh3d-import");
    expect(event?.code).toBe("sh3d.import.loss");
    expect(event?.userMessage).toContain("2 unsupported");
    expect(event?.fields.unsupportedPaths?.value).toEqual(["futureThing", "sash"]);
    expect(event?.fields.preservedInSourceOnlyPaths?.value).toEqual([
      "baseboard",
      "pieceOfFurniture@catalogId",
    ]);
  });

  it("is informational when everything unmodelled is preserved in the source", () => {
    const event = createSh3dImportLossEvent(
      { lossReport: [report.lossReport[1]], sourceRetained: true },
      context,
    );
    expect(event?.level).toBe("info");
    expect(event?.fields.sourceRetained?.value).toBe(true);
  });

  it("emits no event for a lossless import", () => {
    expect(createSh3dImportLossEvent({ lossReport: [] }, context)).toBeUndefined();
  });
});
