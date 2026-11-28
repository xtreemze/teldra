"""IfcOpenShell validation gate and structural identity diff (issue #163, reusable for #125).

Pure verification helpers: they read IFC files and never mutate them.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import ifcopenshell
import ifcopenshell.geom
import ifcopenshell.util.element
import ifcopenshell.util.placement
import ifcopenshell.util.shape
import ifcopenshell.validate
import numpy as np

REL_CLASSES = (
    "IfcRelVoidsElement",
    "IfcRelFillsElement",
    "IfcRelConnectsPathElements",
    "IfcRelContainedInSpatialStructure",
    "IfcRelAggregates",
    "IfcRelSpaceBoundary",
)


class _Collector:
    def __init__(self) -> None:
        self.errors: list[str] = []

    def error(self, message: Any = "", *args: Any, **kwargs: Any) -> None:
        self.errors.append(str(message))

    def warning(self, *args: Any, **kwargs: Any) -> None: ...
    def info(self, *args: Any, **kwargs: Any) -> None: ...
    def debug(self, *args: Any, **kwargs: Any) -> None: ...
    def log(self, *args: Any, **kwargs: Any) -> None: ...


def validate_file(path: Path | str) -> list[str]:
    """Express-rule validation plus the 22-character GlobalId rule. Empty list means valid."""
    model = ifcopenshell.open(str(path))
    collector = _Collector()
    ifcopenshell.validate.validate(model, collector, express_rules=True)
    problems = list(collector.errors)
    for entity in model.by_type("IfcRoot"):
        if len(entity.GlobalId) != 22:
            problems.append(f"GlobalId {entity.GlobalId!r} is not 22 characters")
    return problems


def snapshot(path: Path | str) -> dict[str, Any]:
    model = ifcopenshell.open(str(path))
    out: dict[str, Any] = {"schema": model.schema, "entities": {}, "rels": {}, "prov": {}}
    for e in model.by_type("IfcRoot"):
        if e.is_a("IfcRelationship"):
            continue
        matrix = None
        if getattr(e, "ObjectPlacement", None):
            matrix = ifcopenshell.util.placement.get_local_placement(e.ObjectPlacement)
        psets = ifcopenshell.util.element.get_psets(e)
        out["entities"][e.GlobalId] = {
            "class": e.is_a(),
            "name": e.Name,
            "matrix": None if matrix is None else np.round(matrix, 9).tolist(),
            "has_rep": bool(getattr(e, "Representation", None)),
        }
        if "Teldra_Source" in psets:
            out["prov"][e.GlobalId] = {k: v for k, v in psets["Teldra_Source"].items() if k != "id"}
    for cls in REL_CLASSES:
        edges: set[tuple[Any, ...]] = set()
        for r in model.by_type(cls):
            if cls == "IfcRelVoidsElement":
                edges.add((r.RelatingBuildingElement.GlobalId, r.RelatedOpeningElement.GlobalId))
            elif cls == "IfcRelFillsElement":
                edges.add((r.RelatingOpeningElement.GlobalId, r.RelatedBuildingElement.GlobalId))
            elif cls == "IfcRelConnectsPathElements":
                edges.add(
                    (
                        r.RelatingElement.GlobalId,
                        r.RelatedElement.GlobalId,
                        r.RelatingConnectionType,
                        r.RelatedConnectionType,
                    )
                )
            elif cls == "IfcRelContainedInSpatialStructure":
                edges.update((r.RelatingStructure.GlobalId, x.GlobalId) for x in r.RelatedElements)
            elif cls == "IfcRelAggregates":
                edges.update((r.RelatingObject.GlobalId, x.GlobalId) for x in r.RelatedObjects)
            elif cls == "IfcRelSpaceBoundary":
                building = r.RelatedBuildingElement
                edges.add((r.RelatingSpace.GlobalId, building.GlobalId if building else None))
        out["rels"][cls] = sorted(map(list, edges), key=str)
    return out


def identity_diff(before: Path | str, after: Path | str, tol: float = 1e-6) -> dict[str, Any]:
    a, b = snapshot(before), snapshot(after)
    ea, eb = a["entities"], b["entities"]
    common = set(ea) & set(eb)
    res: dict[str, Any] = {
        "removed_guids": sorted(set(ea) - set(eb)),
        "added_guids": sorted(set(eb) - set(ea)),
        "class_changed": sorted(g for g in common if ea[g]["class"] != eb[g]["class"]),
        "renamed": sorted(g for g in common if ea[g]["name"] != eb[g]["name"]),
        "moved": [],
        "rep_dropped": [],
        "rep_added": [],
        "provenance_dropped": sorted(set(a["prov"]) - set(b["prov"])),
        "relationship_delta": {},
    }
    for g in sorted(common):
        ma, mb = ea[g]["matrix"], eb[g]["matrix"]
        if ma and mb and np.max(np.abs(np.array(ma) - np.array(mb))) > tol:
            res["moved"].append(g)
        if ea[g]["has_rep"] and not eb[g]["has_rep"]:
            res["rep_dropped"].append(g)
        if not ea[g]["has_rep"] and eb[g]["has_rep"]:
            res["rep_added"].append(g)
    for cls in REL_CLASSES:
        sa = {json.dumps(x) for x in a["rels"][cls]}
        sb = {json.dumps(x) for x in b["rels"][cls]}
        if sa != sb:
            res["relationship_delta"][cls] = {"lost": len(sa - sb), "gained": len(sb - sa)}
    res["identity_preserved"] = not (
        res["removed_guids"] or res["class_changed"] or res["provenance_dropped"]
    )
    res["relationships_preserved"] = not any(d["lost"] for d in res["relationship_delta"].values())
    return res


def wall_geometry(path: Path | str) -> dict[str, dict[str, Any]]:
    """World-space bbox [minx,miny,minz,maxx,maxy,maxz] and volume per wall GlobalId."""
    model = ifcopenshell.open(str(path))
    settings = ifcopenshell.geom.settings()
    settings.set("use-world-coords", True)
    walls: dict[str, dict[str, Any]] = {}
    for wall in model.by_type("IfcWall"):
        geometry = ifcopenshell.geom.create_shape(settings, wall).geometry
        verts = ifcopenshell.util.shape.get_vertices(geometry)
        walls[wall.GlobalId] = {
            "volume": float(ifcopenshell.util.shape.get_volume(geometry)),
            "bbox": [float(x) for x in (*verts.min(0), *verts.max(0))],
        }
    return walls


def unexpected_provenance_drops(diff: dict[str, Any], allowed_removed: set[str]) -> list[str]:
    """Provenance lost on elements that were not intentionally removed."""
    return [g for g in diff["provenance_dropped"] if g not in allowed_removed]


def check_emitted_dir(emit_dir: Path | str, root: Path | str) -> list[str]:
    """Gate for IFC bytes emitted by TypeScript writer tests.

    Each ``<name>.ifc`` may have a ``<name>.expect.json`` sidecar:
    ``source`` (repo-relative IFC the edit started from), ``allowedRemoved``/``allowedAdded``
    (GlobalIds the edit intends to delete/create), ``allowRelationshipLoss``, ``tolerance`` and
    ``walls`` mapping GlobalId to expected ``volume``/``bbox``.
    """
    emit_dir, root = Path(emit_dir), Path(root)
    files = sorted(emit_dir.glob("*.ifc"))
    if not files:
        return [f"no emitted IFC files found in {emit_dir} (gate would be vacuous)"]
    problems: list[str] = []
    for path in files:
        label = path.name
        problems += [f"{label}: {p}" for p in validate_file(path)]
        sidecar = path.with_suffix(".expect.json")
        expect = json.loads(sidecar.read_text()) if sidecar.exists() else {}
        tol = float(expect.get("tolerance", 1e-4))
        if "source" in expect:
            d = identity_diff(root / expect["source"], path)
            for g in set(d["removed_guids"]) - set(expect.get("allowedRemoved", [])):
                problems.append(f"{label}: GlobalId {g} removed or changed")
            for g in set(d["added_guids"]) - set(expect.get("allowedAdded", [])):
                problems.append(f"{label}: unexpected new GlobalId {g}")
            for g in d["class_changed"]:
                problems.append(f"{label}: class changed for {g}")
            for g in unexpected_provenance_drops(d, set(expect.get("allowedRemoved", []))):
                problems.append(f"{label}: Teldra_Source dropped for {g}")
            if not expect.get("allowRelationshipLoss") and not d["relationships_preserved"]:
                problems.append(f"{label}: relationships lost {d['relationship_delta']}")
        if expect.get("walls"):
            actual = wall_geometry(path)
            for guid, want in expect["walls"].items():
                got = actual.get(guid)
                if got is None:
                    problems.append(f"{label}: expected wall {guid} missing")
                    continue
                if "volume" in want and abs(got["volume"] - want["volume"]) > tol:
                    problems.append(
                        f"{label}: wall {guid} volume {got['volume']:.4f} != {want['volume']}"
                    )
                if "bbox" in want and any(
                    abs(x - y) > tol for x, y in zip(got["bbox"], want["bbox"], strict=True)
                ):
                    problems.append(f"{label}: wall {guid} bbox {got['bbox']} != {want['bbox']}")
    return problems
