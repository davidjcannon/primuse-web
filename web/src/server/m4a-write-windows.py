# SPDX-License-Identifier: AGPL-3.0-only
"""Opt-in Windows transaction using the OS SMB client and ReplaceFileW.

Only trusted, administrator-configured directories are supported. No in-place
writes or fallback delete/rename sequence. An ambiguous replacement is retained
for operator recovery, and further writes are blocked by the backup-root lock.
"""
import ctypes
import hashlib
import json
import os
import stat
import sys
import time
from contextlib import contextmanager
from pathlib import Path

MAX = 128 * 1024 * 1024
REPARSE = 0x400


def require(condition, message):
    if not condition:
        raise ValueError(message)


def canonical(path, directory=False):
    require(os.path.isabs(path) and os.path.normpath(path) == path,
            "Use an absolute normalized Windows path.")
    require(os.path.normcase(os.path.realpath(path, strict=True)) == os.path.normcase(path),
            "Path resolves to a different location; use the canonical share path.")
    for item in [Path(path), *Path(path).parents]:
        info = os.lstat(item)
        require(not getattr(info, "st_file_attributes", 0) & REPARSE,
                "Reparse points are not supported for saving.")
    info = os.lstat(path)
    require(stat.S_ISDIR(info.st_mode) if directory else
            stat.S_ISREG(info.st_mode) and info.st_nlink == 1,
            "Expected a real directory or single-link regular file.")
    return info


def fingerprint(file):
    file.seek(0)
    digest = hashlib.sha256()
    count = 0
    while chunk := file.read(1024 * 1024):
        count += len(chunk)
        require(count <= MAX, "File exceeds write size limit.")
        digest.update(chunk)
    return digest.hexdigest()


def digest(path):
    with open(path, "rb") as file:
        return fingerprint(file)


def copy(source, destination):
    source.seek(0)
    count = 0
    with open(destination, "xb") as file:
        while chunk := source.read(1024 * 1024):
            count += len(chunk)
            require(count <= MAX, "File exceeds write size limit.")
            file.write(chunk)
        file.flush()
        os.fsync(file.fileno())


def record(path, data):
    with open(path, "x", encoding="utf-8") as file:
        json.dump(data, file, ensure_ascii=True)
        file.flush()
        os.fsync(file.fileno())


def identity(info):
    return (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns)


class Windows:
    def __init__(self):
        import msvcrt
        from ctypes import wintypes as w
        self.msvcrt = msvcrt
        self.kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        self.advapi = ctypes.WinDLL("advapi32", use_last_error=True)
        self.create = self.kernel.CreateFileW
        self.create.argtypes = [w.LPCWSTR, w.DWORD, w.DWORD, w.LPVOID, w.DWORD, w.DWORD, w.HANDLE]
        self.create.restype = w.HANDLE
        self.close = self.kernel.CloseHandle
        self.close.argtypes = [w.HANDLE]
        self.close.restype = w.BOOL
        self.replace = self.kernel.ReplaceFileW
        self.replace.argtypes = [w.LPCWSTR, w.LPCWSTR, w.LPCWSTR, w.DWORD, w.LPVOID, w.LPVOID]
        self.replace.restype = w.BOOL
        self.security = self.advapi.GetFileSecurityW
        self.security.argtypes = [w.LPCWSTR, w.DWORD, w.LPVOID, w.DWORD, ctypes.POINTER(w.DWORD)]
        self.security.restype = w.BOOL

    @contextmanager
    def locked(self, path):
        # Share reads and deletion (required by ReplaceFile), but deny new
        # write handles. Existing incompatible writers cause a refusal.
        handle = self.create(path, 0x80000000, 5, None, 3, 0x00200000, None)
        if handle == ctypes.c_void_p(-1).value:
            raise ctypes.WinError(ctypes.get_last_error())
        try:
            fd = self.msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY)
        except BaseException:
            self.close(handle)
            raise
        with os.fdopen(fd, "rb") as file:
            yield file

    def descriptor(self, path):
        # Owner/group/DACL, no SACL privilege needed. Fail closed if the
        # server cannot report the security descriptor.
        count = ctypes.c_ulong()
        self.security(path, 7, None, 0, ctypes.byref(count))
        require(0 < count.value <= 65536, "Could not read file permissions.")
        buffer = ctypes.create_string_buffer(count.value)
        require(self.security(path, 7, buffer, len(buffer), ctypes.byref(count)),
                "Could not read file permissions.")
        return bytes(buffer.raw[:count.value])

    def exchange(self, target, stage, displaced):
        # Zero flags: never ignore ACL merge or metadata merge errors.
        if not self.replace(target, stage, displaced, 0, None, None):
            raise ctypes.WinError(ctypes.get_last_error())


def transaction(r, platform):
    target, root, backups = (r[k] for k in ("target", "musicRoot", "backupRoot"))
    tx = r["transaction"]
    require(len(tx) == 32 and all(c in "0123456789abcdef" for c in tx), "Invalid transaction.")
    parent = os.path.dirname(target)
    canonical(root, True)
    canonical(parent, True)
    canonical(backups, True)
    root_key, backup_key, target_key = map(os.path.normcase, (root, backups, target))
    require(os.path.commonpath([root_key, target_key]) == root_key and root_key != target_key,
            "Target is outside the music root.")
    try:
        inside = os.path.commonpath([root_key, backup_key]) == root_key
    except ValueError:
        inside = False
    require(not inside, "Backup root must be outside the music library.")
    require(r["revision"] != r["proposalRevision"], "No byte changes to save.")
    # Samba may mark dot-prefixed files hidden, and ReplaceFileW can
    # carry that flag onto the real track. Use a non-audio, non-dot stage.
    stage = os.path.join(parent, "primuse-" + tx + ".stage")
    displaced = os.path.join(parent, ".primuse-" + tx + ".pending")
    folder = os.path.join(backups, tx)
    lock = os.path.join(backups, ".primuse-windows-write.lock")
    locked = False
    attempted = False
    phase = "acquire-lock"
    try:
        # Exclusive creation also blocks other app instances using this root.
        # Do not remove a lock left behind by a crash automatically.
        with open(lock, "x", encoding="utf-8") as file:
            locked = True
            file.write(tx)
            file.flush()
            os.fsync(file.fileno())
        phase = "validate-source"
        before = canonical(target)
        # Windows Python and Node report different inode/ctime conventions.
        # Check source size and hash, then use native Python identity throughout.
        require(before.st_size == int(r["identity"][2]), "Source size changed.")
        with platform.locked(target) as original:
            require(before.st_ino != 0 and identity(os.fstat(original.fileno())) == identity(before)
                    and fingerprint(original) == r["revision"],
                    "Source changed; reload and preview again.")
            phase = "create-verified-backup"
            security = platform.descriptor(target)
            attributes = getattr(before, "st_file_attributes", 0) & ~0xA0
            # Never publish a stage before the exact backup has been verified.
            os.mkdir(folder)
            backup = os.path.join(folder, "original.m4a")
            copy(original, backup)
            require(digest(backup) == r["revision"], "Backup verification failed.")
            record(os.path.join(folder, "prepared.json"), {
                "transaction": tx, "target": target, "songId": r["songId"],
                "originalSHA256": r["revision"], "proposedSHA256": r["proposalRevision"],
                "stage": os.path.basename(stage), "displaced": os.path.basename(displaced),
                "mtimeNs": before.st_mtime_ns,
                "originalAttributes": getattr(before, "st_file_attributes", 0),
            })
            phase = "stage-proposal"
            with open(r["proposal"], "rb") as proposal:
                require(fingerprint(proposal) == r["proposalRevision"], "Verified proposal changed.")
                copy(proposal, stage)
            os.utime(stage, ns=(before.st_atime_ns, max(time.time_ns(), before.st_mtime_ns + 2_000_000_000)))
            require(digest(stage) == r["proposalRevision"], "Staged file verification failed.")
            canonical(parent, True)
            require(identity(canonical(target)) == identity(before)
                    and fingerprint(original) == r["revision"]
                    and platform.descriptor(target) == security,
                    "Source changed before save.")
            require(not os.path.lexists(displaced), "Displaced file already exists.")
            # Once this call begins, even an error can mean a partial replacement.
            # Keep everything and block another save until the operator reviews it.
            attempted = True
            phase = "ReplaceFileW"
            platform.exchange(target, stage, displaced)
            phase = "verify-displaced-original"
            require(digest(displaced) == r["revision"], "Displaced original hash differs.")
            phase = "verify-saved-content"
            require(digest(target) == r["proposalRevision"], "Saved file hash differs.")
            phase = "verify-permissions"
            require(platform.descriptor(target) == security, "Saved security descriptor differs.")
            phase = "verify-attributes"
            saved_attributes = getattr(os.lstat(target), "st_file_attributes", 0) & ~0xA0
            require(saved_attributes == attributes,
                    f"Saved file attributes differ: expected {attributes:#x}, observed {saved_attributes:#x}.")
            # Ensure a newer modification timestamp so a normal scan notices it.
            phase = "verify-modification-time"
            require(os.stat(target).st_mtime_ns > before.st_mtime_ns,
                    "Saved modification time is not newer; review before rescanning.")
            phase = "write-commit-journal"
            record(os.path.join(folder, "committed.json"),
                   {"transaction": tx, "savedSHA256": r["proposalRevision"]})
        os.unlink(lock)
        return {"saved": True, "transaction": tx, "revision": r["proposalRevision"]}
    except Exception as error:
        if attempted:
            detail = str(error) if isinstance(error, ValueError) else (getattr(error, "strerror", None) or type(error).__name__)
            return {"error": "Save outcome is uncertain. Preserve the backup, journal and adjacent files.",
                    "uncertain": True, "transaction": tx, "phase": phase,
                    "winerror": getattr(error, "winerror", None), "detail": str(detail)[:180]}
        if locked:
            # Preserve any staged file and backup for inspection; original was
            # not replaced. If cleanup fails the lock continues to block saves.
            try:
                os.unlink(lock)
            except OSError:
                pass
        detail = str(error) if isinstance(error, ValueError) else (getattr(error, "strerror", None) or type(error).__name__)
        return {"error": "Write refused before replacement: " + str(detail)[:180],
                "transaction": tx, "phase": phase, "winerror": getattr(error, "winerror", None)}


if __name__ == "__main__":
    try:
        require(os.name == "nt", "Windows helper requires Windows.")
        raw = sys.stdin.buffer.read(32769)
        require(len(raw) <= 32768, "Request too large.")
        print(json.dumps(transaction(json.loads(raw), Windows())))
    except Exception:
        print(json.dumps({"error": "Windows write helper failed; review the backup journal before retrying.",
                          "uncertain": True}))
