import { describe, expect, it } from "vitest";
import {
  ProjectCorruptionError,
  ProjectRecoveryError,
  ProjectSaveError,
  openProjectPersistence,
  restoreProjectFrom,
} from "../src/index.js";
import {
  FaultInjectingStorage,
  STORAGE_OPERATIONS,
  quotaError,
  valid,
  validateCanonical,
} from "./support/fault-storage.js";

const open = (storage: FaultInjectingStorage, owner = "window:a") =>
  openProjectPersistence(storage, validateCanonical, "home", owner);

describe("persistence fault injection: save", () => {
  // Every adapter step a save touches, failing before its effect and after it.
  const saveSteps = ["stagePrimary", "commitStaged"] as const;

  for (const step of saveSteps) {
    for (const when of ["before", "after"] as const) {
      it(`${step} failing ${when} its effect never exposes a partial primary and the retry succeeds`, async () => {
        const storage = new FaultInjectingStorage();
        const original = valid("A", 1);
        storage.primary.set("home", original);
        const { session } = await open(storage);
        const next = valid("B", 2);
        session.markCurrent(next.revision, next.fingerprint);

        storage.fail(step, quotaError(), { when });
        if (step === "commitStaged" && when === "after") {
          // Lost acknowledgement: the session reconciles against the primary and
          // reports success (covered in persistence-recovery-safety.test.ts).
          await session.save(next);
          expect(storage.primary.get("home")).toEqual(next);
          expect(session.status).toBe("clean");
          await session.close();
          return;
        }
        await expect(session.save(next)).rejects.toBeInstanceOf(ProjectSaveError);

        // The primary is exactly the old or exactly the new project; never a mix.
        const primary = storage.primary.get("home");
        expect([original, next]).toContainEqual(primary);
        // A stage whose id never reached the caller cannot be discarded; it is
        // non-canonical and must never be visible as primary or backup.
        if (!(step === "stagePrimary" && when === "after")) {
          expect(storage.staged.size).toBe(0);
        }
        // The candidate was not (visibly) committed: stay dirty, retry converges.
        expect(session.dirty).toBe(true);
        expect(session.status).toBe("save-failed");

        // The unsaved candidate stays dirty and a retry converges.
        await session.save(next);
        expect(storage.primary.get("home")).toEqual(next);
        expect(session.status).toBe("clean");
        await session.close();
      });
    }
  }

  it("preserves the underlying quota error as the cause of the typed save error", async () => {
    const storage = new FaultInjectingStorage();
    storage.primary.set("home", valid("A", 1));
    const { session } = await open(storage);
    const next = valid("B", 2);
    session.markCurrent(next.revision, next.fingerprint);
    const quota = quotaError();
    storage.fail("stagePrimary", quota);

    const error = await session.save(next).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ProjectSaveError);
    expect((error as ProjectSaveError).cause).toBe(quota);
    expect((error as ProjectSaveError).cause).toMatchObject({ name: "QuotaExceededError" });
    await session.close();
  });

  it("keeps the autosave recovery draft when a save fails, so edits survive", async () => {
    const storage = new FaultInjectingStorage();
    storage.primary.set("home", valid("A", 1));
    const { session } = await open(storage);
    const draft = valid("Draft", 2);
    session.markCurrent(draft.revision, draft.fingerprint);
    await session.autosave(draft);
    storage.fail("commitStaged", quotaError());

    await expect(session.save(draft)).rejects.toBeInstanceOf(ProjectSaveError);
    await session.close();

    expect(storage.recovery.get("home")).toEqual(draft);
    const reopened = await open(storage, "window:b");
    expect(reopened.primary).toEqual(valid("A", 1));
    expect(reopened.recovery).toEqual(draft);
    expect(reopened.recoveryAvailable).toBe(true);
    await reopened.session.close();
  });

  it("does not fail a committed save when the stale recovery slot cannot be cleared", async () => {
    const storage = new FaultInjectingStorage();
    storage.primary.set("home", valid("A", 1));
    const { session } = await open(storage);
    const next = valid("B", 2);
    session.markCurrent(next.revision, next.fingerprint);
    await session.autosave(next);
    storage.fail("clearRecovery");

    await session.save(next);

    expect(storage.primary.get("home")).toEqual(next);
    expect(session.status).toBe("clean");
    await session.close();

    // Same fingerprint as the primary: not offered as unsaved work.
    const reopened = await open(storage, "window:b");
    expect(reopened.recoveryAvailable).toBe(false);
    await reopened.session.close();
  });

  it("reports a failed discard without hiding the original save failure", async () => {
    const storage = new FaultInjectingStorage();
    storage.primary.set("home", valid("A", 1));
    const { session } = await open(storage);
    const next = valid("B", 2);
    session.markCurrent(next.revision, next.fingerprint);
    const quota = quotaError();
    storage.fail("commitStaged", quota).fail("discardStaged");

    const error = await session.save(next).catch((e: unknown) => e);

    expect((error as ProjectSaveError).cause).toBe(quota);
    expect(storage.primary.get("home")).toEqual(valid("A", 1));
    await session.close();
  });

  it("rejects an invalid candidate before touching storage", async () => {
    const storage = new FaultInjectingStorage();
    storage.primary.set("home", valid("A", 1));
    const { session } = await open(storage);
    const bad = { ...valid("B", 2), canonical: { version: "0.1.0", value: "" } };
    session.markCurrent(bad.revision, bad.fingerprint);
    const callsBefore = storage.calls.length;

    await expect(session.save(bad)).rejects.toThrow("invalid canonical project");

    expect(storage.calls.length).toBe(callsBefore);
    expect(storage.primary.get("home")).toEqual(valid("A", 1));
    await session.close();
  });

  it("surfaces an autosave quota failure while the primary and prior recovery stay intact", async () => {
    const storage = new FaultInjectingStorage();
    storage.primary.set("home", valid("A", 1));
    const { session } = await open(storage);
    const first = valid("B", 2);
    session.markCurrent(first.revision, first.fingerprint);
    await session.autosave(first);
    const second = valid("C", 3);
    session.markCurrent(second.revision, second.fingerprint);
    storage.fail("writeRecovery", quotaError());

    await expect(session.autosave(second)).rejects.toMatchObject({ name: "QuotaExceededError" });

    expect(storage.primary.get("home")).toEqual(valid("A", 1));
    expect(storage.recovery.get("home")).toEqual(first);
    expect(session.dirty).toBe(true);
    await session.close();
  });
});

describe("persistence fault injection: open and recovery", () => {
  it("releases the write lock when any read fails during open", async () => {
    for (const operation of ["readPrimary", "readRecovery"] as const) {
      const storage = new FaultInjectingStorage();
      storage.primary.set("home", valid("A", 1));
      storage.fail(operation);

      await expect(open(storage)).rejects.toThrow(`injected ${operation} failure`);
      expect(storage.locks.has("home")).toBe(false);
    }
  });

  it("releases the write lock when reading backup fails while diagnosing corruption", async () => {
    const storage = new FaultInjectingStorage();
    storage.primary.set("home", { ...valid("A", 1), canonical: { version: "0.1.0", value: "" } });
    storage.fail("readBackup");

    await expect(open(storage)).rejects.toThrow("injected readBackup failure");
    expect(storage.locks.has("home")).toBe(false);
  });

  it("every adapter operation is covered by a fault in this suite", () => {
    expect(STORAGE_OPERATIONS).toHaveLength(10);
  });

  it.each([
    ["negative revision", { revision: -1, fingerprint: "sha256:x" }],
    ["fractional revision", { revision: 1.5, fingerprint: "sha256:x" }],
    ["NaN revision", { revision: Number.NaN, fingerprint: "sha256:x" }],
    ["blank fingerprint", { revision: 1, fingerprint: "  " }],
  ])("treats a primary with %s as corrupt and offers the valid backup", async (_name, metadata) => {
    const storage = new FaultInjectingStorage();
    storage.primary.set("home", { ...valid("A", 1), ...metadata });
    storage.backup.set("home", valid("Backup", 1));

    await expect(open(storage)).rejects.toMatchObject({
      name: "ProjectCorruptionError",
      recoverableSources: ["backup"],
    });
    expect(storage.locks.has("home")).toBe(false);
  });

  it("reports no recovery source when primary, backup and recovery are all corrupt", async () => {
    const storage = new FaultInjectingStorage();
    const corrupt = { ...valid("X", 1), canonical: { version: "9.9.9", value: "x" } };
    storage.primary.set("home", corrupt);
    storage.backup.set("home", corrupt);
    storage.recovery.set("home", corrupt);

    const error = await open(storage).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ProjectCorruptionError);
    expect((error as ProjectCorruptionError).recoverableSources).toEqual([]);
    expect((error as Error).message).toContain("No valid backup or recovery source");
    // Nothing is rewritten or discarded when there is nothing to recover from.
    expect(storage.primary.get("home")).toEqual(corrupt);
    expect(storage.backup.get("home")).toEqual(corrupt);
  });

  it("lists both backup and recovery when both are valid", async () => {
    const storage = new FaultInjectingStorage();
    storage.primary.set("home", { ...valid("A", 1), canonical: { version: "0.0.1", value: "a" } });
    storage.backup.set("home", valid("Backup", 1));
    storage.recovery.set("home", valid("Draft", 2));

    await expect(open(storage)).rejects.toMatchObject({
      recoverableSources: ["backup", "recovery"],
    });
  });

  it("failed restore leaves the corrupt primary and the backup untouched", async () => {
    const storage = new FaultInjectingStorage();
    const corrupt = { ...valid("A", 3), canonical: { version: "0.1.0", value: "" } };
    storage.primary.set("home", corrupt);
    storage.backup.set("home", valid("Backup", 2));
    storage.fail("commitStaged", quotaError());

    await expect(
      restoreProjectFrom(storage, validateCanonical, "home", "operator", "backup"),
    ).rejects.toBeInstanceOf(ProjectSaveError);

    expect(storage.primary.get("home")).toEqual(corrupt);
    expect(storage.backup.get("home")).toEqual(valid("Backup", 2));
    expect(storage.staged.size).toBe(0);
    expect(storage.locks.has("home")).toBe(false);

    // Operator can simply try again once space is available.
    await restoreProjectFrom(storage, validateCanonical, "home", "operator", "backup");
    expect(storage.primary.get("home")?.canonical.value).toBe("Backup");
  });

  it("refuses to restore from an invalid or missing candidate and keeps the primary", async () => {
    const storage = new FaultInjectingStorage();
    storage.primary.set("home", valid("A", 1));
    storage.backup.set("home", { ...valid("B", 2), canonical: { version: "0.1.0", value: "" } });

    await expect(
      restoreProjectFrom(storage, validateCanonical, "home", "operator", "backup"),
    ).rejects.toBeInstanceOf(ProjectRecoveryError);
    await expect(
      restoreProjectFrom(storage, validateCanonical, "home", "operator", "recovery"),
    ).rejects.toMatchObject({ name: "ProjectRecoveryError", source: "recovery" });

    expect(storage.primary.get("home")).toEqual(valid("A", 1));
    expect(storage.locks.has("home")).toBe(false);
  });

  it("restore does not take over a project another window is writing", async () => {
    const storage = new FaultInjectingStorage();
    storage.primary.set("home", valid("A", 1));
    storage.backup.set("home", valid("Old", 0));
    const writer = await open(storage, "window:a");

    await expect(
      restoreProjectFrom(storage, validateCanonical, "home", "operator", "backup"),
    ).rejects.toMatchObject({ name: "ProjectLockError" });

    expect(storage.primary.get("home")).toEqual(valid("A", 1));
    expect(storage.locks.get("home")).toBe("window:a");
    await writer.session.close();
  });

  it("a crash after commit but before recovery cleanup reopens on the committed primary", async () => {
    const storage = new FaultInjectingStorage();
    storage.primary.set("home", valid("A", 1));
    const first = await open(storage);
    const next = valid("B", 2);
    first.session.markCurrent(next.revision, next.fingerprint);
    await first.session.autosave(next);
    // Simulate process death: commit happened, window never closed (lock leaked, then expired).
    storage.fail("clearRecovery", new Error("process died"));
    await first.session.save(next);
    storage.locks.clear();

    const reopened = await open(storage, "window:b");

    expect(reopened.primary).toEqual(next);
    expect(reopened.recoveryAvailable).toBe(false);
    await reopened.session.close();
  });
});
