# Browser spatial editing and Pages delivery

Status: implemented for upright IFC4 furniture placement and authored device placement; IFC4 mapped-instance scale is experimental and type-gated.

The browser edits canonical IFC through `@teldra/application` commands and the pinned
`@teldra/ifc-edit` web-ifc 0.0.78 adapter. Babylon gizmos expose drafts only. Apply
commits world-metre XYZ and Z yaw; Cancel restores the committed pose. Arbitrary
object-mode scaling, wall/topology changes, non-metre IFC, tilted or dependent
placement hierarchies are rejected. Source materials, representation maps and
GlobalIds remain unchanged. A restricted mapped-instance geometry scaling path
is described below.

Studio now exposes an **Edit transform** action in the viewport project toolbar for a selected
IFC furniture item. It validates the supported IFC4 placement contract before attaching
Move/Rotate gizmos. The inspector remains the accessible precision-input, snap, Apply and Cancel
surface. **Scale is enabled only** when the selected furniture has a uniquely owned
IFC4 Body/MappedRepresentation with one IfcMappedItem and an identity-aligned
mapping target. SH3D elements without mapped IFC representations and unsupported
parametric IFC types still cannot be scaled. Babylon-only scaling is forbidden.

## Source-derived nominal-size editing for SH3D furniture

When the IFC object has a uniquely linked, structurally valid
`Teldra_Source` property set from Sweet Home 3D, Studio can display **source
nominal width, depth and height** in metres. The importer stores the original
`SourceWidthMetres`, `SourceDepthMetres`, and `SourceHeightMetres` as
immutable source provenance. These fields describe source-authored nominal
dimensions, **not measured GLB/triangle bounding-box extents**. Objects with
missing, nonpositive, duplicated or mismatched provenance cannot expose
editable nominal dimensions, although properly mapped native IFC geometry
can still use scale factors.

For each local IFC axis `i`:

```text
Current nominal size[i] = Source nominal size[i] × Current IFC scale[i] / Original IFC scale[i]
New IFC scale[i]      = Original IFC scale[i] × Requested nominal size[i] / Source nominal size[i]
```

The inspector presents width/depth/height and the existing absolute X/Y/Z
scale factors in parallel. Values are positive, finite and bounded. Editing
a nominal dimension updates a disposable preview through the same IFC-backed
scale path; Apply writes one canonical IFC transformation command while
Cancel discards the draft. Original SH3D bytes, source nominal metadata,
GlobalIds and IFC mapped source geometry remain unmodified. A reopened
`.teldra` archive reconstructs the sizes from verified canonical IFC
mapping factors and the hash-bound original source.

The capability is deliberately described as **nominal dimensions**.
The measured geometry feature below validates actual indexed mesh triangles,
transforms, canonical units and offset model origins. Its per-axis extents
are deliberately separate from source-authored nominal dimensions.

## Measured IFC-local geometry and lossless nonuniform projection

Studio distinguishes two geometrically different concepts:

- **SH3D nominal dimensions:** immutable source metadata preserved as
  `Teldra_Source` in IFC, edited through relative mapping-target factors.
- **Measured triangle extents:** dimensions calculated from every indexed
  triangle of the actual loaded render geometry, transformed from its saved
  source world matrix into the object's **original IFC local XYZ** frame.
  This is a source-local axis-aligned bounding box, **not** a minimum-volume
  oriented bounding box or an assertion that an asymmetrical item's nominal
  size equals its mesh extents. Its min and max offsets from the IFC pivot
  are also retained.

Measured size is calculated from CPU geometry only once per selected
object and cached. The source measurement is independent of subsequent
Move/Rotate/Scale previews, and the current authored size uses the verified
original/current IFC MappingTarget ratio, not a second saved scale state.
Studio's inspector can edit either measured local-axis extents or nominal
dimensions, with both yielding the **same canonical** IFC scale command.
An empty, nontriangle, deformable, nonfinite or incomplete source mesh cannot
claim a valid measurement. No source triangles, materials, texture coordinates,
normals, IFC GlobalIds or original SH3D assets are modified.

For source yaw `r0`, current yaw `r1` and local XYZ scale ratio `S`,
the canonical delta is `T1 × R1 × S × inverse(R0 × T0)`.
A single Babylon node cannot generally decompose the resulting world matrix
without shear. The renderer now uses a numerical 2D singular-value
factorization of its upright XY block:

```text
A = U × diag(sx, sy) × Vᵀ
source vertices → original mesh transforms → Vᵀ child → U×S parent
```

Both synthetic hierarchy nodes have valid ordinary TRS transforms. Their
product is checked against the canonical matrix to numerical tolerance;
the original mesh buffers remain intact and batching/picking continue to use
their original render identities. It is an exact runtime projection, not
a GLB file rewrite. Saved version-2 `.teldra` matrix records remain hash-bound
and are checked against source/current IFC; the hierarchy is rebuilt on reopen.

Before a **nonuniform** canonical scale is accepted, the active viewport
preflights the actual mesh ownership and source transforms. Unsupported
animation, skinning, morph targets, instances, mirrored/unstable source
hierarchies, cross-identity child dependencies or invalid/near-singular
matrices fail closed. Without a loaded validating renderer, headless commands
retain the prior conservative shear restriction. More general IFC solid
authoring and derived GLB regeneration for these unsupported cases are still
tracked in issue #82, as are real GPU and mobile hardware certifications.

## Verified static GLB derivative rebaking

Teldra also supplies an **opt-in offline rebaker** for supported static IFC
furniture/fixture/proxy geometry when the runtime's two-node affine hierarchy
is insufficient or when a durable, rebaselined derivative is required. It
does **not** change IFC geometry authoring or silently substitute mesh-only
scale for a canonical IFC command.

The saved `.teldra` must already contain authoritative IFC changes and a
hash-bound `teldra/scene-placement-overrides.json` record with its original
`teldra/scene-source.ifc`. The rebaker independently checks the project
manifest, original/current IFC SHA-256, original scene GLB SHA-256, scene
nodeKey/GlobalId identities, and **each** saved local-scale ratio and affine
matrix against the original/current IFC placements and mapped geometry. Its
first implementation supports IFC4-owned Body/MappedRepresentation instances
with unchanged `IfcTriangulatedFaceSet` vertices and indexed triangles,
identity mapping origins/axes, positive local scale and metre units.

Unlike the live Babylon hierarchy projection, a durable static rebake writes
new POSITION/NORMAL/TANGENT float32 accessors for selected render parts. Each
source glTF node is transformed into its own local frame through
`W⁻¹ × D_scene × W`, where `W` is the saved source node's parent-to-world
matrix and `D_scene` is the exact IFC-derived global affine delta. Static
parent chains may contain unrelated objects; only the selected mesh is cloned,
so unrelated sibling/child mesh geometry is untouched. Indexed triangles,
TEXCOORDs, source materials, textures, images, node metadata, GlobalIds, and
the original GLB binary prefix remain unchanged. If a source mesh is shared,
the selected node receives a separate mesh record. The source GLB stays
immutable.

The output archive updates the GLB and scene manifest together, with new
SHA-256 hashes binding both to the **current IFC**. Consumed placement-delta
and scene-source-IFC files are dropped. Subsequent edits therefore start
from the rebaked GLB and current IFC as matching scene baselines. It also
retains `source.sh3d` and unrelated project assets verbatim. The command
refuses to overwrite an existing destination:

```bash
cd python
uv run python ../tools/import/rebake_static_scene.py edited.teldra rebuilt.teldra
```

Only static packed, indexed triangle data with valid source node world
matrices qualifies. This path **rejects** animations, skinning, morph targets,
GPU instancing, compressed/quantized/sparse/interleaved accessors, negative
or singular transforms, unsupported IFC solids and topology changes. The
archive pipeline must be explicit and opt-in; the browser Studio continues
using its verified runtime affine projection and does **not** invoke this
Python rebaker automatically. Future browser orchestration requires an
atomic derived-asset transaction and dedicated memory/runtime certification.

## Browser-native, atomic scene rebake copy

Studio PWA now offers **Rebuild 3D copy** in its desktop and mobile
Project actions after a project has been saved. The existing opened
project and Babylon scene remain untouched; the action produces a separate
`*-rebaked.teldra` download. An active transform, unsaved changes or
another export disables the action. It is opt-in: simply saving an IFC
edit still uses the exact runtime affine hierarchy and hash-bound scene
reconciliation, never an implicit geometry rewrite.

The browser-native `@teldra/project-format` rebaker operates entirely on
a **snapshot of the last committed archive**, not a live mesh. It requires
the original scene IFC, canonical current IFC and validated version-1/2
scene-placement reconciliation. The existing browser IFC4 adapter verifies
each recorded matrix and mapping target scale against the original/current
authoritative IFC. A second read of each source `IfcTriangulatedFaceSet`
verifies that its complete coordinate/index/normal contents are unchanged
across the edit. A merely plausible GLB transform is insufficient.

The derived glTF converter validates its source GLB SHA-256, version,
active scene and nodeKey/GlobalId identity; resolves static parent hierarchies
(including mixed-identity parents) and applies each IFC-owned affine delta
as `W⁻¹ × C × D_ifc × C⁻¹ × W` in original mesh-local coordinates.
The selected node receives cloned mesh and float32 POSITION, NORMAL and
TANGENT buffers. The source GLB BIN prefix, UVs, indexed triangles,
other nodes, materials, textures, images and source SH3D remain identical.
Float32 position bounds are measured from **stored values**, not rounded
estimates. It rejects skins, morph targets, animations, instancing,
compressed/quantized, interleaved/sparse, mirrored, degenerate or invalid
geometry. GLB source/derivative sizes are bounded to 512 MiB; the
converter does not claim support for unbounded scene sizes.

Only after the new GLB, scene manifest and all SHA-256 records have been
assembled does the browser reopen and check the ZIP. The consumed source IFC
and placement-override records are omitted, and the GLB scene source hash
points to the **current canonical IFC**. The original file and loaded
runtime are never modified or overwritten, so failure cannot leave a half-
rebaked project or corrupt the editor's undo history. The separate download
must be explicitly opened to inspect its new derived geometry.

The browser copy path currently runs on the calling browser thread. Large
21D project and actual Android/Desktop GPU certification, worker/off-main-
thread streaming and resource-budget profiling remain open in issue #82.
This does not grant editing of unsupported IFC solids or deformable content.

## IFC4 mapped-instance scale contract (restricted)

For a supported IfcFurniture, scaling writes a fresh
IfcCartesianTransformationOperator3DnonUniform as the uniquely owned
IfcMappedItem.MappingTarget. It never changes the shared
IfcRepresentationMap, source shape geometry, IfcFurniture GlobalId,
IfC placement hierarchy or unrelated instances. The source and current
mapping factors are captured in local IFC XYZ coordinates. All values
must be finite, strictly positive and at most 1000. Nonidentity axes,
offset mapping origins, shared editable shape chains, missing ShapeRepresentations
and other representation kinds fail closed.

In Studio, the Scale gizmo and S shortcut control a *disposable preview*.
Uniform scaling and per-axis X/Y/Z factors are represented in a local-scale
draft, alongside the pose draft. Enter/Apply sends one application
command for pose and scale, with one IFC undo/redo snapshot. Cancel leaves
canonical bytes unchanged; numerical controls remain available for accessibility.
For supported static triangle geometry, a per-item affine projection updates
the unchanged GLB preview. When the matrix contains nonuniform shear that one
mesh TRS cannot represent, Babylon uses the exact two-node factorization
described below. Animated, instanced, skinned, morphable and ambiguous mixed-
identity hierarchies still require a dedicated derived-GLB regeneration path
and are rejected before canonical IFC commit.

Scene placement reconciliation records with geometry-scale ratios use version
2 of the derived, hash-bound scene placement record; version 1 is still
recognized for rigid-only projects. Scale ratios and matrices are validated
on archive parsing and then cross-checked against authoritative source/current
IFC geometry during browser opening. The canonical IFC remains authoritative.
These overrides are projection artifacts, not an alternate representation owner.

This is **not** support for arbitrary IFC solid scaling, wall editing, source
SH3D visual assets without IFC geometry, multi-item mapped representations,
rotated mapping origins, tilted placements or dependent hierarchies. Issue #82
continues to track broader IFC representation authoring, derived-asset
regeneration, full 21D fixture certification and hardware tests.

Canonical device placement is optional IFC-world metre/Z-up position and a normalized
quaternion. Device placement is authored data, not a physical smart-home command.
No Home Assistant command is dispatched by selecting or dragging an object.

Twin and IFC commands share a chronological undo/redo timeline. Saving stages the twin,
IFC, manifest hashes and explicit GLB placement reconciliation as one project archive,
then performs one file replacement/download. The original IFC used to produce the GLB
is retained as a hash-checked derived source. Reopened placement deltas are checked
against both original and current IFC poses before projection. This is a supported
placement reconciliation, not a general IFC geometry-regeneration engine.

Opaque compatible mesh parts may be merged for rendering. Logical source part counts,
category/level visibility, source materials and per-triangle node identity remain
separate from physical draw meshes. Animated, mirrored, transparent, line, instanced,
skinned and otherwise incompatible meshes are excluded. All furniture parts use the
same canonical transform, including merged parts. Renderer library batching remains
opt-in; Studio enables the tested conservative path.

Pages publishes one combined tree: existing project site/onboarding plus `/studio/`.
Studio starts at the project picker without a model download. The owner-authorized complete 21D home is available explicitly in Studio and via `?demo=21d`, prepared from a hash-verified LFS archive. The 31 KB synthetic room remains available via the sample button, including at the existing `?demo=sample` link for focused editing tests. The original SH3D is embedded byte-identically; all conversion assets are retained. The real demo is added
to the Pages artifact. Local files use direct browser handles when available, or
upload-to-memory and explicit download copies elsewhere. Browser recovery is local.
`pnpm pages:build` validates routes/assets and initial Brotli shell/CSS budgets.
`pnpm --filter @teldra/studio pages:test` runs production-path editing and accessibility
checks, separately from Storybook and real-home rendering checks.

## Evidence and remaining certification

The complete 21D conversion contains 9,512 source parts, 467 materials and 208 images.
At an identical 800x600 view, conservative batching reduced visible draw calls from
4,490 to 879 and median CPU scene-render cost from 22 ms to 8.3 ms. CPU p95 was 47.3 ms
versus 23.9 ms over 30 samples. Only 0.0734% of comparison pixels differed by more than
8 channel values; RMS channel differences were below 1.3. All materials/textures and
logical visibility counts were retained. These are software SwiftShader measurements;
approximately 2 FPS does not certify hardware desktop/mobile frame-rate budgets.

The initial application shell measured 58.1 Brotli KiB (300 KiB budget), with 2.8 KiB
initial CSS (100 KiB budget); renderer and IFC/WASM code load on demand.
Pointer translation/rotation/cancel, canonical IFC apply/undo/redo/save/reopen and
compact-screen Axe accessibility are covered by browser tests.

Open release gates: real GPU performance, real Safari/mobile/touch certification,
broader IFC geometry editing, and independent usability evaluation. The 9/10 UX target
is a target, not a fabricated commercial-certification score. Track current work and
remaining acceptance in issue #80, with release gates #37 and #71-#75.


The canvas fills the workspace. Scene search, inspector, project actions, orientation, camera, layers and appearance controls float within its bounds. Compact screens scroll toolbars horizontally and use mutually exclusive scene/inspector panels. Texture visibility and light gain are disposable view settings; light gain preserves each source-preview light ratio. Source-preview lighting is interactive raster lighting, not source photorenderer parity or path tracing.


## Blender / Bonsai-style navigation and transform shortcuts

The canvas is keyboard-focusable. Studio borrows Blender/Bonsai input
patterns while keeping IFC authoring authority in application commands.

- **G** moves selected supported IFC furniture; **R** rotates it. After G,
  **X**, **Y** or **Z** constrain numeric translation to an IFC-world axis.
  Rotation of upright IFC furniture is Z-only, entered in degrees.
- Enter a signed finite decimal delta (for example G → X → 0.5 → Enter)
  or a rotation angle (R → Z → 45 → Enter). **Backspace** corrects numbers.
  **Enter** commits using the IFC application command; **Escape** discards
  the draft. Pointer gizmos and inspector fields synchronize during editing.
- **S** starts scaling **only** for IFC furniture with a validated per-instance
  mapped geometry target; incompatible representations remain disabled with an
  explanation. Bonsai warns against arbitrary IFC object-mode scaling.
- **MMB** drag orbits, **Shift+MMB** pans, wheel zooms. Left-drag orbit and
  right-drag pan remain supported. Numpad 1/3/7 show front/right/top views,
  5 toggles projection, 2/4/6/8 orbit, Shift+numpad pans, and numpad
  decimal frames selection. **Home** frames scene, Shift+Home resets view;
  F/Shift+F fit scene/selection. **Ctrl/Command+S** saves; Ctrl/Command+Z
  and Ctrl/Command+Shift+Z operate canonical undo/redo.
- Shortcuts require canvas focus and never intercept form input. IFC4 metre,
  upright and independent-placement restrictions still apply. Gizmos cannot
  dispatch Home Assistant physical controls.

References: Blender transform modal map and numeric input documentation,
plus [Bonsai IFC hotkeys](https://docs.bonsaibim.org/reference/general/hotkeys.html).
This is browser-adapted tooling, not a complete imitation of Blender's
free-pointer modal modeling.

## Mobile two-finger gesture editing

Teldra provides a collapsible touch tool on compact screens while an **IFC-
validated furniture editing session** is active. It starts collapsed so the
3D scene stays visible. Expanding it exposes touch guidance, axis constraints,
and a bounded multi-touch preview area. The Babylon scene canvas continues
to own ordinary orbit, pan, pinch-to-zoom and gizmo pointer gestures. The
separate editor surface avoids ambiguous camera/geometry gesture ownership.

In **Move** mode, select IFC world X, Y or Z and slide two fingers vertically
to preview an axis translation. **Rotate** mode uses a two-finger twist to
preview IFC upright world-Z yaw only. **Scale** mode uses a two-finger pinch
for uniform or individually selected local-X/Y/Z factors, but **only** when
the IFC adapter confirms a supported, per-instance mapped geometry
representation. Invalid, overflowing or unsupported scales are never
emitted. Only the validated `FurnitureEditSession.setScale` preview and
`StudioProjectController.transformFurniture` canonical commit are permitted;
mesh-only scaling remains prohibited. The move/rotate gesture output
also goes through the validated disposable furniture edit session.

The pad reads the same move and rotation snaps as the inspector. Numeric
fields, keyboard shortcuts and Babylon gizmos remain available, synchronized
and authoritative alternatives. Apply commits one IFC-backed transaction;
Cancel restores the original project placement and scale. Pointer cancellation
reverts the current gesture to its baseline **draft**, not to an unrelated
camera state. An ambiguous third touch invalidates the gesture.

**Visual** feedback consists of active-state borders, highlighted axes,
signed metre/degree/percentage deltas and a polite status announcement.
Haptic cues are best-effort through the browser Vibration API; quiet Web Audio
tones are optional and disabled by default. Neither haptics nor sound is
required to operate the UI. Both are suppressed under reduced-motion
preferences. Missing device support is an accepted silent fallback.

Unit tests cover world-axis translation, snapping, yaw rotation, scaling
bounds and invalid pointers. Storybook browser tests cover simulated
multi-touch pointer sequences, progressive disclosure and accessibility.
Physical Android/iOS touch, hardware haptics/sonification, screen-reader
exploration, safe-area/landscape layouts and performance certification
remain release tasks under #72. Full-viewport long-press object actions,
three-finger history and double-tap framing are tracked by #90 and must
not be represented as part of the isolated pad.


## Complete SH3D geometry and camera-independent illumination

The complete default demo includes native triangle geometry for 185 furniture/light/proxy
entities (781,744 triangles) in owned IFC mapped representations. This makes its
source furniture compatible with the existing canonical mapped-scale command, gizmo,
undo and archive reconciliation paths. Source materials, original GLB and original SH3D
are retained. Safe represented lights/proxies use the same validated transform adapter.

The derived source-light profile carries 18 lamp emitters and four explicitly named
window daylight emitters. Each mesh receives its four nearest local emitters plus four
directional fill lights; assignment uses geometry position, never camera distance.
Imported lamp positions follow edits, previews, cancel and undo. Window fill is an
interactive raster approximation without ray-traced occlusion or calibrated lumens.
A real-profile probe rendered identical RGB (146,142,132) at camera radii 8 and 40 m.
Selection has a nonpickable aggregate bounds outline, including while transforming.

## Full-viewport mobile gesture arbitration

The mobile canvas now uses a single deterministic touch recognizer for
**long-press object actions**, **double-tap framing of the selected object**
and **three-finger horizontal project history**. It replaces the previous
workspace-level independent long-press timer. Scene navigation remains
Babylon-owned: one finger orbits, two fingers pan and pinch-zoom, and the
runtime's existing pointer-gizmo interface remains available. The editor
touch surface is still dedicated to IFC Move/Rotate/Scale previews; camera
gestures never silently become edits.

The recognizer tracks touch/pen pointer IDs, monotonic event times,
movement thresholds and cancellation. A stationary touch **or pen** long
press is preserved as an alternative to the visible object menu. Mixed
pen/touch contacts cannot trigger history. A long press requires one stationary
contact for at least 480 ms; a double tap requires two brief taps within 320 ms
and a 28 CSS-pixel spatial threshold, and only frames when the object is
already selected. Three touches must begin promptly and move coherently
at least 80 CSS pixels horizontally with limited vertical movement before
a single undo (left) or redo (right) intent can be emitted. Late fourth
fingers, interrupted pointers, mixed input and long drags do not dispatch
history. Multi-touch motion is intercepted before Babylon pointer camera
handlers **only while three or more tracked touches are active**; pointer
release still reaches Babylon so existing camera inputs clean up.
A capture-phase click guard prevents a second tap, multi-finger gesture
or long-press release from leaking through the renderer's pick listener.

The workspace gates gesture history on the existing project timeline,
blocks all gestures during IFC editing or a pending modal, and offers
equivalent Undo/Redo buttons in Project. A mobile Project-menu guide
lists gestures and their fallbacks. Recognized actions provide visible
status, capability-checked haptics, and optional synthetic confirmation
tones. Sound is **off by default** and shared with the isolated two-finger
transform pad. A single lazy Web Audio context is reused; blocked autoplay,
missing audio or vibration support, and reduced-motion preferences never
block editing. These gestures never call Home Assistant command adapters.

Unit and Storybook browser tests verify arbitration, thresholds,
cancellation, suppression of stray picks, disabled editing behavior and
the existing camera paths. Browser simulation does **not** certify
physical three-finger gestures, browser/OS-reserved gestures, iOS Safari,
Android WebView, TalkBack, VoiceOver, or device vibration. Continue those
acceptance gates under #72/#90. If a platform reserves three-finger
history, use the visible Undo/Redo controls rather than intercepting an
OS accessibility gesture.
