import { describe, expect, it } from "vite-plus/test";
import goldenTwin from "../../../fixtures/projects/golden-home/twin.json";
import futureTwin from "../../../fixtures/compat/future-twin-9.0.0.json";
import legacyTwin from "../../../fixtures/compat/legacy-twin-0.0.1.json";
import {
  CURRENT_TWIN_SCHEMA_VERSION,
  MigrationRegistry,
  ProjectFormatError,
  parseProjectManifest,
  parseTwinProject,
  validateTwinProject,
} from "../src/index.js";

// Test-only step: the real registry deliberately has no pre-0.1.0 steps yet.
const legacyRegistry = new MigrationRegistry(
  "schemaVersion",
  CURRENT_TWIN_SCHEMA_VERSION,
  [
    {
      from: "0.0.1",
      to: CURRENT_TWIN_SCHEMA_VERSION,
      migrate: (value) => {
        const { references, ...building } = value.building as Record<string, unknown>;
        return {
          ...value,
          schemaVersion: CURRENT_TWIN_SCHEMA_VERSION,
          building: { ...building, refs: references },
        };
      },
    },
  ],
);

describe("compatibility corpus: format versions", () => {
  it("migrates the legacy twin to the current schema without changing any canonical identity", () => {
    const migrated = legacyRegistry.migrate(structuredClone(legacyTwin));
    const result = validateTwinProject(migrated);

    expect(result.valid).toBe(true);
    expect(migrated).toEqual(goldenTwin);
  });

  it("does not mutate the stored legacy document while migrating", () => {
    const before = JSON.stringify(legacyTwin);
    legacyRegistry.migrate(legacyTwin);
    expect(JSON.stringify(legacyTwin)).toBe(before);
  });

  it("rejects the legacy twin with a typed migration error when no step is registered", () => {
    try {
      parseTwinProject(structuredClone(legacyTwin));
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ProjectFormatError);
      expect((error as ProjectFormatError).issues[0]).toMatchObject({
        source: "migration",
        path: "/schemaVersion",
      });
    }
  });

  it("refuses a newer twin instead of loading a subset of it", () => {
    try {
      parseTwinProject(structuredClone(futureTwin));
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ProjectFormatError);
      expect((error as ProjectFormatError).issues[0]?.message).toContain("9.0.0");
    }
  });

  it("refuses a newer project manifest with a typed error", () => {
    expect(() =>
      parseProjectManifest({
        formatVersion: "9.0.0",
        building: { path: "building.ifc", sha256: "0".repeat(64) },
        twin: { path: "twin.json", sha256: "0".repeat(64) },
      }),
    ).toThrow(ProjectFormatError);
  });

  it.each([
    ["null", null],
    ["array", []],
    ["string", "0.1.0"],
    ["missing version", { building: {}, devices: [], bindings: [] }],
    ["numeric version", { schemaVersion: 1 }],
  ])("reports a malformed twin (%s) as ProjectFormatError, never a raw exception", (_name, value) => {
    expect(() => parseTwinProject(value)).toThrow(ProjectFormatError);
  });
});
