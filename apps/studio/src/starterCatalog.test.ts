import { describe, expect, it } from "vite-plus/test";
import { validateFurnitureCatalog } from "@teldra/furniture-catalog";
import { starterCatalog } from "./starterCatalog";

describe("starter catalog", () => {
  it("is a valid catalog whose items are all safe to bundle", () => {
    expect(validateFurnitureCatalog(starterCatalog).valid).toBe(true);
    expect(starterCatalog.items.length).toBeGreaterThan(0);
    for (const item of starterCatalog.items) expect(item.licence.redistribution).toBe("bundle");
  });
  it("has stable unique item ids and explicit metre dimensions", () => {
    const ids = starterCatalog.items.map(item => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of starterCatalog.items) expect(item.dimensions.unit).toBe("m");
  });
});
