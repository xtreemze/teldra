import { describe, expect, it } from "vite-plus/test";
import goldenTwin from "../../../fixtures/projects/golden-home/twin.json";
import type { TwinProject } from "@teldra/domain";
import {
  encodeStoredZip,
  openTeldraArchive,
  sha256Bytes,
  type StoredProject,
} from "@teldra/project-format";
import {
  BrowserTeldraFileStorage,
  openBrowserTeldraProject,
  type BrowserRecoveryStore,
  type BrowserTeldraFileHandle,
  type BrowserWritableFile,
} from "./BrowserTeldraProject";

const quota = (): Error => Object.assign(new Error("quota exceeded"), { name: "QuotaExceededError" });

class FaultyRecoveryStore implements BrowserRecoveryStore {
  readonly values = new Map<string, StoredProject<TwinProject>>();
  failSet: Error | null = null;
  failSlot: "backup" | "recovery" | null = null;

  async get(slot: "backup" | "recovery", key: string) {
    const v = this.values.get(`${slot}:${key}`);
    return v === undefined ? null : structuredClone(v);
  }
  async set(slot: "backup" | "recovery", key: string, project: StoredProject<TwinProject>) {
    if (this.failSet !== null && (this.failSlot === null || this.failSlot === slot)) throw this.failSet;
    this.values.set(`${slot}:${key}`, structuredClone(project));
  }
  async delete(slot: "backup" | "recovery", key: string) {
    this.values.delete(`${slot}:${key}`);
  }
}

type WriteFault = "none" | "write-quota" | "close-fail" | "torn-in-place";

/** Models a host file: normally swap-on-close (atomic); `torn-in-place` writes a truncated prefix directly. */
class FaultyFileHandle implements BrowserTeldraFileHandle {
  readonly name = "fault-home.teldra";
  bytes: Uint8Array;
  fault: WriteFault = "none";
  aborted = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes.slice();
  }
  async getFile(): Promise<Blob> {
    return new Blob([this.bytes.slice()]);
  }
  async createWritable(): Promise<BrowserWritableFile> {
    let staged: Uint8Array | null = null;
    return {
      write: async (data) => {
        if (this.fault === "write-quota") throw quota();
        if (this.fault === "torn-in-place") {
          this.bytes = data.slice(0, Math.floor(data.length / 2));
          throw new Error("power lost mid-write");
        }
        staged = data.slice();
      },
      close: async () => {
        if (this.fault === "close-fail") throw new Error("close failed");
        if (staged === null) throw new Error("Nothing written.");
        this.bytes = staged;
      },
      abort: async () => {
        this.aborted += 1;
        staged = null;
      },
    };
  }
}

async function goldenHandle(): Promise<FaultyFileHandle> {
  const enc = new TextEncoder();
  const twin = enc.encode(`${JSON.stringify(goldenTwin, null, 2)}\n`);
  const building = enc.encode("ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n");
  const manifest = {
    formatVersion: "0.1.0",
    building: { path: "building.ifc", sha256: await sha256Bytes(building) },
    twin: { path: "twin.json", sha256: await sha256Bytes(twin) },
    derived: [],
  };
  return new FaultyFileHandle(
    encodeStoredZip([
      { path: "project.json", bytes: enc.encode(`${JSON.stringify(manifest, null, 2)}\n`) },
      { path: "building.ifc", bytes: building },
      { path: "twin.json", bytes: twin },
    ]),
  );
}

const DEVICE = "device:living-room-floor-lamp";
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

describe("browser project persistence fault injection", () => {
  for (const fault of ["write-quota", "close-fail"] as const) {
    it(`${fault} leaves the project file byte-identical, keeps the edit dirty, and a retry saves it`, async () => {
      const handle = await goldenHandle();
      const original = handle.bytes.slice();
      const project = await openBrowserTeldraProject(handle, "w:1", new FaultyRecoveryStore());
      project.controller.renameDevice(DEVICE, "Edited");

      handle.fault = fault;
      await expect(project.controller.save()).rejects.toMatchObject({ name: "ProjectSaveError" });

      expect(same(handle.bytes, original)).toBe(true);
      expect(handle.aborted).toBe(1);
      expect(project.controller.dirty).toBe(true);
      expect(project.controller.twin.devices[0]?.name).toBe("Edited");

      handle.fault = "none";
      await project.controller.save();
      expect(project.controller.dirty).toBe(false);
      expect((await openTeldraArchive(handle.bytes)).twin.devices[0]?.name).toBe("Edited");
      await project.close();
    });
  }

  it("a quota error writing the backup slot aborts the save before the file is touched", async () => {
    const handle = await goldenHandle();
    const original = handle.bytes.slice();
    const store = new FaultyRecoveryStore();
    const project = await openBrowserTeldraProject(handle, "w:1", store);
    project.controller.renameDevice(DEVICE, "Edited");

    store.failSet = quota();
    store.failSlot = "backup";
    await expect(project.controller.save()).rejects.toMatchObject({ name: "ProjectSaveError" });

    expect(same(handle.bytes, original)).toBe(true);
    expect(project.controller.dirty).toBe(true);
    await project.close();
  });

  it("failing recovery storage (quota) does not corrupt the file and the session stays usable", async () => {
    const handle = await goldenHandle();
    const original = handle.bytes.slice();
    const store = new FaultyRecoveryStore();
    const storage = await BrowserTeldraFileStorage.open(handle, store);
    await storage.acquireWriteLock(storage.projectKey, "w");
    const primary = await storage.readPrimary(storage.projectKey);

    store.failSet = quota();
    await expect(
      storage.writeRecovery(storage.projectKey, "w", primary),
    ).rejects.toMatchObject({ name: "QuotaExceededError" });

    expect(same(handle.bytes, original)).toBe(true);
    expect(await storage.readRecovery(storage.projectKey)).toBeNull();
    await storage.releaseWriteLock(storage.projectKey, "w");
  });

  it("a torn in-place write is detected as corrupt on reopen and the pre-save backup is still held", async () => {
    const handle = await goldenHandle();
    const store = new FaultyRecoveryStore();
    const storage = await BrowserTeldraFileStorage.open(handle, store);
    await storage.acquireWriteLock(storage.projectKey, "w");
    const primary = await storage.readPrimary(storage.projectKey);
    const next = structuredClone(primary.canonical);
    next.devices[0]!.name = "Torn";
    const stage = await storage.stagePrimary(storage.projectKey, "w", {
      revision: 1,
      fingerprint: "sha256:torn",
      canonical: next,
    });

    handle.fault = "torn-in-place";
    await expect(storage.commitStaged(storage.projectKey, "w", stage)).rejects.toThrow("power lost");
    await storage.releaseWriteLock(storage.projectKey, "w");

    // The damage is reported as a typed archive failure, never opened as a smaller project...
    await expect(BrowserTeldraFileStorage.open(handle, store)).rejects.toMatchObject({
      name: "TeldraArchiveError",
    });
    // ...and the last good canonical twin was copied to the backup slot before the write began.
    const backup = [...store.values.entries()].find(([k]) => k.startsWith("backup:"))?.[1];
    expect(backup?.canonical.devices[0]?.name).toBe(goldenTwin.devices[0]?.name);
    expect(backup?.canonical.devices[0]?.id).toBe(DEVICE);
  });

  it.each([0, 10, 21, 200])("opening a file truncated to %i bytes fails with a typed error", async (length) => {
    const handle = await goldenHandle();
    handle.bytes = handle.bytes.slice(0, length);
    await expect(
      openBrowserTeldraProject(handle, "w:1", new FaultyRecoveryStore()),
    ).rejects.toMatchObject({ name: "TeldraArchiveError" });
  });

  it("a failed save never rewrites canonical identity or building bytes in a later successful save", async () => {
    const handle = await goldenHandle();
    const before = await openTeldraArchive(handle.bytes);
    const project = await openBrowserTeldraProject(handle, "w:1", new FaultyRecoveryStore());
    project.controller.renameDevice(DEVICE, "First");
    handle.fault = "write-quota";
    await expect(project.controller.save()).rejects.toBeDefined();
    handle.fault = "none";
    project.controller.renameDevice(DEVICE, "Second");
    await project.controller.save();
    await project.close();

    const after = await openTeldraArchive(handle.bytes);
    expect(after.twin.devices[0]?.id).toBe(DEVICE);
    expect(after.twin.devices[0]?.name).toBe("Second");
    expect(after.twin.bindings).toEqual(before.twin.bindings);
    expect(after.twin.building).toEqual(before.twin.building);
    const ifc = (a: typeof after) => a.entries.find((e) => e.path === "building.ifc")!.bytes;
    expect(same(ifc(after), ifc(before))).toBe(true);
  });
});
