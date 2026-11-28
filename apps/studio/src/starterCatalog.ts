import { parseFurnitureCatalog, type FurnitureCatalog } from "@teldra/furniture-catalog";

/**
 * Starter catalog bundled with Studio. Every item is authored here (box and extrusion bodies, no third-party model), so
 * its licence is CC0 and bundling is allowed. Larger or third-party catalogs stay user-import-only (ADR 0024).
 * The catalog is authoring input: inserting an item snapshots it into the IFC and command history.
 */
const licence = { spdx: "CC0-1.0", author: "Teldra contributors", redistribution: "bundle" } as const;
const dims = (width: number, depth: number, height: number) => ({ unit: "m", origin: "bbox-bottom-center", width, depth, height }) as const;

export const starterCatalog: FurnitureCatalog = parseFurnitureCatalog({
  schemaVersion: "0.1.0",
  id: "teldra-starter",
  name: "Teldra starter furniture",
  version: "1.0.0",
  provider: "Teldra",
  items: [
    { id: "box-chair", name: "Box chair", category: "Seating", ifc: { class: "IfcFurniture", predefinedType: "CHAIR" },
      dimensions: dims(0.5, 0.45, 0.9), mount: { type: "floor" }, representation: { kind: "box" }, licence },
    { id: "box-sofa", name: "Box sofa", category: "Seating", ifc: { class: "IfcFurniture", predefinedType: "SOFA" },
      dimensions: dims(2, 0.9, 0.8), mount: { type: "floor" }, representation: { kind: "box" }, licence },
    { id: "box-table", name: "Box table", category: "Tables", ifc: { class: "IfcFurniture", predefinedType: "TABLE" },
      dimensions: dims(1.2, 0.8, 0.75), mount: { type: "floor" }, representation: { kind: "box" }, licence },
    { id: "box-desk", name: "Box desk", category: "Tables", ifc: { class: "IfcFurniture", predefinedType: "DESK" },
      dimensions: dims(1.4, 0.7, 0.75), mount: { type: "floor" }, representation: { kind: "box" }, licence },
    { id: "box-shelf", name: "Box shelf", category: "Storage", ifc: { class: "IfcFurniture", predefinedType: "SHELF" },
      dimensions: dims(1, 0.35, 1.8), mount: { type: "floor" }, representation: { kind: "box" }, licence },
    { id: "box-bed", name: "Box bed", category: "Bedroom", ifc: { class: "IfcFurniture", predefinedType: "BED" },
      dimensions: dims(1.6, 2, 0.5), mount: { type: "floor" }, representation: { kind: "box" }, licence },
  ],
});
