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

- Node.js 24.x
- pnpm 12.8.1

```bash
pnpm install --frozen-lockfile
pnpm run ci
pnpm run storybook:build
pnpm run storybook:test
pnpm run pages:build
```

Nx schedules workspace tasks. The pinned Vite+ CLI runs Studio development,
production bundling and Vitest. Use `pnpm --filter @teldra/studio dev` to
prepare the verified 21D demo and icons before starting the server. Studio
and Pages builds require the LFS object named in
`examples/21d-sweethome3d/demo-manifest.json`. Install the Playwright browser
with `pnpm --filter @teldra/studio exec playwright install chromium` before
running browser checks. Run a focused suite from its package with
`pnpm exec vp test run <path>`. Use `pnpm exec vp lint` and
`pnpm exec vp fmt --check` for local checks.

### UI SDK

Studio and the Lit elements use the same pinned `@ui-sdk/web` adapter.
The SDK's Solid adapter requires Solid 2. Studio uses Solid 1, so import
the Web component entry points next to their consumers and type their JSX
in `apps/studio/src/ui-sdk.d.ts`. Read the installed component documentation
under `apps/studio/node_modules/@ui-sdk/web/docs` and the matching guide in
`apps/studio/node_modules/@ui-sdk/core/skills/ui-sdk/SKILL.md`.

The SDK manages toolbar focus, catalog dismissal, text input and toggle
interactions. Keep native controls and design tokens, and keep selection,
physical-device acknowledgements and IFC edits in their existing owners.
Use the Storybook keyboard and accessibility tests when changing these controls.

## Browser Studio

Launch [Teldra Studio](https://xtreemze.github.io/teldra/studio/) to open the complete 21D Sweet Home 3D home automatically, or open a local `.teldra` project. Studio supports spatial navigation, category/level
visibility, canonical device editing and upright IFC4 furniture move/rotate drafts
with Apply/Cancel, undo/redo and save. Direct file replacement is available in supporting
browsers; other browsers and the demo download an edited copy. Local home files stay local.

Run `pnpm --filter @teldra/studio dev` for development. Build the combined Pages tree with
`pnpm pages:build` and verify production paths with `pnpm --filter @teldra/studio pages:test`.
See [the editing contract and measured limitations](docs/architecture/0021-browser-spatial-editing.md).

## Installable Studio

Teldra Studio can be installed as a progressive web app on supported desktop and mobile browsers. It caches the application shell, renderer code and IFC/WASM editing support for offline operation with locally available projects. Large example homes are downloaded and cached on demand where storage permits. See [PWA implementation, platform support and limitations](docs/architecture/0022-studio-pwa.md).

### Embedded Weeklane workspace

Weeklane Floor plans opens Studio with `?embed=weeklane`. The workspace accepts one native project from a trusted parent and returns saved copies over a dedicated message port. This mode skips the home demo, keeps recovery in memory and leaves the standalone picker outside the channel. The parent reviews supported changes and offers the complete archive for download.

For local integration, install workspace dependencies and run `pnpm exec vp dev --host 127.0.0.1 --port 5194` from `apps/studio`. Open a loopback Weeklane development server and choose Models → Building → Floor plans → Open in Teldra. Only development builds accept loopback parents.
