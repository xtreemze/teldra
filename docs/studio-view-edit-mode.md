# Studio view and edit modes

Studio opens every project in **View** mode, including local files, installed PWA launches, and the demo. This is a local interaction choice, not a document permission, data migration, or a replacement for existing IFC validation.

View mode retains the same live scene, camera, canonical selection, scene search, read-only device and BIM details, and existing authorized live device controls. Canonical mutation controls are not mounted: IFC transform and drafting tools, device rename/placement, lifecycle actions, Site placement, and undo/redo are available only in Edit mode. Canvas authoring shortcuts and mobile history gestures are ignored in View mode. Saving already applied changes remains possible.

The persistent Edit toggle enables the existing CAD authoring tools. Desktop users have the tool palette and inspector; mobile users retain contextual selection actions, the touch transform pad, and precision numeric fields. Existing orbit/pan/pinch and selection gestures are preserved; transforms require an explicit Apply or Cancel. Switching modes does not recreate the viewport or selection, alter model coordinates, change history, or autosave. The toggle is blocked while a transform, wall draft, add/delete dialog, save or rebuild is active; completed changes remain dirty until saved. The mode resets when another project opens or the app reloads.

No additional wall, door, window or slab authoring capability is implied; unsupported IFC operations stay disabled with the existing explanation. Never bypass source-backed geometry and canonical mutation checks for additional CAD tools.
