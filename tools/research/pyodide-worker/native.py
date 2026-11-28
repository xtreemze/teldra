"""Native reference for the #161 spike.

  python native.py --write-reference   regenerate native-reference.json (ifcopenshell 0.9.0)
  python native.py --check             exit 1 when the native output drifts from the reference
"""
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import wall_edit  # noqa: E402

FIXTURE = HERE.parents[2] / "fixtures/projects/golden-home/building.ifc"
EDITS = HERE / "golden-home-door-wall-edit.json"
REFERENCE = HERE / "native-reference.json"


def compute() -> dict:
    data = FIXTURE.read_bytes()
    r = wall_edit.edit_walls(data, json.loads(EDITS.read_text()))
    ev = {k: v for k, v in r["evidence"].items() if k not in ("openMs", "editMs")}
    return {
        "schemaVersion": "0.1.0",
        "producer": f"ifcopenshell {ev['ifcopenshell']} (native CPython)",
        "inputSha256": hashlib.sha256(data).hexdigest(),
        "editsSha256": hashlib.sha256(EDITS.read_bytes()).hexdigest(),
        "outputSha256": hashlib.sha256(r["bytes"]).hexdigest(),
        "outputBytes": len(r["bytes"]),
        "evidence": ev,
    }


if __name__ == "__main__":
    ref = compute()
    if "--write-reference" in sys.argv:
        REFERENCE.write_text(json.dumps(ref, indent=2) + "\n")
    elif "--check" in sys.argv:
        sys.exit(0 if json.loads(REFERENCE.read_text()) == ref else 1)
    else:
        print(json.dumps(ref, indent=2))
