import { For, Show, createSignal } from "solid-js";
import type { DiagnosticEvent } from "@teldra/diagnostics";
import { describeImportLoss, type ImportLossView } from "./ImportLossView";
import { StudioIcon } from "./StudioIcon";
import "./ImportDiagnostics.css";

export interface ImportDiagnosticsProps {
  readonly events?: readonly DiagnosticEvent[] | undefined;
  /** Stories and tests only: render with the dialog already open. */
  readonly initiallyOpen?: boolean;
}

function triggerLabel(view: ImportLossView): string {
  const count = (status: string) => view.groups.find((group) => group.status === status)?.items.length ?? 0;
  const parts = [`${count("unsupported")} unsupported`, `${count("preserved-in-source-only")} source-only`];
  return `Import notes: ${parts.join(", ")}${view.unclassifiedCount > 0 ? `, ${view.unclassifiedCount} unclassified` : ""}`;
}

/**
 * Read-only account of what a Sweet Home 3D import did not convert (#164). A masthead trigger plus a modal
 * dialog, so it never overlaps the viewport controls and gets the whole screen in compact layouts. It renders
 * a projection of the import diagnostic event; it never changes project data.
 */
export function ImportDiagnostics(props: ImportDiagnosticsProps) {
  let dialog: HTMLDialogElement | undefined;
  let trigger: HTMLButtonElement | undefined;
  const [wasOpened, setWasOpened] = createSignal(false);
  const view = () => describeImportLoss(props.events);

  const show = () => { if (dialog && !dialog.open) dialog.showModal(); };
  const close = () => { if (dialog?.open) dialog.close(); };

  return (
    <Show when={view()} keyed>
      {(current) => (
        <>
          <button
            ref={(element) => { trigger = element; }}
            type="button"
            class="teldra-import-notes__trigger"
            classList={{ "teldra-import-notes__trigger--warn": current.level === "warn" }}
            aria-haspopup="dialog"
            aria-label={triggerLabel(current)}
            title="What the Sweet Home 3D import did not convert"
            onClick={show}
          >
            <StudioIcon name="warning" /><span class="teldra-import-notes__trigger-label">Import notes</span>
          </button>
          <dialog
            ref={(element) => {
              dialog = element;
              if (props.initiallyOpen && !wasOpened()) { setWasOpened(true); queueMicrotask(show); }
            }}
            class="teldra-import-notes"
            aria-labelledby="teldra-import-notes-title"
            onClose={() => trigger?.focus()}
          >
            <div class="teldra-import-notes__bar">
              <h2 id="teldra-import-notes-title">Sweet Home 3D import notes</h2>
              <button type="button" onClick={close}><StudioIcon name="cancel" /> Close</button>
            </div>
            <div class="teldra-import-notes__text">{current.headline}</div>
            <div class="teldra-import-notes__source teldra-import-notes__text" data-source-retained={current.sourceRetained}>{current.sourceNote}</div>
            <Show when={current.unclassifiedCount > 0}>
              <div class="teldra-import-notes__flag teldra-import-notes__text" role="note">
                <strong>{current.unclassifiedCount} unclassified.</strong> The import contract does not classify
                {current.unclassifiedCount === 1 ? " this feature" : " these features"}; it may be a parser gap.
              </div>
            </Show>
            <For each={current.groups}>
              {(group) => (
                <section class="teldra-import-notes__group" data-status={group.status}>
                  <h3>{group.title}</h3>
                  <div class="teldra-import-notes__text teldra-import-notes__explain">{group.explanation}</div>
                  <ul>
                    <For each={group.items}>
                      {(item) => (
                        <li>
                          <code>{item.path}</code>
                          <Show when={item.unclassified}><span class="teldra-import-notes__badge">Unclassified</span></Show>
                        </li>
                      )}
                    </For>
                  </ul>
                </section>
              )}
            </For>
          </dialog>
        </>
      )}
    </Show>
  );
}
