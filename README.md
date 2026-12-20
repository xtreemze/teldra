# Teldra

Teldra is a BIM-backed smart-home digital twin designed to combine Sweet Home 3D-style simplicity, Bonsai/IFC semantics, Blender rendering quality, Babylon.js interaction, and deck.gl analytical visualization.

## Architecture

```text
                    project
                       |
          +------------+------------+
          |                         |
     building.ifc                twin.json
  architectural truth        smart-home truth
          |                         |
          +------------+------------+
                       |
                 TwinProjection
                       |
         +-------------+-------------+
         |             |             |
      Babylon        deck.gl       Blender
      physical       analytics      authoring /
       twin          overlays       offline render
```

IFC is authoritative for the building. The versioned Teldra twin model is authoritative for devices, capabilities, external bindings, and runtime semantics. Renderers, authoring tools, exported GLB files, and baked lighting are downstream projections or derived artifacts.

See [AGENTS.md](./AGENTS.md) and [docs/architecture](./docs/architecture/) before changing a domain boundary.

## Repository layout

- `packages/domain`: canonical twin contracts and integrity rules.
- `packages/projection`: renderer-neutral visualization contracts.
- `packages/runtime-babylon`: physical interactive renderer boundary.
- `packages/runtime-deck`: analytical visualization boundary.
- `packages/runtime-compositor`: shared viewport/camera/picking coordination.
- `schemas/json`: language-neutral serialized project/twin contracts.
- `integrations/blender`: Blender/Bonsai authoring and offline rendering.
- `integrations/home-assistant`: automation-platform adapter.
- `python`: IFC/import/build/bake toolchain.

## Development

Requirements:

- Node.js 24+
- pnpm 12.8.1

```bash
pnpm install
pnpm typecheck
pnpm test
```

The bootstrap intentionally does not add Babylon.js, deck.gl, React, IfcOpenShell, or Blender dependencies yet. The first merge establishes the authority and projection boundaries those implementations must obey.


## Browser Studio

Launch [Teldra Studio](https://xtreemze.github.io/teldra/studio/) to open a local `.teldra` project, try a small sample, or explicitly open the [complete 21D Sweet Home 3D demo](https://xtreemze.github.io/teldra/studio/?demo=21d). Studio supports spatial navigation, category/level
visibility, canonical device editing and upright IFC4 furniture move/rotate drafts
with Apply/Cancel, undo/redo and save. Direct file replacement is available in supporting
browsers; other browsers and the demo download an edited copy. Local home files stay local.

Run `pnpm --filter @teldra/studio dev` for development. Build the combined Pages tree with
`pnpm pages:build` and verify production paths with `pnpm --filter @teldra/studio pages:test`.
See [the editing contract and measured limitations](docs/architecture/0021-browser-spatial-editing.md).

## Installable Studio

Teldra Studio can be installed as a progressive web app on supported desktop and mobile browsers. It caches the application shell, renderer code and IFC/WASM editing support for offline operation with locally available projects. Large example homes are downloaded and cached on demand where storage permits. See [PWA implementation, platform support and limitations](docs/architecture/0022-studio-pwa.md).
