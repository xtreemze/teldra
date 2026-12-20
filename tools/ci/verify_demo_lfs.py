#!/usr/bin/env python3
"""Verify the exact LFS demo required by the production build and CI."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess

DEMO = Path("examples/21d-sweethome3d/21D-demo.teldra")
MANIFEST = DEMO.with_name("demo-manifest.json")


def receipt(root):
    # Read the committed pointer and receipt, not a restored working-tree file.
    def committed(path):
        return subprocess.check_output(
            ["git", "show", f"HEAD:{path.as_posix()}"], cwd=root
        )

    pointer = committed(DEMO).decode("ascii")
    match = re.fullmatch(
        r"version https://git-lfs.github.com/spec/v1\noid sha256:([0-9a-f]{64})\nsize ([0-9]+)\n",
        pointer,
    )
    if not match:
        raise ValueError("Expected a canonical committed 21D demo LFS pointer")
    digest, size = match.group(1), int(match.group(2))
    manifest = json.loads(committed(MANIFEST))
    if (manifest["file"], manifest["sha256"], manifest["bytes"]) != (
        DEMO.name, digest, size
    ):
        raise ValueError("Committed LFS pointer disagrees with demo-manifest.json")
    return digest, size


def verify(root):
    digest, size = receipt(root)
    path = root / DEMO
    if path.is_symlink() or not path.is_file() or path.stat().st_size != size:
        raise ValueError("21D demo is missing, unhydrated, or has the wrong size")
    with path.open("rb") as stream:
        actual = hashlib.file_digest(stream, "sha256").hexdigest()
    if actual != digest:
        raise ValueError("21D demo SHA-256 does not match the committed LFS object")
    return digest, size


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["key", "verify"])
    args = parser.parse_args()
    root = Path.cwd()
    if args.mode == "key":
        digest, _ = receipt(root)
        print(f"teldra-21d-demo-lfs-v1-{digest}")
    else:
        digest, size = verify(root)
        print(f"Verified 21D demo: {size} bytes, sha256:{digest}")


if __name__ == "__main__":
    main()
