import { describe, expect, it } from "vitest";
import {
  ProjectRecoveryError,
  ProjectSaveError,
  openProjectPersistence,
  restoreProjectFrom,
} from "../src/index.js";
import {
  FaultInjectingStorage,
  quotaError,
  valid,
  validateCanonical,
} from "./support/fault-storage.js";

const open = (storage: FaultInjectingStorage, owner = "window:a") =>
  openProjectPersistence(storage, validateCanonical, "home", owner);

describe("stale recovery slot (risk 1)", () => {
  async function staleAfterCommit(): Promise<FaultInjectingStorage> {
    const storage = new FaultInjectingStorage();
    storage.primary.set("home", valid("A", 1));
    const first = await open(storage);
    const draft = valid("B", 2);
    first.session.markCurrent(2, draft.fingerprint);
    await first.session.autosave(draft);
    const saved = valid("C", 3);
    first.session.markCurrent(3, saved.fingerprint);
    storage.fail("clearRecovery");
    await first.session.save(saved);
    await first.session.close();
    expect(storage.recovery.get("home")).toEqual(draft);
    return storage;
  }

  it("does not offer a recovery older than the committed primary", async () => {
    const storage = await staleAfterCommit();
    const reopened = await open(storage, "window:b");

    expect(reopened.primary).toEqual(valid("C", 3));
    expect(reopened.recoveryAvailable).toBe(false);
    expect(reopened.recoveryOlderThanPrimary).toBe(true);
    await reopened.session.close();
  });

  it("still offers a newer or same-revision-different-content recovery", async () => {
    const storage = new FaultInjectingStorage();
    storage.primary.set("home", valid("A", 2));
    storage.recovery.set("home", valid("Newer", 3));
    let opened = await open(storage);
    expect(opened.recoveryAvailable).toBe(true);
    expect(opened.recoveryOlderThanPrimary).toBe(false);
    await opened.session.close();

    storage.recovery.set("home", valid("Sibling", 2));
    opened = await open(storage);
    expect(opened.recoveryAvailable).toBe(true);
    await opened.session.close();
  });

  it("refuses to restore an older recovery over a newer primary unless explicitly allowed", async () => {
    const storage = await staleAfterCommit();

    await expect(
      restoreProjectFrom(storage, validateCanonical, "home", "operator", "recovery"),
    ).rejects.toBeInstanceOf(ProjectRecoveryError);
    expect(storage.primary.get("home")).toEqual(valid("C", 3));
    expect(storage.locks.has("home")).toBe(false);

    await restoreProjectFrom(storage, validateCanonical, "home", "operator", "recovery", {
      allowOlder: true,
    });
    expect(storage.primary.get("home")?.canonical.value).toBe("B");
  });

  it("still restores a backup over a corrupt primary even though backups are older", async () => {
    const storage = new FaultInjectingStorage();
    storage.primary.set("home", { ...valid("X", 5), canonical: { version: "0.1.0", value: "" } });
    storage.backup.set("home", valid("Backup", 4));

    await restoreProjectFrom(storage, validateCanonical, "home", "operator", "backup");
    expect(storage.primary.get("home")?.canonical.value).toBe("Backup");
  });
});

describe("lost commit acknowledgement (risk 2)", () => {
  it("treats a commit that took effect but threw as saved, keeping the prior backup", async () => {
    const storage = new FaultInjectingStorage();
    storage.primary.set("home", valid("A", 1));
    const { session } = await open(storage);
    const next = valid("B", 2);
    session.markCurrent(2, next.fingerprint);
    storage.fail("commitStaged", quotaError(), { when: "after" });

    await session.save(next);

    expect(session.status).toBe("clean");
    expect(session.dirty).toBe(false);
    expect(storage.primary.get("home")).toEqual(next);
    expect(storage.backup.get("home")).toEqual(valid("A", 1));
    await session.close();
  });

  it("a retry after an unconfirmable failure does not re-commit or overwrite the backup", async () => {
    const storage = new FaultInjectingStorage();
    storage.primary.set("home", valid("A", 1));
    const { session } = await open(storage);
    const next = valid("B", 2);
    session.markCurrent(2, next.fingerprint);
    // Commit applied, ack lost, and the reconciling read also fails.
    storage.fail("commitStaged", quotaError(), { when: "after" });
    storage.fail("readPrimary");
    await expect(session.save(next)).rejects.toBeInstanceOf(ProjectSaveError);
    expect(session.status).toBe("save-failed");

    const commitsBefore = storage.calls.filter((c) => c === "commitStaged").length;
    await session.save(next);

    expect(storage.calls.filter((c) => c === "commitStaged").length).toBe(commitsBefore);
    expect(storage.backup.get("home")).toEqual(valid("A", 1));
    expect(session.status).toBe("clean");
    await session.close();
  });

  it("a genuine failed commit is still reported and still retried for real", async () => {
    const storage = new FaultInjectingStorage();
    storage.primary.set("home", valid("A", 1));
    const { session } = await open(storage);
    const next = valid("B", 2);
    session.markCurrent(2, next.fingerprint);
    storage.fail("commitStaged", quotaError());

    await expect(session.save(next)).rejects.toBeInstanceOf(ProjectSaveError);
    expect(storage.primary.get("home")).toEqual(valid("A", 1));
    await session.save(next);
    expect(storage.primary.get("home")).toEqual(next);
    expect(storage.backup.get("home")).toEqual(valid("A", 1));
    await session.close();
  });
});
