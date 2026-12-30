import {
  assertTwinIntegrity,
  type SitePlacement,
  type TwinProject,
} from "@teldra/domain";
import { assertFurnitureRemovable } from "./furniture-lifecycle.js";
import {
  CommandProcessor,
  type CanonicalCommand,
  type CommandCommit,
  type CommandHistoryStatus,
  type CommandResolver,
} from "./commands.js";

export type RenameTwinDeviceCommand = CanonicalCommand<
  "twin.device.rename",
  {
    readonly deviceId: string;
    readonly name: string;
  }
>;

export type DevicePlacement = NonNullable<TwinProject["devices"][number]["placement"]>;
export type PlaceTwinDeviceCommand = CanonicalCommand<"twin.device.place", { readonly deviceId: string; readonly placement: DevicePlacement | null }>;
function removableReference(twin: TwinProject, id: string) {
  const ref = twin.building.refs.find(r => r.id === id);
  if (ref?.kind !== "wall") return assertFurnitureRemovable(twin, id);
  if (twin.devices.some(device => device.buildingRefId === id))
    throw new Error("Reattach devices before deleting this wall.");
  return ref;
}

export type BuildingReferenceValue = TwinProject["building"]["refs"][number];
export type AddBuildingRefCommand = CanonicalCommand<"twin.building-ref.add", { readonly ref: { readonly [key: string]: string } }>;
export type RemoveBuildingRefCommand = CanonicalCommand<"twin.building-ref.remove", { readonly refId: string }>;
export type PlaceBuildingSiteCommand = CanonicalCommand<"twin.building.place-site", { readonly placement: SitePlacement | null }>;
export type TwinEditorCommand = RenameTwinDeviceCommand | PlaceTwinDeviceCommand | AddBuildingRefCommand | RemoveBuildingRefCommand | PlaceBuildingSiteCommand;

const resolveTwinEditorCommand: CommandResolver<TwinProject, TwinEditorCommand> =
  () => (state, command) => {
    switch (command.kind) {
      case "twin.building-ref.add": {
        const ref = structuredClone(command.payload.ref) as unknown as BuildingReferenceValue;
        const next: TwinProject = { ...state, building: { ...state.building, refs: [...state.building.refs, ref] } };
        assertTwinIntegrity(next); // rejects duplicate canonical ids and IFC GlobalIds
        return { state: next, inverse: { id: `inverse:${command.id}`, kind: "twin.building-ref.remove", authority: "canonical-project", payload: { refId: ref.id }, ...(command.correlationId === undefined ? {} : { correlationId: command.correlationId }) } };
      }
      case "twin.building-ref.remove": {
        const ref = removableReference(state, command.payload.refId);
        const next: TwinProject = { ...state, building: { ...state.building, refs: state.building.refs.filter(value => value.id !== ref.id) } };
        assertTwinIntegrity(next);
        return { state: next, inverse: { id: `inverse:${command.id}`, kind: "twin.building-ref.add", authority: "canonical-project", payload: { ref: structuredClone(ref) as unknown as { [key: string]: string } }, ...(command.correlationId === undefined ? {} : { correlationId: command.correlationId }) } };
      }
      case "twin.building.place-site": {
        const previous = state.building.sitePlacement;
        const { sitePlacement: _old, ...building } = state.building;
        const placement = command.payload.placement;
        const next: TwinProject = {
          ...state,
          building: placement === null ? building : { ...building, sitePlacement: structuredClone(placement) },
        };
        assertTwinIntegrity(next);
        return { state: next, inverse: { id: `inverse:${command.id}`, kind: "twin.building.place-site", authority: "canonical-project", payload: { placement: previous === undefined ? null : structuredClone(previous) }, ...(command.correlationId === undefined ? {} : { correlationId: command.correlationId }) } };
      }
      case "twin.device.place": {
        const previous = state.devices.find((device) => device.id === command.payload.deviceId);
        if (!previous) throw new Error(`Cannot place unknown device "${command.payload.deviceId}".`);
        const placement = command.payload.placement;
        if (placement !== null) {
          const q = placement.rotationQuaternion;
          if (placement.frame !== "ifc-world-metres-z-up" || placement.position.length !== 3 || q.length !== 4 || ![...placement.position, ...q].every(Number.isFinite) || Math.abs(Math.hypot(...q) - 1) > 1e-6) {
            throw new Error("Device placement requires finite coordinates and a unit quaternion in the IFC world frame.");
          }
        }
        const devices = state.devices.map((device) => {
          if (device.id !== previous.id) return device;
          const { placement: _old, ...rest } = device;
          return placement === null ? rest : { ...rest, placement: structuredClone(placement) };
        });
        const next: TwinProject = { ...state, devices };
        assertTwinIntegrity(next);
        return { state: next, inverse: { id: `inverse:${command.id}`, kind: "twin.device.place", authority: "canonical-project", payload: { deviceId: previous.id, placement: previous.placement ?? null }, ...(command.correlationId === undefined ? {} : { correlationId: command.correlationId }) } };
      }
      case "twin.device.rename": {
        const deviceIndex = state.devices.findIndex(
          (device) => device.id === command.payload.deviceId,
        );

        if (deviceIndex < 0) {
          throw new Error(
            `Cannot rename unknown device "${command.payload.deviceId}".`,
          );
        }

        if (command.payload.name.trim().length === 0) {
          throw new Error("Device name must not be empty.");
        }

        const previous = state.devices[deviceIndex];
        if (previous === undefined) {
          throw new Error(
            `Cannot resolve device "${command.payload.deviceId}".`,
          );
        }

        const devices = state.devices.map((device, index) =>
          index === deviceIndex
            ? { ...device, name: command.payload.name }
            : device,
        );

        const next: TwinProject = { ...state, devices };
        assertTwinIntegrity(next);

        return {
          state: next,
          inverse: {
            id: `inverse:${command.id}`,
            kind: "twin.device.rename",
            authority: "canonical-project",
            payload: {
              deviceId: previous.id,
              name: previous.name,
            },
            ...(command.correlationId === undefined
              ? {}
              : { correlationId: command.correlationId }),
          },
        };
      }
    }
  };

export class TwinEditor {
  readonly #processor: CommandProcessor<TwinProject, TwinEditorCommand>;
  #sequence = 0;

  constructor(initialTwin: TwinProject, initialRevision = 0) {
    assertTwinIntegrity(initialTwin);
    this.#processor = new CommandProcessor(
      structuredClone(initialTwin),
      resolveTwinEditorCommand,
      initialRevision,
    );
  }

  get twin(): Readonly<TwinProject> {
    return this.#processor.state;
  }

  get revision(): number {
    return this.#processor.revision;
  }

  get history(): CommandHistoryStatus {
    return this.#processor.history;
  }

  renameDevice(
    deviceId: string,
    name: string,
    correlationId?: string,
  ): CommandCommit<TwinProject, TwinEditorCommand> {
    this.#sequence += 1;

    return this.#processor.execute({
      id: `transaction:twin-device-rename:${this.#sequence}`,
      expectedRevision: this.#processor.revision,
      ...(correlationId === undefined ? {} : { correlationId }),
      commands: [
        {
          id: `command:twin-device-rename:${this.#sequence}`,
          kind: "twin.device.rename",
          authority: "canonical-project",
          payload: { deviceId, name },
          ...(correlationId === undefined ? {} : { correlationId }),
        },
      ],
    });
  }

  placeDevice(deviceId: string, placement: DevicePlacement, correlationId?: string): CommandCommit<TwinProject, TwinEditorCommand> {
    this.#sequence += 1;
    return this.#processor.execute({ id: `transaction:twin-device-place:${this.#sequence}`, expectedRevision: this.#processor.revision, ...(correlationId === undefined ? {} : { correlationId }), commands: [{ id: `command:twin-device-place:${this.#sequence}`, kind: "twin.device.place", authority: "canonical-project", payload: { deviceId, placement }, ...(correlationId === undefined ? {} : { correlationId }) }] });
  }

  /** Registers a new canonical building reference (e.g. a duplicated IFC element). */
  addBuildingRef(ref: BuildingReferenceValue, correlationId?: string): CommandCommit<TwinProject, TwinEditorCommand> {
    this.#sequence += 1;
    return this.#processor.execute({ id: `transaction:twin-building-ref-add:${this.#sequence}`, expectedRevision: this.#processor.revision, ...(correlationId === undefined ? {} : { correlationId }), commands: [{ id: `command:twin-building-ref-add:${this.#sequence}`, kind: "twin.building-ref.add", authority: "canonical-project", payload: { ref: structuredClone(ref) as unknown as { [key: string]: string } }, ...(correlationId === undefined ? {} : { correlationId }) }] });
  }

  /** Removes a furniture or wall reference; vetoed (FurnitureRemovalVetoError) while a twin device is attached to it. */
  removeBuildingRef(refId: string, correlationId?: string): CommandCommit<TwinProject, TwinEditorCommand> {
    removableReference(this.#processor.state, refId);
    this.#sequence += 1;
    return this.#processor.execute({ id: `transaction:twin-building-ref-remove:${this.#sequence}`, expectedRevision: this.#processor.revision, ...(correlationId === undefined ? {} : { correlationId }), commands: [{ id: `command:twin-building-ref-remove:${this.#sequence}`, kind: "twin.building-ref.remove", authority: "canonical-project", payload: { refId }, ...(correlationId === undefined ? {} : { correlationId }) }] });
  }

  /** Set (or clear with null) the geographic building placement. Never touches IFC geometry. */
  placeBuildingSite(placement: SitePlacement | null, correlationId?: string): CommandCommit<TwinProject, TwinEditorCommand> {
    this.#sequence += 1;
    return this.#processor.execute({ id: `transaction:twin-building-place-site:${this.#sequence}`, expectedRevision: this.#processor.revision, ...(correlationId === undefined ? {} : { correlationId }), commands: [{ id: `command:twin-building-place-site:${this.#sequence}`, kind: "twin.building.place-site", authority: "canonical-project", payload: { placement }, ...(correlationId === undefined ? {} : { correlationId }) }] });
  }

  undo(): CommandCommit<TwinProject, TwinEditorCommand> | null {
    return this.#processor.undo();
  }

  redo(): CommandCommit<TwinProject, TwinEditorCommand> | null {
    return this.#processor.redo();
  }
}

export function canonicalTwinFingerprint(twin: TwinProject): string {
  assertTwinIntegrity(twin);
  return `canonical-json:${stableJson(twin)}`;
}

function stableJson(value: unknown): string {
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "number" ||
    typeof value === "string"
  ) {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(",")}]`;
  }

  if (typeof value === "object") {
    return `{${Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`)
      .join(",")}}`;
  }

  throw new Error(
    `Canonical twin contains unsupported value type "${typeof value}".`,
  );
}
