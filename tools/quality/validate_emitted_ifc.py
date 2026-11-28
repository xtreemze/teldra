"""CI gate (#163): validate IFC bytes emitted by TypeScript writer tests with IfcOpenShell.

Usage: python tools/quality/validate_emitted_ifc.py <emit-dir>
Run from the python/ workspace (uv run --locked python ../tools/quality/validate_emitted_ifc.py DIR).
"""

from __future__ import annotations

import sys
from pathlib import Path

from teldra_ifc.validation import check_emitted_dir

if __name__ == "__main__":
    problems = check_emitted_dir(sys.argv[1], Path(__file__).resolve().parents[2])
    for problem in problems:
        print(f"FAIL {problem}", file=sys.stderr)
    if not problems:
        print(f"OK: {len(list(Path(sys.argv[1]).glob('*.ifc')))} emitted IFC files validated")
    sys.exit(1 if problems else 0)
