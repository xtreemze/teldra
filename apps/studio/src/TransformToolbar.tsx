import "@ui-sdk/web/toolbar";
import { For, Show } from "solid-js";
import { StudioIcon } from "./StudioIcon";

export type TransformToolbarMode = "translate" | "rotate" | "scale";

export interface TransformUnavailable {
  /** Why this selection cannot be transformed, in user language. */
  readonly reason: string;
  /** What the user can do instead. */
  readonly workaround: string;
}

export interface TransformToolbarProps {
  /** Name of the selected object; absent when nothing is selected. */
  readonly selectionLabel?: string | undefined;
  /** Present when the selection cannot be transformed; tools are then disabled and explained. */
  readonly unavailable?: TransformUnavailable | undefined;
  /** The active edit mode while a transform session is open; null/undefined before one starts. */
  readonly activeMode?: TransformToolbarMode | null | undefined;
  /** False while the 3D scene is still loading. */
  readonly ready?: boolean | undefined;
  /** Scale eligibility is only known once an IFC session is open. */
  readonly scale?: { readonly supported: boolean; readonly reason?: string } | undefined;
  readonly onSelectMode: (mode: TransformToolbarMode) => void;
  /** Object lifecycle actions; omitted when the host cannot duplicate/delete the selection. */
  readonly onDuplicate?: (() => void) | undefined;
  readonly onDelete?: (() => void) | undefined;
  /** Set when Delete is refused by a dependency check; shown to the user instead of a silent disabled button. */
  readonly deleteBlockedReason?: string | undefined;
  /** Set while lifecycle actions are paused (active transform, busy); names what to do. */
  readonly lifecyclePausedReason?: string | undefined;
  /** Opens the catalog. Omitted when the host cannot add objects at all. */
  readonly onAdd?: (() => void) | undefined;
  readonly addBlockedReason?: string | undefined;
}

const TOOLS: ReadonlyArray<{ mode: TransformToolbarMode; label: string; icon: "move" | "rotate" | "scale"; key: string; hint: string }> = [
  { mode: "translate", label: "Move", icon: "move", key: "G", hint: "Move with the 3D gizmo or exact IFC-world coordinates" },
  { mode: "rotate", label: "Rotate", icon: "rotate", key: "R", hint: "Rotate around the vertical axis" },
  { mode: "scale", label: "Scale", icon: "scale", key: "S", hint: "Scale local IFC geometry when the IFC allows it" },
];

/** Persistent contextual Move/Rotate/Scale tools. Presentational: it issues no commands itself. */
export function TransformToolbar(props: TransformToolbarProps) {
  const blocked = () => props.unavailable !== undefined;
  const disabled = (mode: TransformToolbarMode) =>
    blocked() || props.ready === false || (mode === "scale" && props.scale?.supported === false);
  const lifecycleDisabled = () => blocked() || props.ready === false || props.lifecyclePausedReason !== undefined;
  const lifecycleTitle = (hint: string) => props.unavailable?.reason ?? props.lifecyclePausedReason ?? hint;
  const title = (tool: (typeof TOOLS)[number]) => {
    if (props.unavailable) return props.unavailable.reason;
    if (props.ready === false) return "3D scene is still loading";
    if (tool.mode === "scale" && props.scale?.supported === false) return props.scale.reason ?? "Scale is not available";
    return `${tool.hint} (${tool.key})`;
  };
  return (
    <div class="teldra-transform-toolbar" data-unavailable={blocked() ? "true" : undefined}>
      <ui-toolbar aria-label="Transform tools" aria-describedby={blocked() ? "teldra-transform-unavailable" : undefined}>
        <span class="teldra-transform-toolbar__target">{props.selectionLabel ?? "No selection"}</span>
        <For each={TOOLS}>{tool =>
          <ui-toolbar-button focusable-when-disabled="false" disabled={disabled(tool.mode)}><button type="button" aria-keyshortcuts={tool.key} title={title(tool)}
            aria-pressed={props.activeMode === tool.mode} onClick={() => props.onSelectMode(tool.mode)}>
            <StudioIcon name={tool.icon} /> {tool.label}
          </button></ui-toolbar-button>}
        </For>
        <Show when={props.onDuplicate}>{run =>
          <ui-toolbar-button focusable-when-disabled="false" disabled={lifecycleDisabled()}><button type="button" aria-keyshortcuts="Shift+D"
            title={lifecycleTitle("Copy this object with a new identity, then move it (Shift+D)")} onClick={() => run()()}>Duplicate</button></ui-toolbar-button>}
        </Show>
        <Show when={props.onDelete}>{run =>
          <ui-toolbar-button focusable-when-disabled="false" disabled={lifecycleDisabled() || props.deleteBlockedReason !== undefined}><button type="button" aria-keyshortcuts="X Delete"
            title={props.deleteBlockedReason ?? lifecycleTitle("Delete this object from the IFC after confirmation (X or Delete)")} onClick={() => run()()}>Delete</button></ui-toolbar-button>}
        </Show>
        <Show when={props.onAdd}>{run =>
          <ui-toolbar-button focusable-when-disabled="false" disabled={props.addBlockedReason !== undefined || props.ready === false}><button type="button" aria-haspopup="dialog"
            title={props.addBlockedReason ?? "Add a catalog object to the IFC building, then move it"} onClick={() => run()()}>Add object</button></ui-toolbar-button>}
        </Show>
      </ui-toolbar>
      <Show when={props.unavailable}>{info =>
        <p id="teldra-transform-unavailable" class="teldra-transform-toolbar__reason" role="status" data-testid="transform-unavailable-reason">
          {info().reason} <strong>Workaround:</strong> {info().workaround}
        </p>}
      </Show>
      <Show when={!props.unavailable && props.deleteBlockedReason}>{reason =>
        <p class="teldra-transform-toolbar__reason" role="status" data-testid="lifecycle-blocked-reason">
          <strong>Delete unavailable:</strong> {reason()}
        </p>}
      </Show>
      <Show when={!props.unavailable && props.lifecyclePausedReason}>{reason =>
        <p class="teldra-transform-toolbar__reason" role="status" data-testid="lifecycle-paused-reason">{reason()}</p>}
      </Show>
      <Show when={props.addBlockedReason}>{reason =>
        <p class="teldra-transform-toolbar__reason" role="status" data-testid="add-blocked-reason">
          <strong>Add object unavailable:</strong> {reason()}
        </p>}
      </Show>
      <Show when={!props.unavailable && props.activeMode && props.scale?.supported === false}>
        <p class="teldra-transform-toolbar__reason" role="status" data-testid="scale-unavailable-reason">
          <strong>Scale unavailable:</strong> {props.scale?.supported === false ? props.scale.reason : ""}
        </p>
      </Show>
    </div>
  );
}
