// Minimal Node typings for the IFC emit helper; the workspace does not depend on @types/node.
declare module "node:fs" {
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void;
  export function writeFileSync(path: string, data: Uint8Array | string): void;
  export function readFileSync(path: string, encoding: "utf8"): string;
  export function mkdtempSync(prefix: string): string;
  export function rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void;
}
declare module "node:os" { export function tmpdir(): string }
declare module "node:path" { export function join(...parts: string[]): string }
declare const process: { readonly env: Record<string, string | undefined> };
