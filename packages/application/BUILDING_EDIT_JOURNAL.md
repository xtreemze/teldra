# Mixed IFC/twin edit journal

`BuildingEditJournal` stages a reviewed edit against one canonical pair: IFC bytes
and the twin document. A session supports independent wall create/update, furniture
world placement, and device rename. Walls use IFC-world metres, Z-up. Creation
pairs a caller-supplied stable IFC GlobalId with a unique canonical twin ID in the
same commit. Updates resolve the IFC GlobalId from the canonical ID, not display
names, meshes or renderer picks. Model adapters are trusted application services.

1. Open from the verified archive's IFC and twin (plus the saved revision if available).
2. Stage against the observed revision. Inspect the affected IDs and optionally a
   detached preview snapshot to prepare a mesh. Rejecting a proposal is just cancel.
3. Commit the original preview handle only after validation. Every accepted edit,
   undo or redo advances the global revision and invalidates outstanding previews.
   Undo/redo reuse exact snapshots rather than rerunning identity-generating writers.
4. Save both documents from **one** snapshot with the existing archive writer.
   Reopen begins a new session; edit history is local, not a second archive format.
   An archive write failure must not mark the project clean. Session-local histories
   retain up to 32 entries and target 64 MiB of unique historical IFC buffers; the
   latest undo is retained even when that pair alone exceeds the target.

The integration test exercises actual web-ifc writes on the synthetic golden home,
verifies both identities/geometry after a hash-checked ZIP reopen, and checks the
original model hash and refusal of mismatched scene provenance. Its GLB is an opaque
test token: this does **not** certify rendering, placement overlays or phone gestures.

## Integration boundary

Not wired into Studio yet. Do not mount this beside the controller's existing twin,
IFC and chronological history stacks. Replace those stacks only once furniture
lifecycle/scale, twin placement and site commands have equivalent coverage. Pass
`stage`, `cancel` and `commit` capabilities (not mutable editors) to the plan
surface. Gate every mutation on Edit permission; refuse stale/revoked approvals.
Publish derived-scene sync only after preparation succeeds; test full UI save,
reopen and physical touch. Do not enable dependent walls, openings, deletions or
agent-applied scene mutations through this slice. No archive schema change.
