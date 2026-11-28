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
