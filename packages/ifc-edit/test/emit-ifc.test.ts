import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { emitIfcForValidation } from "./emit-ifc.js";

afterEach(() => { delete process.env.TELDRA_IFC_EMIT_DIR; });

describe("emitIfcForValidation", () => {
  it("is a no-op without TELDRA_IFC_EMIT_DIR", () => {
    delete process.env.TELDRA_IFC_EMIT_DIR;
    expect(emitIfcForValidation("x", new Uint8Array([1]))).toBeUndefined();
  });
  it("writes bytes and an expectation sidecar for the Python gate", () => {
    const dir = mkdtempSync(join(tmpdir(), "teldra-emit-"));
    try {
      process.env.TELDRA_IFC_EMIT_DIR = dir;
      const file = emitIfcForValidation("edit", new Uint8Array([65, 66]), { source: "fixtures/a.ifc" });
      expect(file).toBe(join(dir, "edit.ifc"));
      expect(readFileSync(file!, "utf8")).toBe("AB");
      expect(JSON.parse(readFileSync(join(dir, "edit.expect.json"), "utf8"))).toEqual({ source: "fixtures/a.ifc" });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
