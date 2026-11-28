"""Pins the native IfcOpenShell reference that the #161 Pyodide spike compares against.

The browser test (apps/studio/test/pyodide) requires the WASM result to equal these bytes, so
native drift must be caught here first. Regenerate with
`python tools/research/pyodide-worker/native.py --write-reference` after an intentional change.
"""

import importlib.util
import json
from pathlib import Path

SPIKE = Path(__file__).resolve().parents[4] / "tools/research/pyodide-worker"


def _load():
    spec = importlib.util.spec_from_file_location("pyodide_spike_native", SPIKE / "native.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_native_wall_edit_matches_committed_reference():
    native = _load()
    assert json.loads(native.REFERENCE.read_text()) == native.compute()


def test_hosted_door_survives_the_edit():
    ev = _load().compute()["evidence"]
    assert ev["relationsBefore"] == ev["relationsAfter"]
    assert ev["relationsAfter"]["voids"] == 1 and ev["relationsAfter"]["fills"] == 1
