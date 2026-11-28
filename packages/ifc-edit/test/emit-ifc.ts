import { IFCROOT, type IfcAPI } from "web-ifc";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Intended-edit expectations the Python IfcOpenShell gate checks (issue #163). */
export interface IfcEmitExpectation {
  /** Repo-relative IFC the edit started from; enables the identity diff. */
  readonly source?: string;
  readonly allowedRemoved?: readonly string[];
  readonly allowedAdded?: readonly string[];
  readonly allowRelationshipLoss?: boolean;
  readonly walls?: Readonly<Record<string, { readonly volume?: number; readonly bbox?: readonly number[] }>>;
}

/**
 * Writes edited IFC bytes (plus an expectation sidecar) to TELDRA_IFC_EMIT_DIR so CI can validate
 * them with IfcOpenShell. A no-op when the variable is unset, so local runs stay hermetic.
 */
export function emitIfcForValidation(name: string, bytes: Uint8Array, expect: IfcEmitExpectation = {}): string | undefined {
  const dir = process.env.TELDRA_IFC_EMIT_DIR;
  if (!dir) return undefined;
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${name}.ifc`);
  writeFileSync(file, bytes);
  writeFileSync(join(dir, `${name}.expect.json`), JSON.stringify(expect, null, 2));
  return file;
}

/** Every IfcRoot GlobalId in an IFC byte stream (read with web-ifc). */
export function rootGlobalIds(api: IfcAPI, bytes: Uint8Array): Set<string> {
  const id = api.OpenModel(bytes);
  try {
    const out = new Set<string>();
    const ids = api.GetLineIDsWithType(id, IFCROOT, true);
    for (let i = 0; i < ids.size(); i++) out.add((api.GetLine(id, ids.get(i)) as { GlobalId?: { value: string } }).GlobalId?.value ?? "");
    out.delete("");
    return out;
  } finally { api.CloseModel(id); }
}

/**
 * Emits an edit of a committed fixture. The gate's added/removed GlobalId allowance is the exact
 * set difference between `sourceBytes` and `edited`; callers assert the intended identities
 * (`mustAdd`/`mustRemove`) so an accidental identity change cannot hide in that difference.
 */
export function emitFixtureEdit(api: IfcAPI, name: string, source: string, sourceBytes: Uint8Array, edited: Uint8Array,
  intent: { readonly mustAdd?: readonly string[]; readonly mustRemove?: readonly string[]; readonly allowRelationshipLoss?: boolean }): void {
  const before = rootGlobalIds(api, sourceBytes), after = rootGlobalIds(api, edited);
  const added = [...after].filter((g) => !before.has(g)), removed = [...before].filter((g) => !after.has(g));
  for (const g of intent.mustAdd ?? []) if (!added.includes(g)) throw new Error(`expected ${g} to be added`);
  for (const g of intent.mustRemove ?? []) if (!removed.includes(g)) throw new Error(`expected ${g} to be removed`);
  if (!intent.mustRemove && removed.length) throw new Error(`unexpected removals ${removed.join(",")}`);
  emitIfcForValidation(name, edited, {
    source, allowedAdded: added, allowedRemoved: removed, allowRelationshipLoss: intent.allowRelationshipLoss ?? false,
  });
}
