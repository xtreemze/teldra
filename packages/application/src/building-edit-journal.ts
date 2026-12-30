import { assertTwinIntegrity, type TwinProject } from "@teldra/domain";
import { CommandConflictError } from "./commands.js";
import { FURNITURE_REF_KINDS } from "./furniture-lifecycle.js";
import type { IfcFurnitureAdapter, FurnitureWorldPose } from "./ifc-furniture-editor.js";
import {
  validateIfcWallOperation,
  type IfcWallAdapter,
  type IfcWallOperation,
  type IfcWallGeometry,
} from "./ifc-wall-editor.js";
import { TwinEditor } from "./twin-editor.js";

type NewWall = Extract<IfcWallOperation, { kind: "create" }>;
export type BuildingEdit =
  | {
      readonly kind: "wall.update";
      readonly canonicalId: string;
      readonly geometry: IfcWallGeometry;
    }
  | { readonly kind: "wall.create"; readonly canonicalId: string; readonly operation: NewWall }
  | {
      readonly kind: "furniture.place";
      readonly canonicalId: string;
      readonly pose: FurnitureWorldPose;
    }
  | { readonly kind: "device.rename"; readonly deviceId: string; readonly name: string };
export interface BuildingEditState {
  readonly bytes: Uint8Array;
  readonly twin: TwinProject;
}
export interface BuildingEditPreview {
  readonly revision: number;
  readonly kind: BuildingEdit["kind"];
  readonly affectedGlobalIds: readonly string[];
}
interface Adapters {
  readonly wall: IfcWallAdapter;
  readonly furniture: Pick<IfcFurnitureAdapter, "read" | "write">;
}
interface Step {
  before: BuildingEditState;
  after: BuildingEditState;
  affected: readonly string[];
}

const historyDepth = 32;
const historyBytes = 64 * 1024 * 1024;
const near = (a: number, b: number) =>
  Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-6;
function geometryValues(g: IfcWallGeometry): number[] {
  return [...g.start, ...g.end, g.height, g.thickness, g.elevation];
}
function detached(state: BuildingEditState): BuildingEditState {
  return { bytes: new Uint8Array(state.bytes), twin: structuredClone(state.twin) };
}

/**
 * A single session-local authority for the IFC/twin pair. UI and agent callers
 * receive a preview, not a mutable editor or raw replacement-byte commit API.
 * A later controller integration must REPLACE, never mirror, its legacy stacks.
 * No pending edit, history stack, or rendered geometry belongs in the archive.
 */
export class BuildingEditJournal {
  #state: BuildingEditState;
  #revision: number;
  readonly #adapters: Adapters;
  #pending = new WeakMap<BuildingEditPreview, BuildingEditState>();
  readonly #undo: Step[] = [];
  readonly #redo: Step[] = [];
  #affected: readonly string[] = Object.freeze([]);

  constructor(initial: BuildingEditState, adapters: Adapters, initialRevision = 0) {
    if (!Number.isSafeInteger(initialRevision) || initialRevision < 0)
      throw new Error("Invalid initial project revision.");
    assertTwinIntegrity(initial.twin);
    this.#state = detached(initial);
    this.#adapters = adapters;
    this.#revision = initialRevision;
  }
  get revision(): number {
    return this.#revision;
  }
  get lastAffectedGlobalIds(): readonly string[] {
    return this.#affected;
  }
  snapshot(): BuildingEditState {
    return detached(this.#state);
  }

  stage(expectedRevision: number, edit: BuildingEdit): BuildingEditPreview {
    this.#checkRevision(expectedRevision);
    const { bytes, twin } = this.#state;
    let candidate: BuildingEditState;
    let ids: readonly string[];
    switch (edit.kind) {
      case "wall.create":
      case "wall.update": {
        let op: Extract<IfcWallOperation, { kind: "create" | "update" }>;
        let nextTwin = twin;
        if (edit.kind === "wall.create") {
          op = structuredClone(edit.operation);
          if (op.kind !== "create" || !edit.canonicalId.trim())
            throw new Error("Expected an independently identified new wall.");
          validateIfcWallOperation(op);
          const twinEdit = new TwinEditor(twin);
          twinEdit.addBuildingRef({
            id: edit.canonicalId,
            ifcGlobalId: op.globalId,
            kind: "wall",
            name: op.name,
          });
          nextTwin = structuredClone(twinEdit.twin);
        } else {
          const ref = twin.building.refs.find((r) => r.id === edit.canonicalId);
          if (ref?.kind !== "wall") throw new Error("Unknown or non-wall canonical reference.");
          op = {
            kind: "update",
            globalId: ref.ifcGlobalId,
            geometry: structuredClone(edit.geometry),
          };
          validateIfcWallOperation(op);
        }
        const changes = this.#adapters.wall.plan(new Uint8Array(bytes), op);
        const changeKind = op.kind === "create" ? "created" : "updated";
        if (
          changes.length !== 1 ||
          changes[0]?.kind !== changeKind ||
          changes[0].globalId !== op.globalId
        )
          throw new Error("Only independent wall edits are supported.");
        const nextBytes = this.#adapters.wall.apply(new Uint8Array(bytes), op);
        // Verify the exact GlobalId and the reviewed IFC geometry BEFORE pairing with the twin.
        const restored = this.#adapters.wall.read(new Uint8Array(nextBytes), op.globalId);
        const expected = geometryValues(op.geometry),
          actual = geometryValues(restored);
        if (
          restored.connections.length ||
          actual.length !== expected.length ||
          !expected.every((v, i) => near(v, actual[i]!))
        )
          throw new Error("IFC writer did not preserve the reviewed independent wall.");
        candidate = { bytes: new Uint8Array(nextBytes), twin: nextTwin };
        ids = [op.globalId];
        break;
      }
      case "furniture.place": {
        const ref = twin.building.refs.find((r) => r.id === edit.canonicalId);
        if (!ref || !FURNITURE_REF_KINDS.includes(ref.kind))
          throw new Error("Unknown or non-furniture canonical reference.");
        const pose = structuredClone(edit.pose);
        if (
          pose.position.length !== 3 ||
          ![...pose.position, pose.yawRadians].every(Number.isFinite)
        )
          throw new Error("Expected finite IFC world pose.");
        const nextBytes = this.#adapters.furniture.write(
          new Uint8Array(bytes),
          ref.ifcGlobalId,
          pose,
        );
        const restored = this.#adapters.furniture.read(new Uint8Array(nextBytes), ref.ifcGlobalId);
        const yawDelta = restored.yawRadians - pose.yawRadians;
        if (
          !pose.position.every((v, i) => near(v, restored.position[i]!)) ||
          !near(Math.atan2(Math.sin(yawDelta), Math.cos(yawDelta)), 0)
        )
          throw new Error("IFC writer did not preserve the reviewed world pose.");
        candidate = { bytes: new Uint8Array(nextBytes), twin };
        ids = [ref.ifcGlobalId];
        break;
      }
      case "device.rename": {
        const twinEdit = new TwinEditor(twin);
        twinEdit.renameDevice(edit.deviceId, edit.name);
        candidate = { bytes, twin: structuredClone(twinEdit.twin) };
        ids = [];
        break;
      }
      default:
        throw new Error("Unsupported building edit.");
    }
    this.#checkRevision(expectedRevision);
    const handle = Object.freeze({
      revision: expectedRevision,
      kind: edit.kind,
      affectedGlobalIds: Object.freeze([...ids]),
    });
    this.#pending.set(handle, candidate);
    return handle;
  }

  /** For caller-side candidate validation or derived mesh preparation; always detached. */
  previewSnapshot(preview: BuildingEditPreview): BuildingEditState {
    return detached(this.#candidate(preview));
  }
  cancel(preview: BuildingEditPreview): void {
    this.#pending.delete(preview);
  }

  commit(preview: BuildingEditPreview): void {
    const next = this.#candidate(preview);
    this.#undo.push({ before: this.#state, after: next, affected: preview.affectedGlobalIds });
    this.#redo.length = 0;
    // Keep at least the latest undo even for one oversized model. Count shared IFC
    // buffers only once, e.g. a twin-only rename costs no extra IFC snapshot.
    while (this.#undo.length > 1) {
      const buffers = new Set(this.#undo.flatMap((step) => [step.before.bytes, step.after.bytes]));
      if (
        this.#undo.length <= historyDepth &&
        [...buffers].reduce((n, b) => n + b.byteLength, 0) <= historyBytes
      )
        break;
      this.#undo.shift();
    }
    this.#advance(next, preview.affectedGlobalIds);
  }
  undo(): boolean {
    const step = this.#undo.pop();
    if (!step) return false;
    this.#redo.push(step);
    this.#advance(step.before, step.affected);
    return true;
  }
  redo(): boolean {
    const step = this.#redo.pop();
    if (!step) return false;
    this.#undo.push(step);
    this.#advance(step.after, step.affected);
    return true;
  }
  #checkRevision(n: number): void {
    if (n !== this.#revision) throw new CommandConflictError(n, this.#revision);
  }
  #candidate(preview: BuildingEditPreview): BuildingEditState {
    this.#checkRevision(preview.revision);
    const next = this.#pending.get(preview);
    if (!next) throw new Error("Preview does not belong to this session or has expired.");
    return next;
  }
  #advance(next: BuildingEditState, affected: readonly string[]): void {
    this.#pending = new WeakMap();
    this.#state = next;
    this.#affected = affected;
    this.#revision++;
  }
}
