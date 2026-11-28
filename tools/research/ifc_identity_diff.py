"""Structural IFC identity diff (moved into teldra_ifc.validation by #163).

Usage: python tools/research/ifc_identity_diff.py <before.ifc> <after.ifc> [--tol 1e-6]
Exit code 1 when identity is lost (GlobalId removed/class-changed) or provenance dropped.
"""

from __future__ import annotations

import json
import sys

from teldra_ifc.validation import identity_diff

if __name__ == "__main__":
    tol = float(sys.argv[sys.argv.index("--tol") + 1]) if "--tol" in sys.argv else 1e-6
    d = identity_diff(sys.argv[1], sys.argv[2], tol)
    print(json.dumps({k: (len(v) if isinstance(v, list) else v) for k, v in d.items()}, indent=1))
    if "--verbose" in sys.argv:
        print(json.dumps(d, indent=1)[:6000])
    sys.exit(0 if d["identity_preserved"] else 1)
