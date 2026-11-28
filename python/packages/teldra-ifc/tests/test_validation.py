"""Gate behavior for #163: invalid GlobalIds, dropped relationships and changed GlobalIds fail."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from teldra_ifc import validation

ROOT = Path(__file__).parents[4]
FIXTURE = ROOT / "fixtures" / "ifc" / "connected-walls" / "building.ifc"
WALL_A = "0TeldraWallAAAAAAAAAA1"


def _variant(tmp_path: Path, old: str, new: str, name: str = "variant.ifc") -> Path:
    text = FIXTURE.read_text()
    assert old in text
    path = tmp_path / name
    path.write_text(text.replace(old, new))
    return path


def test_committed_fixture_passes_gate() -> None:
    assert validation.validate_file(FIXTURE) == []


def test_short_global_id_fails_gate(tmp_path: Path) -> None:
    bad = _variant(tmp_path, WALL_A, WALL_A[:-1])
    assert validation.validate_file(bad)


def test_changed_global_id_is_identity_loss(tmp_path: Path) -> None:
    renamed = _variant(tmp_path, WALL_A, "0TeldraWallZZZZZZZZZZ1")
    result = validation.identity_diff(FIXTURE, renamed)
    assert result["removed_guids"] == [WALL_A]
    assert not result["identity_preserved"]


def test_dropped_relationship_is_reported(tmp_path: Path) -> None:
    text = FIXTURE.read_text()
    lines = [ln for ln in text.splitlines() if "IFCRELCONNECTSPATHELEMENTS" not in ln]
    assert len(lines) < len(text.splitlines())
    path = tmp_path / "dropped.ifc"
    path.write_text("\n".join(lines))
    result = validation.identity_diff(FIXTURE, path)
    assert result["relationship_delta"]["IfcRelConnectsPathElements"]["lost"] >= 1
    assert not result["relationships_preserved"]


def test_identity_diff_of_same_file_is_clean() -> None:
    result = validation.identity_diff(FIXTURE, FIXTURE)
    assert result["identity_preserved"] and result["relationships_preserved"]


def test_wall_geometry_reports_bbox_and_volume() -> None:
    walls = validation.wall_geometry(FIXTURE)
    assert walls[WALL_A]["bbox"][:3] == pytest.approx([0, 0, 0], abs=1e-6)
    assert walls[WALL_A]["volume"] == pytest.approx(4.0 * 0.2 * 2.5, abs=1e-4)


def test_check_emitted_flags_geometry_mismatch(tmp_path: Path) -> None:
    (tmp_path / "w.ifc").write_text(FIXTURE.read_text())
    expect = {
        "source": "fixtures/ifc/connected-walls/building.ifc",
        "walls": {WALL_A: {"volume": 99.0}},
    }
    (tmp_path / "w.expect.json").write_text(json.dumps(expect))
    problems = validation.check_emitted_dir(tmp_path, ROOT)
    assert any("volume" in p for p in problems)


def test_check_emitted_rejects_empty_dir(tmp_path: Path) -> None:
    assert validation.check_emitted_dir(tmp_path, ROOT)


def test_provenance_of_intentionally_removed_element_is_not_a_drop() -> None:
    golden = ROOT / "fixtures" / "projects" / "golden-home" / "building.ifc"
    snap = validation.snapshot(golden)
    guid = next(iter(snap["prov"]), None)
    assert guid is not None, "golden-home must carry Teldra_Source provenance"
    d = {"provenance_dropped": [guid]}
    assert validation.unexpected_provenance_drops(d, {guid}) == []
    assert validation.unexpected_provenance_drops(d, set()) == [guid]
