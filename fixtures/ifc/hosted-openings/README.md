# Hosted door and window fixture

Synthetic IFC4 metre model for issue #121. Wall A is joined to wall B, and hosts a rectangular door and window. The door cuts from the wall base and the elevated window exercises sill clearance. The expected wall volume after cutting both openings is 1.568 m³.

`building.ifc` is the canonical test input. The small GLB and scene manifest are baked from the initial IFC so the browser tests can detect stale geometry after reopening an edited archive. Regenerate both from the repository root with the Python workspace's `teldra-web-export` installed.

```python
import json
from pathlib import Path
from teldra_web_export import export_ifc_web_scene

fixture = Path("fixtures/ifc/hosted-openings")
scene = fixture / "scene.manifest.json"
identities = {node["ifcGlobalId"]: node["canonicalId"] for node in json.loads(scene.read_text())["nodes"]}
export_ifc_web_scene(fixture / "building.ifc", fixture / "building.glb", scene,
                     canonical_by_global_id=identities)
```
