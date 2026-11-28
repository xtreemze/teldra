"""Topology-sensitive wall edit used by the #161 Pyodide spike.

Runs unchanged under native CPython (ifcopenshell 0.9.0) and under Pyodide (WASM wheels).
`edit_wall(ifc_bytes, wall_global_id, new_length)` extends or shortens one wall along its axis,
regenerates its mitred body from the Axis representation and layer-set usage, regenerates the
connected neighbours (two passes, order dependent), and reports geometry evidence. The hosted
opening and its door filling are left in place; IfcOpenShell's wall regeneration keeps the
IfcRelVoidsElement / IfcRelFillsElement relations. Canonical bytes are returned, never mutated in place.
"""
from __future__ import annotations

import json
import time

import ifcopenshell
import ifcopenshell.api
import ifcopenshell.api.geometry
import ifcopenshell.geom
import ifcopenshell.util.shape

_SETTINGS = ifcopenshell.geom.settings()
_SETTINGS.set("use-world-coords", True)


def _shape(el):
    s = ifcopenshell.geom.create_shape(_SETTINGS, el)
    v = ifcopenshell.util.shape.get_vertices(s.geometry)
    vol = float(ifcopenshell.util.shape.get_volume(s.geometry))
    bb = [round(float(x), 4) for x in (*v.min(0), *v.max(0))]
    return {"volume": round(vol, 5), "bbox": bb}


def _axis_length(wall) -> float:
    for rep in wall.Representation.Representations:
        if rep.RepresentationIdentifier == "Axis":
            pts = rep.Items[0].Points.CoordList
            (x0, y0), (x1, y1) = pts[0], pts[-1]
            return ((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5
    raise ValueError("wall has no Axis representation")


def _wall_height(wall) -> float:
    for rep in wall.Representation.Representations:
        if rep.RepresentationIdentifier == "Body":
            return float(rep.Items[0].Depth)
    raise ValueError("wall has no Body representation")


def _neighbours(wall):
    out = []
    for rel in getattr(wall, "ConnectedTo", []) or []:
        if rel.is_a("IfcRelConnectsPathElements"):
            out.append(rel.RelatedElement)
    for rel in getattr(wall, "ConnectedFrom", []) or []:
        if rel.is_a("IfcRelConnectsPathElements"):
            out.append(rel.RelatingElement)
    return out


def _relations(f):
    return {
        "voids": len(f.by_type("IfcRelVoidsElement")),
        "fills": len(f.by_type("IfcRelFillsElement")),
        "paths": len(f.by_type("IfcRelConnectsPathElements")),
        "globalIds": sorted(e.GlobalId for e in f.by_type("IfcRoot")),
    }


def _summ(r):
    import hashlib
    ids = r.pop("globalIds")
    return {**r, "globalIdCount": len(ids), "globalIdSha256": hashlib.sha256("\n".join(ids).encode()).hexdigest()}


def _set_axis_length(wall, length: float) -> None:
    pts = next(r for r in wall.Representation.Representations
               if r.RepresentationIdentifier == "Axis").Items[0].Points
    p0 = tuple(pts.CoordList[0])
    pts.CoordList = [p0, (p0[0] + length, p0[1])]


def edit_walls(data: bytes, edits: list[dict]) -> dict:
    """Apply wall edits `{globalId, origin?: [x, y] (local placement), length?: m}` as one transaction.

    Edited walls and every wall connected to them are regenerated twice (order dependent).
    """
    t0 = time.perf_counter()
    f = ifcopenshell.file.from_string(bytes(data).decode("utf-8"))
    open_ms = (time.perf_counter() - t0) * 1000
    walls = [f.by_guid(e["globalId"]) for e in edits]
    touched = list({w.GlobalId: w for w in [*walls, *(n for w in walls for n in _neighbours(w))]}.values())
    before = {w.GlobalId: _shape(w) for w in touched}
    rel_before = _summ(_relations(f))
    t1 = time.perf_counter()
    for wall, e in zip(walls, edits, strict=True):
        if "origin" in e:
            # Local placement origin (parent frame, metres). Edited on the entity directly: the
            # util.placement helper was renamed between 0.9.0 and the 0.9.1 WASM build.
            loc = wall.ObjectPlacement.RelativePlacement.Location
            loc.Coordinates = (float(e["origin"][0]), float(e["origin"][1]), float(loc.Coordinates[2]))
        if "length" in e:
            _set_axis_length(wall, float(e["length"]))
    for _ in range(2):
        for w in touched:
            ifcopenshell.api.run("geometry.regenerate_wall_representation", f, wall=w,
                                 length=_axis_length(w), height=_wall_height(w))
    edit_ms = (time.perf_counter() - t1) * 1000
    after = {w.GlobalId: _shape(w) for w in touched}
    out = f.to_string()
    return {
        "bytes": out.encode("utf-8"),
        "evidence": {
            "ifcopenshell": ifcopenshell.version,
            "before": before,
            "after": after,
            "relationsBefore": rel_before,
            "relationsAfter": _summ(_relations(f)),
            "openMs": round(open_ms, 1),
            "editMs": round(edit_ms, 1),
        },
    }


def run_paths(in_path: str, out_path: str, edits_json: str) -> str:
    """File-based entry for the worker: avoids copying IFC bytes through the Pyodide proxy layer."""
    with open(in_path, "rb") as fh:
        r = edit_walls(fh.read(), json.loads(edits_json))
    with open(out_path, "wb") as fh:
        fh.write(r["bytes"])
    return json.dumps(r["evidence"])
