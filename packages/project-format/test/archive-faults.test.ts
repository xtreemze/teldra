import { describe, expect, it } from "vite-plus/test";
import goldenAppearance from "../../../fixtures/projects/golden-home/appearance.manifest.json";
import goldenLighting from "../../../fixtures/projects/golden-home/lighting.manifest.json";
import goldenScene from "../../../fixtures/projects/golden-home/scene.manifest.json";
import goldenTwin from "../../../fixtures/projects/golden-home/twin.json";
import {
  ProjectFormatError,
  TeldraArchiveError,
  encodeCompressedZip,
  encodeStoredZip,
  openTeldraArchive,
  sha256Bytes,
  type TeldraArchiveEntry,
} from "../src/index.js";

const enc = new TextEncoder();
const json = (value: unknown): Uint8Array => enc.encode(`${JSON.stringify(value, null, 2)}\n`);
const IFC = enc.encode("ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n");
const documents = new Map<string, Uint8Array>([
  ["building.ifc", IFC],
  ["twin.json", json(goldenTwin)],
  ["scene.manifest.json", json(goldenScene)],
  ["appearance.manifest.json", json(goldenAppearance)],
  ["lighting.manifest.json", json(goldenLighting)],
]);
const read = (name: string): Uint8Array => {
  if (name === "project.json") return projectBytes;
  return documents.get(name)!;
};
const manifest = {
  formatVersion: "0.1.0",
  building: { path: "building.ifc", sha256: await sha256Bytes(IFC) },
  twin: { path: "twin.json", sha256: await sha256Bytes(documents.get("twin.json")!) },
  derived: await Promise.all(
    ["scene.manifest.json", "appearance.manifest.json", "lighting.manifest.json"].map(
      async (path) => ({ path, sha256: await sha256Bytes(documents.get(path)!) }),
    ),
  ),
};
const projectBytes = json(manifest);
const names = ["project.json", ...documents.keys()];
const goldenEntries = (): TeldraArchiveEntry[] =>
  names.map((path) => ({ path, bytes: read(path) }));

const isTypedFailure = (error: unknown): boolean =>
  error instanceof TeldraArchiveError || error instanceof ProjectFormatError;

async function expectTypedRejection(bytes: Uint8Array): Promise<void> {
  const error = await openTeldraArchive(bytes).then(
    () => null,
    (e: unknown) => e,
  );
  expect(error, "archive unexpectedly opened").not.toBeNull();
  expect(isTypedFailure(error), `untyped failure: ${String(error)}`).toBe(true);
}

describe("archive fault injection on golden-home bytes", () => {
  it("opens the unmodified fixture archive (control)", async () => {
    const archive = await openTeldraArchive(encodeStoredZip(goldenEntries()));
    expect(archive.twin.devices[0]?.id).toBe("device:living-room-floor-lamp");
  });

  it("rejects every truncation of a stored archive with a typed error", async () => {
    const bytes = encodeStoredZip(goldenEntries());
    // Every prefix near the end record, then a stride across the body.
    const lengths = new Set<number>();
    for (let n = 0; n < Math.min(bytes.length, 600); n += 1) lengths.add(n);
    for (let n = bytes.length - 400; n < bytes.length; n += 1) lengths.add(n);
    for (let n = 0; n < bytes.length; n += 997) lengths.add(n);
    for (const length of lengths) {
      if (length >= bytes.length) continue;
      await expectTypedRejection(bytes.slice(0, length));
    }
  });

  it("rejects every truncation of a compressed archive with a typed error", async () => {
    const bytes = await encodeCompressedZip(goldenEntries());
    for (let n = Math.max(0, bytes.length - 300); n < bytes.length; n += 1) {
      await expectTypedRejection(bytes.slice(0, n));
    }
    for (let n = 0; n < bytes.length; n += 389) {
      await expectTypedRejection(bytes.slice(0, n));
    }
  });

  it("never opens corrupted data silently: any single-byte flip is a typed failure or an identical project", async () => {
    const bytes = encodeStoredZip(goldenEntries());
    const baseline = await openTeldraArchive(bytes);
    const baselineTwin = JSON.stringify(baseline.twin);
    for (let i = 0; i < bytes.length; i += 13) {
      const mutated = bytes.slice();
      mutated[i] = mutated[i]! ^ 0xff;
      const outcome: unknown = await openTeldraArchive(mutated).then(
        (archive) => archive,
        (e: unknown) => e,
      );
      if (outcome instanceof Error) {
        expect(isTypedFailure(outcome), `byte ${i}: ${outcome.name}: ${outcome.message}`).toBe(true);
      } else {
        // Flips in ignorable header fields may open, but never to different canonical data.
        expect(JSON.stringify((outcome as { twin: unknown }).twin)).toBe(baselineTwin);
      }
    }
  });

  it("rejects empty, garbage and non-ZIP input", async () => {
    await expectTypedRejection(new Uint8Array());
    await expectTypedRejection(new Uint8Array(64));
    await expectTypedRejection(new TextEncoder().encode("{\"formatVersion\":\"0.1.0\"}".repeat(10)));
  });

  it("rejects an archive missing project.json or the twin", async () => {
    await expectTypedRejection(
      encodeStoredZip(goldenEntries().filter((e) => e.path !== "project.json")),
    );
    await expectTypedRejection(
      encodeStoredZip(goldenEntries().filter((e) => e.path !== "twin.json")),
    );
  });

  it("rejects invalid JSON in the manifest and in the twin", async () => {
    const entries = goldenEntries();
    const swap = (path: string, bytes: Uint8Array) =>
      entries.map((e) => (e.path === path ? { path, bytes } : e));
    const truncated = (path: string) => read(path).slice(0, 40);

    await expectTypedRejection(encodeStoredZip(swap("project.json", truncated("project.json"))));
    // Twin truncated but manifest hash re-sealed so only the JSON fault is exercised.
    const brokenTwin = truncated("twin.json");
    const sealedManifest = JSON.parse(new TextDecoder().decode(read("project.json")));
    sealedManifest.twin.sha256 = await sha256Bytes(brokenTwin);
    const sealed = swap("twin.json", brokenTwin).map((e) =>
      e.path === "project.json"
        ? { path: e.path, bytes: new TextEncoder().encode(JSON.stringify(sealedManifest)) }
        : e,
    );
    await expectTypedRejection(encodeStoredZip(sealed));
  });

  it("rejects a hash-consistent archive whose twin is from an unsupported newer format", async () => {
    const future = JSON.parse(new TextDecoder().decode(read("twin.json")));
    future.schemaVersion = "9.0.0";
    const twinBytes = new TextEncoder().encode(JSON.stringify(future));
    const manifest = JSON.parse(new TextDecoder().decode(read("project.json")));
    manifest.twin.sha256 = await sha256Bytes(twinBytes);
    const entries = goldenEntries().map((e) => {
      if (e.path === "twin.json") return { path: e.path, bytes: twinBytes };
      if (e.path === "project.json") {
        return { path: e.path, bytes: new TextEncoder().encode(JSON.stringify(manifest)) };
      }
      return e;
    });

    const error = await openTeldraArchive(encodeStoredZip(entries)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProjectFormatError);
  });

  it.each([
    "../escape.txt",
    "/abs/path.txt",
    "a/../../b.txt",
    "C:\\windows\\x.txt",
    "dir//double.txt",
  ])("refuses to encode unsafe path %s", (path) => {
    expect(() =>
      encodeStoredZip([...goldenEntries(), { path, bytes: new Uint8Array([1]) }]),
    ).toThrow(TeldraArchiveError);
  });

  it("rejects a manifest whose derived artifact is missing from the archive", async () => {
    await expectTypedRejection(
      encodeStoredZip(goldenEntries().filter((e) => e.path !== "scene.manifest.json")),
    );
  });
});

describe("regression: invalid UTF-8 in ZIP entry names", () => {
  it("surfaces a typed TeldraArchiveError rather than a raw TypeError", async () => {
    const bytes = encodeStoredZip(goldenEntries());
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // Find the first central directory header and corrupt its first name byte to 0xff.
    let central = -1;
    for (let i = 0; i + 4 < bytes.length; i += 1) {
      if (view.getUint32(i, true) === 0x02014b50) { central = i; break; }
    }
    expect(central).toBeGreaterThan(0);
    const mutated = bytes.slice();
    mutated[central + 46] = 0xff;
    await expect(openTeldraArchive(mutated)).rejects.toBeInstanceOf(TeldraArchiveError);
  });
});
