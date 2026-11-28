"""Completeness contract (#164): every Home.xml tag and attribute is classified.

The parser either models a path, preserves it only in the untouched source
archive, or reports it unsupported. A path the contract has never seen fails
here, so new SH3D vocabulary can never be dropped silently.
"""

from __future__ import annotations

from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile

import pytest
from teldra_sh3d import (
    COVERAGE_STATUSES,
    MODELLED_ATTRIBUTES,
    Sh3dFormatError,
    contract_status,
    load_sh3d,
    parse_home_xml,
    unclassified_paths,
)

ROOT = Path(__file__).parents[4]
GOLDEN = ROOT / "fixtures" / "sh3d" / "golden-home" / "Home.xml"
D21 = ROOT / "examples" / "21d-sweethome3d" / "21D.sh3d"


def _inventory(root: ElementTree.Element) -> set[tuple[str, str]]:
    paths: set[tuple[str, str]] = set()
    for node in root.iter():
        paths.add((node.tag, "element"))
        paths.update((f"{node.tag}@{name}", "attribute") for name in node.attrib)
    return paths


def _21d_xml() -> bytes:
    if not D21.exists() or D21.read_bytes()[:2] != b"PK":
        pytest.skip("21D.sh3d is not available (Git LFS object not fetched)")
    with ZipFile(D21) as archive:
        return archive.read("Home.xml")


def test_every_golden_home_path_is_classified() -> None:
    assert unclassified_paths(GOLDEN.read_bytes()) == ()


def test_every_21d_path_is_classified() -> None:
    assert unclassified_paths(_21d_xml()) == ()


def test_unknown_vocabulary_is_reported_never_silent() -> None:
    xml = (
        "<home version='7500'><futureThing id='x'/>"
        "<wall id='w' xStart='0' yStart='0' xEnd='1' yEnd='0' thickness='1' futureAttr='1'/>"
        "</home>"
    )
    assert unclassified_paths(xml) == ("futureThing", "wall@futureAttr")
    home = parse_home_xml(xml)
    by_path = {entry.path: entry for entry in home.loss_entries}
    assert by_path["futureThing"].status == "unsupported"
    assert by_path["futureThing"].classified is False
    assert by_path["wall@futureAttr"].classified is False
    assert "futureThing" in home.unsupported_elements


def test_loss_entries_cover_exactly_the_unmodelled_inventory() -> None:
    xml = _21d_xml()
    home = parse_home_xml(xml)
    root = ElementTree.fromstring(xml)
    reported = {(entry.path, entry.kind) for entry in home.loss_entries}
    unmodelled = {
        (path, kind) for path, kind in _inventory(root) if contract_status(path, kind) != "modelled"
    }
    # Attributes of an unmodelled element are subsumed by that element's entry.
    unmodelled = {
        (path, kind)
        for path, kind in unmodelled
        if kind == "element" or path.split("@")[0] in MODELLED_ATTRIBUTES
    }
    assert reported == unmodelled
    assert all(entry.status in COVERAGE_STATUSES for entry in home.loss_entries)
    assert all(entry.classified for entry in home.loss_entries)


@pytest.mark.parametrize(
    ("path", "kind", "status"),
    [
        ("wall@thickness", "attribute", "modelled"),
        ("doorOrWindow@width", "attribute", "modelled"),
        ("pieceOfFurniture@catalogId", "attribute", "preserved-in-source-only"),
        ("pieceOfFurniture@creator", "attribute", "preserved-in-source-only"),
        ("wall@pattern", "attribute", "preserved-in-source-only"),
        ("baseboard", "element", "preserved-in-source-only"),
        ("compass", "element", "preserved-in-source-only"),
        ("backgroundImage", "element", "preserved-in-source-only"),
        ("sash", "element", "unsupported"),
        ("furnitureGroup", "element", "unsupported"),
        ("transformation", "element", "unsupported"),
        ("shelf", "element", "unsupported"),
        ("label", "element", "unsupported"),
        ("dimensionLine", "element", "unsupported"),
        ("polyline", "element", "unsupported"),
        ("pieceOfFurniture@modelRotation", "attribute", "unsupported"),
        ("light@pitch", "attribute", "unsupported"),
        ("pieceOfFurniture@roll", "attribute", "unsupported"),
        ("room@ceilingFlat", "attribute", "unsupported"),
        ("totally@unknown", "attribute", None),
    ],
)
def test_contract_status_table(path: str, kind: str, status: str | None) -> None:
    assert contract_status(path, kind) == status


def test_21d_loss_entries_carry_counts_and_statuses() -> None:
    home = load_sh3d(D21) if D21.exists() and D21.read_bytes()[:2] == b"PK" else None
    if home is None:
        pytest.skip("21D.sh3d is not available (Git LFS object not fetched)")
    by_path = {entry.path: entry for entry in home.loss_entries}
    assert by_path["sash"].count == 16 and by_path["sash"].status == "unsupported"
    assert by_path["baseboard"].count == 75
    assert by_path["transformation"].count == 15
    assert by_path["pieceOfFurniture@catalogId"].status == "preserved-in-source-only"


def test_malformed_xml_still_fails_closed() -> None:
    with pytest.raises(Sh3dFormatError):
        unclassified_paths("<home")
