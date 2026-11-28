"""Emit installed Python distribution licenses as JSON for the release inventory.

Run inside the locked environment: `uv run --locked python ../tools/release/python_licenses.py`.
Standard library only, so the release gate adds no dependency.
"""

import json
import sys
from importlib import metadata


def license_of(dist: metadata.Distribution) -> str:
    meta = dist.metadata
    expression = (meta.get("License-Expression") or "").strip()
    if expression:
        return expression
    legacy = (meta.get("License") or "").strip()
    if legacy and len(legacy) < 100 and "\n" not in legacy:
        return legacy
    for classifier in meta.get_all("Classifier") or []:
        if classifier.startswith("License :: OSI Approved :: "):
            return classifier.rsplit(" :: ", 1)[-1]
    return ""


def main() -> None:
    rows = {
        (dist.metadata["Name"].lower(), dist.version): license_of(dist)
        for dist in metadata.distributions()
        if dist.metadata["Name"]
    }
    json.dump(
        [{"name": n, "version": v, "license": lic} for (n, v), lic in sorted(rows.items())],
        sys.stdout,
        indent=2,
    )
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
