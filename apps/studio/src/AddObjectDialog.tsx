import { createMemo, For, onMount, Show } from "solid-js";
import type { FurnitureCatalog, FurnitureCatalogItem } from "@teldra/furniture-catalog";
import "./AddObjectDialog.css";

export interface AddObjectDialogProps {
  readonly catalog: FurnitureCatalog;
  /** Set when insertion is not possible; the catalog stays readable but nothing can be added. */
  readonly blockedReason?: string | undefined;
  readonly busy?: boolean | undefined;
  readonly onAdd: (item: FurnitureCatalogItem) => void;
  readonly onCancel: () => void;
}

const metres = (value: number) => `${Number(value.toFixed(2))}`;

/** Catalog browser for inserting IFC furniture. Presentational: the host issues the canonical insert command. */
export function AddObjectDialog(props: AddObjectDialogProps) {
  let root!: HTMLDivElement;
  const categories = createMemo(() => {
    const groups = new Map<string, FurnitureCatalogItem[]>();
    for (const item of props.catalog.items) groups.set(item.category, [...(groups.get(item.category) ?? []), item]);
    return [...groups];
  });
  onMount(() => root.querySelector<HTMLButtonElement>("button[data-add-item]:not(:disabled)")?.focus());
  return (
    <div ref={root} class="teldra-add-object" role="dialog" aria-label="Add object" aria-describedby="teldra-add-object-help"
      onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); props.onCancel(); } }}>
      <h2>Add object</h2>
      <p id="teldra-add-object-help">
        Adds a new IFC furniture element from <strong>{props.catalog.name}</strong> next to the current selection, then lets you move it.
        Undo removes it again. Walls, doors and windows are not in this catalog.
      </p>
      <Show when={props.blockedReason}>{reason => <p class="teldra-add-object__blocked" role="alert">{reason()}</p>}</Show>
      <For each={categories()}>{([category, items]) =>
        <section aria-label={category}>
          <h3>{category}</h3>
          <ul>
            <For each={items}>{item =>
              <li>
                <button type="button" data-add-item disabled={props.blockedReason !== undefined || props.busy === true}
                  aria-label={`Add ${item.name}, ${metres(item.dimensions.width)} by ${metres(item.dimensions.depth)} by ${metres(item.dimensions.height)} metres`}
                  onClick={() => props.onAdd(item)}>
                  <span>{item.name}</span>
                  <small>{metres(item.dimensions.width)} × {metres(item.dimensions.depth)} × {metres(item.dimensions.height)} m · {item.licence.spdx}</small>
                </button>
              </li>}
            </For>
          </ul>
        </section>}
      </For>
      <button type="button" onClick={() => props.onCancel()}>Cancel</button>
    </div>
  );
}
