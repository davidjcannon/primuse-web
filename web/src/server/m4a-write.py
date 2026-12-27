# SPDX-License-Identifier: AGPL-3.0-only
"""Explicit Linux-only write transaction. Never modify the original in place."""
import base64
import ctypes
import fcntl
import hashlib
import json
import os
import stat
import sys
import time

MAX = 128 * 1024 * 1024
LOCAL = {0xef53, 0x58465342, 0x9123683e, 0x794c7630}  # ext, XFS, Btrfs, overlay
libc = ctypes.CDLL(None, use_errno=True)
FLAGS = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK

def require(condition, message):
    if not condition:
        raise ValueError(message)

def directory(path):
    require(os.path.isabs(path) and os.path.normpath(path) == path, "Invalid directory configuration.")
    fd = os.open("/", FLAGS | os.O_DIRECTORY)
    try:
        for component in path.split("/")[1:]:
            if component:
                child = os.open(component, FLAGS | os.O_DIRECTORY, dir_fd=fd)
                os.close(fd)
                fd = child
        return fd
    except BaseException:
        os.close(fd)
        raise

def local(fd):
    # Linux statfs begins with a native long f_type; allocate ample aligned space.
    buffer = (ctypes.c_long * 128)()
    require(libc.fstatfs(fd, ctypes.byref(buffer)) == 0 and (buffer[0] & 0xffffffff) in LOCAL,
            "Writes require a supported local Linux filesystem; network shares are read-only.")

def fingerprint(fd):
    os.lseek(fd, 0, os.SEEK_SET)
    h = hashlib.sha256()
    count = 0
    while chunk := os.read(fd, 1024 * 1024):
        count += len(chunk)
        require(count <= MAX, "File exceeds write size limit.")
        h.update(chunk)
    return h.hexdigest()

def copy(source, dest):
    os.lseek(source, 0, os.SEEK_SET)
    count = 0
    while chunk := os.read(source, 1024 * 1024):
        count += len(chunk)
        require(count <= MAX, "File exceeds write size limit.")
        view = memoryview(chunk)
        while view:
            n = os.write(dest, view)
            require(n > 0, "Could not complete copy.")
            view = view[n:]
    os.fsync(dest)

def identity(s):
    return [str(v) for v in (s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns)]

def attrs(fd):
    return {name: os.getxattr(fd, name) for name in os.listxattr(fd)}

def openfile(parent, name):
    fd = os.open(name, FLAGS, dir_fd=parent)
    s = os.fstat(fd)
    if not stat.S_ISREG(s.st_mode) or s.st_nlink != 1:
        os.close(fd)
        raise ValueError("Not a regular single-link file.")
    return fd

def created(parent, name):
    return os.open(name, os.O_CREAT | os.O_EXCL | os.O_RDWR | os.O_NOFOLLOW, 0o600, dir_fd=parent)

def record(folder, name, data):
    fd = created(folder, name)
    try:
        with os.fdopen(fd, "w") as file:
            json.dump(data, file, ensure_ascii=True)
            file.flush()
            os.fsync(file.fileno())
        os.fsync(folder)
    except BaseException:
        raise

def transaction(r):
    target = r["target"]
    parent_path, filename = os.path.split(target)
    backup_path = r["backupRoot"]
    require(os.path.commonpath([r["musicRoot"], backup_path]) != r["musicRoot"], "Backup root must be outside the music library.")
    require(hasattr(libc, "renameat2"), "Atomic exchange is unavailable.")
    tx = r["transaction"]
    require(len(tx) == 32 and all(c in "0123456789abcdef" for c in tx), "Invalid transaction.")
    stage_name = ".primuse-" + tx + ".pending"
    opened = []
    def keep(fd):
        opened.append(fd)
        return fd
    exchanged = False
    stage_exists = False
    parent = None
    try:
        parent = keep(directory(parent_path))
        backups = keep(directory(backup_path))
        local(parent)
        local(backups)
        bstat = os.fstat(backups)
        require(bstat.st_uid == os.geteuid() and stat.S_IMODE(bstat.st_mode) == 0o700, "Backup root must be owned by the service with mode 0700.")
        original = keep(openfile(parent, filename))
        fcntl.flock(original, fcntl.LOCK_EX | fcntl.LOCK_NB)
        before = os.fstat(original)
        require(identity(before) == r["identity"] and fingerprint(original) == r["revision"], "Source changed; reload and preview again.")
        metadata = attrs(original)
        proposal = keep(os.open(r["proposal"], FLAGS))
        require(fingerprint(proposal) == r["proposalRevision"], "Verified proposal changed.")
        require(r["proposalRevision"] != r["revision"], "No byte changes to save.")
        os.mkdir(tx, mode=0o700, dir_fd=backups)
        os.fsync(backups)
        folder = keep(os.open(tx, FLAGS | os.O_DIRECTORY, dir_fd=backups))
        backup = keep(created(folder, "original.m4a"))
        copy(original, backup)
        require(fingerprint(backup) == r["revision"], "Backup verification failed.")
        journal = {
            "transaction": tx, "target": target, "songId": r["songId"], "originalSHA256": r["revision"],
            "proposedSHA256": r["proposalRevision"], "stage": stage_name, "mode": stat.S_IMODE(before.st_mode),
            "uid": before.st_uid, "gid": before.st_gid, "mtimeNs": before.st_mtime_ns, "atimeNs": before.st_atime_ns,
            "xattrs": {k: base64.b64encode(v).decode("ascii") for k, v in metadata.items()}
        }
        record(folder, "prepared.json", journal)
        stage = keep(created(parent, stage_name))
        stage_exists = True
        copy(proposal, stage)
        require(fingerprint(stage) == r["proposalRevision"], "Staged file verification failed.")
        # Do not silently drop ownership, modes, ACLs or extended attributes.
        current = os.fstat(stage)
        if (current.st_uid, current.st_gid) != (before.st_uid, before.st_gid):
            os.fchown(stage, before.st_uid, before.st_gid)
        os.fchmod(stage, stat.S_IMODE(before.st_mode))
        for key in attrs(stage).keys() - metadata.keys():
            os.removexattr(stage, key)
        for key, value in metadata.items():
            if attrs(stage).get(key) != value:
                os.setxattr(stage, key, value)
        os.utime(stage, ns=(before.st_atime_ns, max(time.time_ns(), before.st_mtime_ns + 1_000_000_000)))
        os.fsync(stage)
        staged = os.fstat(stage)
        require((staged.st_uid, staged.st_gid, stat.S_IMODE(staged.st_mode)) ==
                (before.st_uid, before.st_gid, stat.S_IMODE(before.st_mode))
                and attrs(stage) == metadata, "File attributes could not be preserved.")
        os.fsync(parent)
        # Recheck source content, identity and directory entry immediately before exchange.
        require(fingerprint(original) == r["revision"] and identity(os.fstat(original)) == r["identity"]
                and identity(os.stat(filename, dir_fd=parent, follow_symlinks=False)) == r["identity"],
                "Source changed before save.")
        require(identity(os.stat(stage_name, dir_fd=parent, follow_symlinks=False)) == identity(os.fstat(stage)),
                "Staged file changed before save.")
        require(os.path.realpath(parent_path) == parent_path and os.stat(parent_path).st_ino == os.fstat(parent).st_ino
                and os.stat(parent_path).st_dev == os.fstat(parent).st_dev, "Music directory changed.")
        # Unlike rename-over, exchange keeps the previous directory entry recoverable.
        # No unsafe fallback on unsupported mounts.
        if libc.renameat2(parent, os.fsencode(stage_name), parent, os.fsencode(filename), 2) != 0:
            raise ValueError("Atomic exchange failed; no in-place write attempted.")
        exchanged = True
        os.fsync(parent)
        displaced = keep(openfile(parent, stage_name))
        saved = keep(openfile(parent, filename))
        require(os.fstat(displaced).st_ino == before.st_ino and fingerprint(displaced) == r["revision"]
                and os.fstat(saved).st_ino == staged.st_ino and fingerprint(saved) == r["proposalRevision"]
                and attrs(saved) == metadata, "Post-save verification failed; both files retained.")
        record(folder, "committed.json", {"transaction":tx,"savedSHA256":r["proposalRevision"]})
        # Retain the displaced original until an operator reviews the journal. This
        # also preserves a concurrent writer's open inode (never auto-delete it).
        return {"saved": True, "transaction": tx, "revision": r["proposalRevision"]}
    except Exception as error:
        if exchanged:
            return {"error": "Save outcome needs review. Both files and the backup are retained.", "uncertain": True, "transaction": tx}
        # Clean up only our exclusive staging file, if it is still ours.
        if stage_exists and parent is not None:
            try:
                if os.stat(stage_name, dir_fd=parent, follow_symlinks=False).st_ino == os.fstat(stage).st_ino:
                    os.unlink(stage_name, dir_fd=parent)
                    os.fsync(parent)
            except OSError:
                pass
        return {"error": str(error) if isinstance(error, ValueError) else "Write refused: backup, staging, permissions or file lock unavailable.", "transaction":tx}
    finally:
        for descriptor in reversed(opened):
            os.close(descriptor)

if __name__ == "__main__":
    try:
        raw = sys.stdin.buffer.read(32769)
        require(len(raw) <= 32768, "Request too large.")
        print(json.dumps(transaction(json.loads(raw))))
    except Exception:
        print(json.dumps({"error":"Write helper failed; review backup journal before retrying.", "uncertain":True}))
