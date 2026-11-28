import type { ProjectStorageAdapter, StoredProject } from "../../src/index.js";

export interface FixtureCanonical {
  version: string;
  value: string;
}
export type FixtureProject = StoredProject<FixtureCanonical>;

export type StorageOperation =
  | "acquireWriteLock"
  | "releaseWriteLock"
  | "readPrimary"
  | "readBackup"
  | "readRecovery"
  | "stagePrimary"
  | "commitStaged"
  | "discardStaged"
  | "writeRecovery"
  | "clearRecovery";

export const STORAGE_OPERATIONS: readonly StorageOperation[] = [
  "acquireWriteLock",
  "releaseWriteLock",
  "readPrimary",
  "readBackup",
  "readRecovery",
  "stagePrimary",
  "commitStaged",
  "discardStaged",
  "writeRecovery",
  "clearRecovery",
];

export function quotaError(): Error {
  const error = new Error("The quota has been exceeded.");
  error.name = "QuotaExceededError";
  return error;
}

/**
 * In-memory adapter with an explicit failure schedule. A fault is consumed once
 * (or kept with `sticky`) and can fire before an operation (`before`) or after
 * its effects were applied (`after`, modelling a crash or lost acknowledgement).
 */
export class FaultInjectingStorage implements ProjectStorageAdapter<FixtureCanonical> {
  readonly primary = new Map<string, FixtureProject>();
  readonly backup = new Map<string, FixtureProject>();
  readonly recovery = new Map<string, FixtureProject>();
  readonly locks = new Map<string, string>();
  readonly staged = new Map<string, FixtureProject>();
  readonly calls: StorageOperation[] = [];

  readonly #faults = new Map<
    StorageOperation,
    { error: Error; when: "before" | "after"; sticky: boolean }
  >();
  #nextStage = 1;

  fail(
    operation: StorageOperation,
    error: Error = new Error(`injected ${operation} failure`),
    options: { when?: "before" | "after"; sticky?: boolean } = {},
  ): this {
    this.#faults.set(operation, {
      error,
      when: options.when ?? "before",
      sticky: options.sticky ?? false,
    });
    return this;
  }

  clearFaults(): void {
    this.#faults.clear();
  }

  async #run<T>(operation: StorageOperation, body: () => T): Promise<T> {
    this.calls.push(operation);
    const fault = this.#faults.get(operation);
    const trigger = (): void => {
      if (fault !== undefined) {
        if (!fault.sticky) this.#faults.delete(operation);
        throw fault.error;
      }
    };
    if (fault?.when === "before") trigger();
    const result = body();
    if (fault?.when === "after") trigger();
    return result;
  }

  acquireWriteLock(projectKey: string, ownerId: string): Promise<boolean> {
    return this.#run("acquireWriteLock", () => {
      const owner = this.locks.get(projectKey);
      if (owner !== undefined && owner !== ownerId) return false;
      this.locks.set(projectKey, ownerId);
      return true;
    });
  }

  releaseWriteLock(projectKey: string, ownerId: string): Promise<void> {
    return this.#run("releaseWriteLock", () => {
      if (this.locks.get(projectKey) === ownerId) this.locks.delete(projectKey);
    });
  }

  readPrimary(projectKey: string): Promise<FixtureProject | null> {
    return this.#run("readPrimary", () => clone(this.primary.get(projectKey)));
  }

  readBackup(projectKey: string): Promise<FixtureProject | null> {
    return this.#run("readBackup", () => clone(this.backup.get(projectKey)));
  }

  readRecovery(projectKey: string): Promise<FixtureProject | null> {
    return this.#run("readRecovery", () => clone(this.recovery.get(projectKey)));
  }

  stagePrimary(projectKey: string, ownerId: string, project: FixtureProject): Promise<string> {
    return this.#run("stagePrimary", () => {
      this.#assertLock(projectKey, ownerId);
      const stageId = `${projectKey}:stage:${this.#nextStage++}`;
      this.staged.set(stageId, structuredClone(project));
      return stageId;
    });
  }

  commitStaged(projectKey: string, ownerId: string, stageId: string): Promise<void> {
    return this.#run("commitStaged", () => {
      this.#assertLock(projectKey, ownerId);
      const candidate = this.staged.get(stageId);
      if (candidate === undefined) throw new Error("missing stage");
      const existing = this.primary.get(projectKey);
      if (existing !== undefined) this.backup.set(projectKey, structuredClone(existing));
      this.primary.set(projectKey, structuredClone(candidate));
      this.staged.delete(stageId);
    });
  }

  discardStaged(projectKey: string, ownerId: string, stageId: string): Promise<void> {
    return this.#run("discardStaged", () => {
      this.#assertLock(projectKey, ownerId);
      this.staged.delete(stageId);
    });
  }

  writeRecovery(projectKey: string, ownerId: string, project: FixtureProject): Promise<void> {
    return this.#run("writeRecovery", () => {
      this.#assertLock(projectKey, ownerId);
      this.recovery.set(projectKey, structuredClone(project));
    });
  }

  clearRecovery(projectKey: string, ownerId: string): Promise<void> {
    return this.#run("clearRecovery", () => {
      this.#assertLock(projectKey, ownerId);
      this.recovery.delete(projectKey);
    });
  }

  #assertLock(projectKey: string, ownerId: string): void {
    if (this.locks.get(projectKey) !== ownerId) throw new Error("write lock not held");
  }
}

function clone(project: FixtureProject | undefined): FixtureProject | null {
  return project === undefined ? null : structuredClone(project);
}

export const valid = (value: string, revision = 1): FixtureProject => ({
  revision,
  fingerprint: `sha256:${value}`,
  canonical: { version: "0.1.0", value },
});

export const validateCanonical = (canonical: FixtureCanonical): void => {
  if (canonical.version !== "0.1.0" || canonical.value.length === 0) {
    throw new Error("invalid canonical project");
  }
};
