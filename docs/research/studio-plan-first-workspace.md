# Teldra Studio: a plan-first apartment editor

Design proposal for [workspace simplification #192](https://github.com/xtreemze/teldra/issues/192) and [plan authoring #120](https://github.com/xtreemze/teldra/issues/120). This specifies the target interaction, not shipped capability.

**The plan is the editor.** The compact workspace opens to 2D for a floor-plan editing session. The user can reach 3D with one control to check the result, and desktop can show both. Do not silently change the preferred view when reopening a project. Selection, storey and unfinished edits are shared across views. Home controls remain a distinct workspace, so editing geometry cannot trigger a device.

## What stays on screen

```text
Phone, browsing             Phone, selected / preview
┌────────────────────┐      ┌────────────────────┐
│ Project  Level   3D│      │ Project  Level   3D│
│                    │      │                    │
│   clean 2D plan    │      │  ●━━ 3 200 mm ━━○  │
│                    │      │     snap guide     │
│                    │      │                    │
│ Select  Add Measure│      │ Wall     Cancel Apply│
└────────────────────┘      └────────────────────┘
Desktop: project/storey/view in a slim top bar; plan or plan+3D in the center;
one slim tool rail; one optional contextual tray, closed during direct edits.
```

- **Browse:** tap selects; tap blank space clears selection. The bottom rail exposes Select, Add and Measure, with grouped tools rather than a second Inspector. Hide unimplemented functions; do not put inactive placeholders in the rail.
- **Selected:** show only actions appropriate to that specific object. Walls get end handles and dimension labels. Doors/windows get width and offset along their host wall. Furniture gets Move and Rotate. Show handles only for the selected object. Use large hit regions, not large visual dots.
- **Precision:** tap a dimension to type it, with its unit and reference visible. Accept locale-aware input and convert to canonical units; keep the prior value until valid. Fix the opposite endpoint when dragging a wall endpoint. For typed edits show and let the user change the fixed end. A door offset must identify the wall endpoint it measures from. Adjusting width should keep that offset unless the user changes it.
- **Pending edit:** show a non-persistent preview with the original geometry as a faint reference and affected joins, rooms or hosted openings highlighted. App-level Apply/Cancel remains visible; keyboard equivalents work without stealing focus from numeric input. A second tap, incidental empty-space tap or view change must not commit or discard the draft. Back first closes numeric entry; Cancel exits the preview. Require an explicit decision before switching projects or storeys with an unfinished edit.
- **Details:** one optional sheet or right tray for hierarchy, materials, metadata and accessibility fallbacks. It never opens automatically on selection. On narrow screens keep the edited object and its active handle above the sheet and soft keyboard.

## Gesture rules

| Input | Meaning |
| --- | --- |
| Tap, in Select | Select a wall, opening or object, without opening a panel. For ambiguous overlaps, offer the alternative candidates without changing the model. |
| Drag visible handle | Edit that handle only. A one-finger drag that starts on empty plan pans in Select rather than accidentally editing geometry. |
| Two fingers during a handle edit | Suspend handle movement and pan/zoom without committing. After both fingers lift, a new single-finger gesture may resume editing. Release never applies. In 3D keep existing navigation ownership. |
| Long-press | Secondary menu only; provide an accessible visible alternative. No essential task depends on holding, hover, pressure or hardware feedback. |
| Touch feedback | Show a labeled snap guide first. Where supported and enabled, one optional pulse on entering a different snap target and a separate cue only after a successful commit. No pulse for camera movement, hovering, repeated motion within the same target or canceled edits. |
| Keyboard and assistive tech | Select, move focus between handles, type dimensions, apply, cancel and undo without a pointer. Name controls by intent, such as “Edit wall length”; announce invalid entries and topology conflicts without solely relying on color. |

## Three tasks the redesign must pass

1. **Wall:** on a synthetic connected room, set an interior wall to 3,200 mm directly on the plan. Show which end is fixed and neighboring changes before Apply. Reject an invalid join with a visible explanation without mutating IFC. Undo restores the previous geometry; redo restores the exact length.
2. **Opening:** insert or reposition a 900 mm door at a 450 mm offset from a named end, without opening the Inspector. Show the swing and hosting wall while deciding. If the opening would exceed the available wall or overlap an opening, explain the conflict instead of silently shifting it. Preserve wall/opening identity and relationships through save and reopen.
3. **Furniture and navigation:** place a chair from the plan, rotate it using a handle or exact angle, and inspect it in 3D. A background tap, pinch or canceled edit must make zero IFC changes. A successful edit creates one undo entry. Return to the same selection in 2D.

Test these at 360×800 and 390×844 portrait, 844×390 landscape, 768×1024 tablet and 1280×720 desktop. Use the existing synthetic fixture path only. Capture real Android touch and at least one desktop keyboard pass separately from Chromium simulation. Compare completed tasks, taps, panel openings and accidental commits against the baseline. Targets: zero Inspector openings for the three tasks; no horizontal page scroll; touch targets at least 44 CSS px; default desktop plan occupies at least 85% of workspace with trays closed. Verify browser keyboard real estate, focus restoration, reduced motion and operation when haptic output is absent.

## Implementation order and boundaries

1. **Prove the plan-first flow with one wall.** Add a synthetic Storybook interaction with the compact plan, selected wall, direct dimension entry, preview and cancel. Then connect that interaction to the existing IFC-aware plan authoring path wherever it supports the fixture. Add production-route browser coverage. Do not enable unsupported geometry merely to show a handle.
2. **Add wall-hosted openings.** Build on the same edit lifecycle, then cover linked geometry, evidence of rejected conflicts, identity retention and undo/redo.
3. **Bring furniture, measure and 3D into the same workspace.** Reuse the touch selection in [#199](https://github.com/xtreemze/teldra/pull/199), optional cues in [#198](https://github.com/xtreemze/teldra/pull/198) and transient ruler in [#197](https://github.com/xtreemze/teldra/pull/197). Coordinate with the workspace shell in [#193](https://github.com/xtreemze/teldra/pull/193) and tray fix in [#196](https://github.com/xtreemze/teldra/pull/196) instead of implementing another shell. Keep temporary rulers and saved dimensions separate. Keep the broader feature inventory under [#135](https://github.com/xtreemze/teldra/issues/135) and [#195](https://github.com/xtreemze/teldra/pull/195).

IFC remains authoritative for geometry and IDs. Selection and previews are disposable UI state. Supported mutations go through existing application commands, not a second plan database or renderer state. Wide-openings, wall connections or imported cases outside the supported authoring contract remain visible with a clear read-only reason. No real apartment plans, screenshots or Home Assistant data belong in the prototype or tests.

Benchmarks: [magicplan editable dimensions](https://help.magicplan.app/change-dimensions-of-your-floor-plan), [Floor Plan Creator dimension lines](https://floorplancreator.net/), [AutoCAD Mobile preview and placement](https://help.autodesk.com/cloudhelp/ENU/AutoCAD-Mobile-Help/files/Creating-and-Viewing/DRAWING_OBJECTS.html), [Shapr3D snapping and guides](https://support.shapr3d.com/hc/en-us/articles/7873946289564-Snapping-Options).
