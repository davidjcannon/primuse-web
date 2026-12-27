# SPDX-License-Identifier: AGPL-3.0-only
"""Disposable transaction checks; native ReplaceFileW test only on Windows."""
import importlib.util
import os
import tempfile
import unittest
from pathlib import Path
from contextlib import contextmanager

spec = importlib.util.spec_from_file_location("writer", Path(__file__).parents[1] / "src/server/m4a-write-windows.py")
writer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(writer)


class Simulated:
    def __init__(self, fail=False):
        self.fail = fail

    @contextmanager
    def locked(self, path):
        with open(path, "rb") as file:
            yield file

    def descriptor(self, path):
        return b"permissions"

    def exchange(self, target, stage, displaced):
        # SMB staging files must not acquire Samba's dot-file hidden flag.
        if os.path.basename(stage).startswith("."):
            raise AssertionError("Stage filename must not start with a dot")
        os.rename(target, displaced)
        if self.fail:
            raise OSError("simulated disconnect after first operation")
        os.rename(stage, target)


class Transactions(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.music = self.root / "music"
        self.music.mkdir()
        self.backups = self.root / "backups"
        self.backups.mkdir()
        self.target = self.music / "test.m4a"
        self.target.write_bytes(b"Original fixture")
        self.proposal = self.root / "proposal.m4a"
        self.proposal.write_bytes(b"Edited fixture")
        self.r = {
            "target": str(self.target), "musicRoot": str(self.music), "backupRoot": str(self.backups),
            "proposal": str(self.proposal), "revision": writer.digest(self.target),
            "proposalRevision": writer.digest(self.proposal), "transaction": "a"*32, "songId": "fixture",
            "identity": ["", "", str(self.target.stat().st_size), "", ""],
        }

    def test_success(self):
        platform = writer.Windows() if os.name == "nt" else Simulated()
        result = writer.transaction(self.r, platform)
        self.assertTrue(result.get("saved"), result)
        self.assertEqual(self.target.read_bytes(), b"Edited fixture")
        folder = self.backups / self.r["transaction"]
        self.assertEqual((folder / "original.m4a").read_bytes(), b"Original fixture")
        self.assertTrue((folder / "prepared.json").exists())
        import json
        prepared = json.loads((folder / "prepared.json").read_text())
        self.assertEqual(prepared["stage"], "primuse-" + self.r["transaction"] + ".stage")
        self.assertIn("originalAttributes", prepared)
        self.assertTrue((folder / "committed.json").exists())
        self.assertEqual((self.music / (".primuse-" + self.r["transaction"] + ".pending")).read_bytes(), b"Original fixture")

    def test_stale_source(self):
        self.r["revision"] = "0"*64
        result = writer.transaction(self.r, Simulated())
        self.assertFalse(result.get("saved"))
        self.assertEqual(self.target.read_bytes(), b"Original fixture")
        self.assertEqual(list(self.backups.iterdir()), [])

    @unittest.skipIf(os.name == "nt", "Simulated non-native rename under a Python handle")
    def test_failed_replacement_is_uncertain_and_blocks_next_save(self):
        result = writer.transaction(self.r, Simulated(fail=True))
        self.assertTrue(result.get("uncertain"), result)
        self.assertTrue((self.backups / ".primuse-windows-write.lock").exists())
        self.assertEqual((self.backups / self.r["transaction"] / "original.m4a").read_bytes(), b"Original fixture")
        self.assertEqual((self.music / (".primuse-" + self.r["transaction"] + ".pending")).read_bytes(), b"Original fixture")
        self.target.write_bytes(b"Original fixture")
        self.r["transaction"] = "b"*32
        self.assertFalse(writer.transaction(self.r, Simulated()).get("saved"))

    @unittest.skipIf(os.name == "nt", "Simulated non-native rename under a Python handle")
    def test_post_save_permission_failure_retains_evidence(self):
        class ChangedPermissions(Simulated):
            def exchange(self, target, stage, displaced):
                super().exchange(target, stage, displaced)
                self.changed = True

            def descriptor(self, path):
                return b"changed" if getattr(self, "changed", False) else b"permissions"

        result = writer.transaction(self.r, ChangedPermissions())
        self.assertTrue(result.get("uncertain"), result)
        self.assertEqual(result["phase"], "verify-permissions")
        self.assertEqual(result["detail"], "Saved security descriptor differs.")
        self.assertTrue((self.backups / ".primuse-windows-write.lock").exists())
        self.assertEqual(self.target.read_bytes(), b"Edited fixture")
        self.assertEqual((self.backups / self.r["transaction"] / "original.m4a").read_bytes(), b"Original fixture")

    def test_backup_inside_music_rejected(self):
        self.r["backupRoot"] = str(self.music)
        with self.assertRaises(ValueError):
            writer.transaction(self.r, Simulated())
        self.assertEqual(self.target.read_bytes(), b"Original fixture")


if __name__ == "__main__":
    unittest.main()
