import { beforeAll, describe, expect, it } from "vite-plus/test";
import { IfcAPI } from "web-ifc";
import { BuildingEditJournal, type BuildingEdit } from "@teldra/application";
import type { TwinProject } from "@teldra/domain";
import { createIfcWallAdapter, readFurniturePose, writeFurniturePose } from "@teldra/ifc-edit";
import {
  applyTeldraBuilding,
  encodeStoredZip,
  openTeldraArchive,
  readScenePlacementOverrides,
  replaceTeldraTwin,
  SCENE_SOURCE_IFC_PATH,
  sha256Bytes,
} from "@teldra/project-format";
import sourceIfc from "../../../fixtures/projects/golden-home/building.ifc?raw";
import fixtureTwin from "../../../fixtures/projects/golden-home/twin.json";

const enc = new TextEncoder();
const source = enc.encode(sourceIfc);
const chair = {
  id: "furniture:chair",
  kind: "furniture" as const,
  ifcGlobalId: "16W6mYG0DO8hR8U$bz6FSv",
};
const wallId = "0TeldraNewWallAAAAAAA1";
const wall: BuildingEdit = {
  kind: "wall.create",
  canonicalId: "wall:test",
  operation: {
    kind: "create",
    globalId: wallId,
    storeyGlobalId: "3alYBHMR1G5AaThtWNzo_l",
    geometry: { start: [0, 8], end: [5, 8], thickness: 0.2, height: 2.5, elevation: 0 },
    name: "Synthetic partition",
  },
};
const move: BuildingEdit = {
  kind: "furniture.place",
  canonicalId: chair.id,
  pose: { position: [2, 3, 1], yawRadians: 0.5 },
};
const rename: BuildingEdit = {
  kind: "device.rename",
  deviceId: "device:living-room-floor-lamp",
  name: "Reading lamp",
};
const api = new IfcAPI();
beforeAll(async () => {
  await api.Init();
});
const adapters = {
  wall: createIfcWallAdapter(api),
  furniture: { read: readFurniturePose.bind(null, api), write: writeFurniturePose.bind(null, api) },
};
function initialTwin(): TwinProject {
  const twin = structuredClone(fixtureTwin) as TwinProject;
  twin.building.refs.push(chair);
  return twin;
}
const open = () => new BuildingEditJournal({ bytes: source, twin: initialTwin() }, adapters);
function apply(journal: BuildingEditJournal, edit: BuildingEdit) {
  journal.commit(journal.stage(journal.revision, edit));
}

describe("canonical mixed building edits", () => {
  it("undoes wall, furniture and device commands in true chronological order and restores exact bytes", () => {
    const j = open();
    const before = j.snapshot();
    const preview = j.stage(0, wall);
    expect(j.snapshot()).toEqual(before);
    j.commit(preview);
    const afterWall = j.snapshot();
    expect(adapters.wall.read(afterWall.bytes, wallId).end).toEqual([5, 8]);
    expect(afterWall.twin.building.refs.at(-1)).toMatchObject({
      id: "wall:test",
      ifcGlobalId: wallId,
    });
    apply(j, move);
    const afterMove = j.snapshot();
    expect(adapters.furniture.read(afterMove.bytes, chair.ifcGlobalId).position).toEqual([2, 3, 1]);
    expect(adapters.wall.read(afterMove.bytes, wallId).end).toEqual([5, 8]);
    apply(j, rename);
    const final = j.snapshot();
    expect(final.twin.devices[0]?.name).toBe("Reading lamp");
    expect(j.undo()).toBe(true);
    expect(j.snapshot()).toEqual(afterMove);
    expect(j.undo()).toBe(true);
    expect(j.snapshot()).toEqual(afterWall);
    expect(j.undo()).toBe(true);
    expect(j.snapshot()).toEqual(before);
    expect(j.undo()).toBe(false);
    expect(j.redo()).toBe(true);
    expect(j.snapshot()).toEqual(afterWall);
    expect(j.redo()).toBe(true);
    expect(j.snapshot()).toEqual(afterMove);
    expect(j.redo()).toBe(true);
    expect(j.snapshot()).toEqual(final);
    expect(j.revision).toBe(9);
  });

  it("edits a wall by canonical identity after a chair move without disturbing the chair or creating a second reference", () => {
    const j = open();
    apply(j, wall);
    apply(j, move);
    const before = j.snapshot();
    apply(j, {
      kind: "wall.update",
      canonicalId: wall.canonicalId,
      geometry: { ...wall.operation.geometry, end: [6, 8] },
    });
    const result = j.snapshot();
    expect(adapters.wall.read(result.bytes, wallId).end).toEqual([6, 8]);
    expect(adapters.furniture.read(result.bytes, chair.ifcGlobalId).position).toEqual([2, 3, 1]);
    expect(result.twin).toEqual(before.twin);
    expect(j.lastAffectedGlobalIds).toEqual([wallId]);
    expect(j.undo()).toBe(true);
    expect(j.snapshot()).toEqual(before);
    expect(j.redo()).toBe(true);
    expect(j.snapshot()).toEqual(result);
    expect(() =>
      j.stage(j.revision, {
        kind: "wall.update",
        canonicalId: chair.id,
        geometry: wall.operation.geometry,
      }),
    ).toThrow();
  });

  it("rejects stale/foreign candidates and preserves redo through failed and abandoned edits", () => {
    const j = open(),
      other = open(),
      stale = j.stage(0, rename);
    apply(j, wall);
    j.undo();
    expect(() => j.commit(stale)).toThrow();
    expect(() => j.stage(0, move)).toThrow();
    const pending = j.stage(j.revision, move);
    expect(() => other.commit(pending)).toThrow();
    const snapshot = j.snapshot();
    expect(() => j.stage(j.revision, { ...wall, canonicalId: chair.id })).toThrow();
    expect(j.snapshot()).toEqual(snapshot);
    expect(j.redo()).toBe(true);
    j.undo();
    apply(j, move);
    expect(j.redo()).toBe(false);
    const leaked = j.snapshot();
    leaked.bytes.fill(0);
    leaked.twin.building.refs.length = 0;
    expect(j.snapshot().bytes[0]).toBe(source[0]);
    expect(j.snapshot().twin.building.refs).toContainEqual(chair);
  });

  it("releases cancelled candidates and refuses a writer that discards or corrupts a reviewed change", () => {
    const j = open();
    const pending = j.stage(0, wall);
    const copy = j.previewSnapshot(pending);
    copy.bytes.fill(0);
    copy.twin.building.refs.length = 0;
    expect(adapters.wall.read(j.previewSnapshot(pending).bytes, wallId).end).toEqual([5, 8]);
    j.cancel(pending);
    expect(() => j.commit(pending)).toThrow();
    expect(j.revision).toBe(0);
    const bad = new BuildingEditJournal(
      { bytes: source, twin: initialTwin() },
      {
        ...adapters,
        furniture: { ...adapters.furniture, write: (bytes) => bytes },
      },
    );
    expect(() => bad.stage(0, move)).toThrow(/reviewed world pose/);
    expect(bad.snapshot().bytes).toEqual(source);
    expect(bad.undo()).toBe(false);
  });

  it("bounds history without changing canonical bytes or overlapping undo/redo entries", () => {
    const j = open();
    for (let i = 0; i < 35; i++) apply(j, { ...rename, name: "Lamp " + i });
    let count = 0;
    while (j.undo()) count++;
    expect(count).toBe(32);
    expect(j.snapshot().twin.devices[0]?.name).toBe("Lamp 2");
    while (j.redo()) count--;
    expect(count).toBe(0);
    expect(j.snapshot().twin.devices[0]?.name).toBe("Lamp 34");
    expect(j.snapshot().bytes).toEqual(source);
  });

  it("reopens hashed archive IFC/twin together, retains the original IFC and detects wrong scene provenance", async () => {
    const j = open();
    apply(j, wall);
    apply(j, move);
    const { bytes, twin } = j.snapshot();
    const originalTwin = enc.encode(JSON.stringify(initialTwin()));
    const asset = new Uint8Array([0x47, 0x4c, 0x42]); // opaque synthetic scene token, not a render test
    const manifest = {
      formatVersion: "0.1.0",
      building: { path: "building.ifc", sha256: await sha256Bytes(source) },
      twin: { path: "twin.json", sha256: await sha256Bytes(originalTwin) },
      derived: [{ path: "cache/test.glb", sha256: await sha256Bytes(asset) }],
    };
    const scene = {
      source: { buildingPath: manifest.building.path, buildingSha256: manifest.building.sha256 },
      scene: { assetPath: "cache/test.glb", assetSha256: await sha256Bytes(asset) },
      nodes: [],
    };
    const archive = await openTeldraArchive(
      encodeStoredZip([
        { path: "project.json", bytes: enc.encode(JSON.stringify(manifest)) },
        { path: "building.ifc", bytes: source },
        { path: "twin.json", bytes: originalTwin },
        { path: "cache/test.glb", bytes: asset },
      ]),
    );
    const saved = await replaceTeldraTwin(
      await applyTeldraBuilding(archive, bytes, scene, []),
      twin,
    );
    const reopened = await openTeldraArchive(saved.bytes);
    const restored = reopened.entries.find(
      (e) => e.path === reopened.manifest.building.path,
    )!.bytes;
    expect(restored).toEqual(bytes);
    expect(reopened.twin).toEqual(twin);
    expect(reopened.entries.find((e) => e.path === SCENE_SOURCE_IFC_PATH)?.bytes).toEqual(source);
    expect(adapters.wall.read(restored, wallId).end).toEqual([5, 8]);
    expect(adapters.furniture.read(restored, chair.ifcGlobalId).position).toEqual([2, 3, 1]);
    await expect(readScenePlacementOverrides(reopened, scene)).resolves.toMatchObject({
      sourceBuildingSha256: manifest.building.sha256,
      buildingSha256: await sha256Bytes(restored),
    });
    await expect(
      readScenePlacementOverrides(reopened, {
        ...scene,
        scene: { ...scene.scene, assetSha256: "0".repeat(64) },
      }),
    ).rejects.toThrow();
  });
});
