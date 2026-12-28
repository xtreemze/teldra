# Material Studio

Select a rendered object and open Inspector → Material Studio.
Choose a preset or edit the sliders. Changes affect all rendered parts of
the selected canonical ID. Shared source materials remain intact. The first
part supplies initial PBR values where available. A preview replaces the
original textures with a solid finish. Restore source returns the object's
original material references. Instanced meshes are excluded.

This is a session preview. IFC, twin data, transforms and exported building
geometry stay unchanged. Save a finish separately before closing the project
or regenerating its meshes.

Import or export one constant MaterialX Standard Surface (.mtlx) or USD
Preview Surface (.usda). Complex graphs, external textures, USDC and USDZ
are outside this browser reader. Weeklane maps a finish to its indexed
palette. Teldra retains linear colour. The native Babylon preview uses the
scene's lighting and refraction resources. Artistic tints can survive exchange
without a corresponding Babylon effect.

The portable principled.ts and exchange.ts modules in packages/runtime-babylon/src
are synchronized copies of Weeklane's apps/web/src/terrain modules. Keep their
bytes identical across releases. The Babylon adapter owns preview materials
and disposes them on reset, replacement of selected geometry or teardown.

Test with two independent objects sharing a material. Edit one, switch
selection, export and reimport both formats, and restore the original.
Check that its neighbour, picking identities and object transforms do not
change. The compact story covers the controls. The adapter test uses a null
engine and requires a separate browser pass for rendered output.
