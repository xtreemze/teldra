"""Semantic completeness contract for Sweet Home 3D ``Home.xml`` (#164).

Every tag and attribute is exactly one of:

``modelled``
    Read into a typed field of :class:`Sh3dHome`.
``preserved-in-source-only``
    Not mapped, but descriptive or presentational. The data stays only in the
    untouched original ``.sh3d`` (identified by ``sourceSha256`` in the import
    report; packaged as ``source.sh3d`` when the visual producer is used).
``unsupported``
    Carries geometry, structure or behaviour that the import does not
    reproduce, so the imported model differs from the source.

Paths the contract has never seen are reported as ``unsupported`` with
``classified=False``; the contract tests fail until they are classified here.
Clean-room (ADR 0006): vocabulary comes from the documented file format and
sample files, not from Sweet Home 3D source code.
"""

from __future__ import annotations

from typing import Literal
from xml.etree import ElementTree

Sh3dCoverage = Literal["modelled", "preserved-in-source-only", "unsupported"]
COVERAGE_STATUSES: tuple[Sh3dCoverage, ...] = (
    "modelled",
    "preserved-in-source-only",
    "unsupported",
)

# Semantic completeness contract (#164): the exact tags and attributes the parser
# reads. Keep in lockstep with the _parse_* functions in parser.py.
_FURNITURE_ATTRIBUTES = frozenset(
    {
        "id",
        "name",
        "level",
        "x",
        "y",
        "elevation",
        "width",
        "depth",
        "height",
        "angle",
        "model",
        "visible",
        "modelMirrored",
    }
)

# Semantic completeness contract (#164): the exact tags and attributes the parser
# reads. Anything else present in Home.xml is reported as a loss, never dropped
# silently. Keep in lockstep with the _parse_* functions below.
MODELLED_ATTRIBUTES: dict[str, frozenset[str]] = {
    "home": frozenset({"version", "name", "wallHeight"}),
    "environment": frozenset({"lightColor", "skyColor"}),
    "level": frozenset(
        {
            "id",
            "name",
            "elevation",
            "floorThickness",
            "height",
            "elevationIndex",
            "visible",
            "viewable",
        }
    ),
    "pieceOfFurniture": _FURNITURE_ATTRIBUTES,
    "shelfUnit": _FURNITURE_ATTRIBUTES,
    "light": _FURNITURE_ATTRIBUTES | {"power"},
    "doorOrWindow": _FURNITURE_ATTRIBUTES
    | {
        "wallThickness",
        "wallDistance",
        "wallWidth",
        "wallLeft",
        "wallHeight",
        "wallTop",
        "boundToWall",
    },
    "material": frozenset({"name", "key", "color", "shininess"}),
    "lightSource": frozenset({"x", "y", "z", "color", "diameter"}),
    "wall": frozenset(
        {
            "id",
            "level",
            "wallAtStart",
            "wallAtEnd",
            "xStart",
            "yStart",
            "xEnd",
            "yEnd",
            "thickness",
            "height",
            "heightAtEnd",
            "arcExtent",
        }
    ),
    "room": frozenset({"id", "level", "name", "floorVisible", "ceilingVisible"}),
    "point": frozenset({"x", "y"}),
    "camera": frozenset(
        {"id", "name", "lens", "x", "y", "z", "yaw", "pitch", "fieldOfView", "attribute", "time"}
    ),
    "observerCamera": frozenset(
        {"id", "name", "lens", "x", "y", "z", "yaw", "pitch", "fieldOfView", "attribute", "time"}
    ),
}


_PRESERVED = "preserved-in-source-only"
_UNSUPPORTED = "unsupported"

# Elements the parser does not read. Their attributes inherit the element status.
UNMODELLED_ELEMENTS: dict[str, Sh3dCoverage] = {
    "backgroundImage": _PRESERVED,
    "baseboard": _PRESERVED,
    "compass": _PRESERVED,
    "furnitureVisibleProperty": _PRESERVED,
    "print": _PRESERVED,
    "property": _PRESERVED,
    "textStyle": _PRESERVED,
    "texture": _PRESERVED,
    "lightSourceMaterial": _PRESERVED,
    "furnitureGroup": _UNSUPPORTED,
    "transformation": _UNSUPPORTED,
    "sash": _UNSUPPORTED,
    "shelf": _UNSUPPORTED,
    "label": _UNSUPPORTED,
    "dimensionLine": _UNSUPPORTED,
    "polyline": _UNSUPPORTED,
}

_FURNITURE_PRESERVED = (
    "catalogId",
    "creator",
    "license",
    "icon",
    "planIcon",
    "modelSize",
    "description",
    "information",
    "price",
    "currency",
    "valueAddedTaxPercentage",
    "color",
    "shininess",
    "movable",
    "nameVisible",
    "nameAngle",
    "nameXOffset",
    "nameYOffset",
    "dropOnTopElevation",
    "depthInPlan",
    "widthInPlan",
    "heightInPlan",
    "resizable",
    "deformable",
    "texturable",
    "horizontallyRotatable",
    "backFaceShown",
    "modelCenteredAtOrigin",
    "visibleInPlan",
)
_FURNITURE_UNSUPPORTED = (
    "modelRotation",
    "modelFlags",
    "pitch",
    "roll",
    "staircaseCutOutShape",
    "cutOutShape",
    "wallCutOutOnBothSides",
    "widthDepthDeformable",
    "modelTransformations",
)


def _table(
    tag: str, preserved: tuple[str, ...], unsupported: tuple[str, ...] = ()
) -> dict[str, Sh3dCoverage]:
    return {
        **{f"{tag}@{name}": _PRESERVED for name in preserved},
        **{f"{tag}@{name}": _UNSUPPORTED for name in unsupported},
    }


# Attributes of modelled elements that the parser does not read.
UNMODELLED_ATTRIBUTES: dict[str, Sh3dCoverage] = {
    **_table(
        "home",
        (
            "camera",
            "selectedLevel",
            "basePlanLocked",
            "furnitureSortedProperty",
            "furnitureDescendingSorted",
            "furnitureVisibleProperty",
        ),
    ),
    **_table(
        "environment",
        (
            "groundColor",
            "ceillingLightColor",
            "ceilingLightColor",
            "drawingMode",
            "subpartSizeUnderLight",
            "allLevelsVisible",
            "observerCameraElevationAdjusted",
            "wallsAlpha",
            "backgroundImageVisibleOnGround3D",
            "photoWidth",
            "photoHeight",
            "photoAspectRatio",
            "photoQuality",
            "videoWidth",
            "videoAspectRatio",
            "videoQuality",
            "videoFrameRate",
        ),
    ),
    **_table("level", ("backgroundImage", "visibleBackgroundImage")),
    **_table(
        "wall",
        (
            "pattern",
            "leftSideColor",
            "rightSideColor",
            "topColor",
            "leftSideShininess",
            "rightSideShininess",
            "wallAtStartSide",
            "wallAtEndSide",
            "topPaint",
        ),
    ),
    **_table(
        "room",
        (
            "areaVisible",
            "ceilingColor",
            "floorColor",
            "floorShininess",
            "ceilingShininess",
            "nameAngle",
            "nameXOffset",
            "nameYOffset",
            "areaAngle",
            "areaXOffset",
            "areaYOffset",
        ),
        ("ceilingFlat",),
    ),
    **_table("pieceOfFurniture", _FURNITURE_PRESERVED, _FURNITURE_UNSUPPORTED),
    **_table("shelfUnit", _FURNITURE_PRESERVED, _FURNITURE_UNSUPPORTED),
    **_table("light", _FURNITURE_PRESERVED, _FURNITURE_UNSUPPORTED),
    **_table("doorOrWindow", _FURNITURE_PRESERVED, _FURNITURE_UNSUPPORTED),
    **_table("observerCamera", ("fixedSize",)),
}


def contract_status(path: str, kind: Literal["element", "attribute"]) -> Sh3dCoverage | None:
    """Status of a tag (``kind="element"``) or ``tag@attribute`` path, or None if unclassified."""

    if kind == "element":
        if path in MODELLED_ATTRIBUTES:
            return "modelled"
        return UNMODELLED_ELEMENTS.get(path)

    tag, _, attribute = path.partition("@")
    modelled = MODELLED_ATTRIBUTES.get(tag)
    if modelled is not None:
        if attribute in modelled:
            return "modelled"
        return UNMODELLED_ATTRIBUTES.get(path)
    # Attributes of an unmodelled element are covered by the element's entry.
    return UNMODELLED_ELEMENTS.get(tag)


def inventory_paths(
    root: ElementTree.Element,
) -> dict[tuple[str, Literal["element", "attribute"]], int]:
    """Count every tag and ``tag@attribute`` path under ``root``."""

    counts: dict[tuple[str, Literal["element", "attribute"]], int] = {}
    for node in root.iter():
        key = (node.tag, "element")
        counts[key] = counts.get(key, 0) + 1
        for name in node.attrib:
            attr_key = (f"{node.tag}@{name}", "attribute")
            counts[attr_key] = counts.get(attr_key, 0) + 1
    return counts
