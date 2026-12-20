"""Offline regression tests; never contact an LFS server."""
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

from verify_demo_lfs import DEMO, MANIFEST, receipt, verify


class DemoLfsTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.payload = b"synthetic demo bytes"
        self.digest = hashlib.sha256(self.payload).hexdigest()
        self.path = self.root / DEMO
        self.path.parent.mkdir(parents=True)
        self.pointer = (
            "version https://git-lfs.github.com/spec/v1\n"
            f"oid sha256:{self.digest}\nsize {len(self.payload)}\n"
        )
        self.path.write_text(self.pointer)
        self.manifest = self.root / MANIFEST
        self.manifest.write_text(json.dumps({
            "file": DEMO.name, "sha256": self.digest, "bytes": len(self.payload)
        }))
        self.git("init", "-q")
        self.git("add", ".")
        self.git("-c", "user.name=Test", "-c", "user.email=test@example.invalid",
                 "commit", "-qm", "fixture")

    def git(self, *args):
        subprocess.run(["git", *args], cwd=self.root, check=True)

    def test_verified_payload_and_pointer_key(self):
        self.assertEqual(receipt(self.root), (self.digest, len(self.payload)))
        self.path.write_bytes(self.payload)
        self.assertEqual(verify(self.root), receipt(self.root))

    def test_pointer_and_missing_payload_fail(self):
        with self.assertRaises(ValueError):
            verify(self.root)
        self.path.unlink()
        with self.assertRaises(ValueError):
            verify(self.root)

    def test_same_size_corruption_fails(self):
        self.path.write_bytes(b"x" * len(self.payload))
        with self.assertRaises(ValueError):
            verify(self.root)

    def test_changed_worktree_manifest_cannot_authorize_corruption(self):
        payload = b"x" * len(self.payload)
        self.path.write_bytes(payload)
        self.manifest.write_text(json.dumps({
            "file": DEMO.name, "sha256": hashlib.sha256(payload).hexdigest(),
            "bytes": len(payload)
        }))
        with self.assertRaises(ValueError):
            verify(self.root)

    def test_inconsistent_committed_manifest_fails_before_download(self):
        self.manifest.write_text(json.dumps({
            "file": DEMO.name, "sha256": "0" * 64, "bytes": len(self.payload)
        }))
        self.git("add", ".")
        self.git("-c", "user.name=Test", "-c", "user.email=test@example.invalid",
                 "commit", "-qm", "bad receipt")
        with self.assertRaises(ValueError):
            receipt(self.root)


if __name__ == "__main__":
    unittest.main()
