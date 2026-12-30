export type WallEditErrorCode =
  | "invalid-geometry" | "invalid-global-id" | "invalid-name" | "duplicate-global-id"
  | "wall-not-found" | "storey-not-found" | "storey-containment-unsupported" | "body-context-missing"
  | "hosted-opening" | "opening-clearance" | "hosted-wall-dimension" | "wall-referenced" | "unsupported-relationship" | "unsupported-connection"
  | "unsupported-representation" | "unsupported-placement" | "shared-geometry"
  | "shared-material" | "unsupported-material";

export class WallEditError extends Error {
  readonly code: WallEditErrorCode;
  constructor(code: WallEditErrorCode, message: string) { super(message); this.name = "WallEditError"; this.code = code; }
}
