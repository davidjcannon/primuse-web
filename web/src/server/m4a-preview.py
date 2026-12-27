# SPDX-License-Identifier: AGPL-3.0-only
"""Read and verify M4A tag proposals on temporary copies only."""
import hashlib
import json
import os
import struct
import sys

from mutagen.mp4 import MP4

MAX_SOURCE = 128 * 1024 * 1024
KEYS = {"title": "\xa9nam", "artist": "\xa9ART", "album": "\xa9alb", "albumArtist": "aART", "date": "\xa9day", "comment": "\xa9cmt", "genres": "\xa9gen"}


class PreviewError(Exception):
    pass


def require(ok, message):
    if not ok:
        raise PreviewError(message)


def readable_tags(audio):
    tags = audio.tags or {}
    result = {}
    for field, key in KEYS.items():
        value = tags.get(key, [])
        require(isinstance(value, list) and len(value) <= 64, "Unsupported embedded tag data.")
        require(all(isinstance(v, str) and len(v) <= 2048 for v in value), "Unsupported embedded tag data.")
        result[field] = list(value)
    return result


def mdat_hash(path):
    """Hash top-level media data boxes without decoding or changing audio."""
    digest = hashlib.sha256()
    size = os.path.getsize(path)
    boxes = 0
    with open(path, "rb") as file:
        while file.tell() < size:
            start = file.tell()
            head = file.read(8)
            require(len(head) == 8, "Invalid MP4 box.")
            length, kind = struct.unpack(">I4s", head)
            header = 8
            if length == 1:
                ext = file.read(8)
                require(len(ext) == 8, "Invalid extended MP4 box.")
                length = struct.unpack(">Q", ext)[0]
                header = 16
            elif length == 0:
                length = size - start
            require(length >= header and start + length <= size, "Invalid MP4 box length.")
            if kind == b"mdat":
                boxes += 1
                remaining = length - header
                digest.update(struct.pack(">Q", remaining))
                while remaining:
                    chunk = file.read(min(remaining, 1024 * 1024))
                    require(bool(chunk), "Truncated media data.")
                    digest.update(chunk)
                    remaining -= len(chunk)
            else:
                file.seek(start + length)
    require(boxes > 0, "No MP4 media data.")
    return boxes, digest.hexdigest()


def preserve_value(value):
    # Cover and freeform values have extra format attributes.
    if isinstance(value, bytes):
        return (type(value).__name__, bytes(value), getattr(value, "imageformat", None), getattr(value, "dataformat", None))
    if isinstance(value, (tuple, list)):
        return tuple(preserve_value(v) for v in value)
    return value


def untouched(tags, changed):
    return {key: preserve_value(value) for key, value in (tags or {}).items() if key not in changed}


def inspect(request):
    # The Node backend supplies ONLY a disposable local file, never the mapped
    # original. Hash it before parsing to verify the exact copied bytes.
    temp = request["path"]
    source_size = os.path.getsize(temp)
    require(0 < source_size <= MAX_SOURCE, "File exceeds the metadata preview size limit.")
    fingerprint = hashlib.sha256()
    with open(temp, "rb") as source:
        while chunk := source.read(1024 * 1024):
            fingerprint.update(chunk)
    require(fingerprint.hexdigest() == request["sourceRevision"], "Temporary copy changed.")
    audio = MP4(temp)
    initial = readable_tags(audio)
    catalog = request["catalog"]
    # A size/path match alone is insufficient. Require exact normalized
    # title and artist (without treating partial or missing matches as valid).
    def normalized(value):
        return value.strip().casefold()
    for field in ("title", "artist"):
        require(isinstance(catalog.get(field), str) and bool(catalog[field].strip()) and any(normalized(v) == normalized(catalog[field]) for v in initial[field]), "Embedded title or artist differs from Navidrome. Rescan and verify identity.")
    if catalog.get("album"):
        require(isinstance(catalog["album"], str) and any(normalized(v) == normalized(catalog["album"]) for v in initial["album"]), "Embedded album differs from Navidrome. Rescan and verify identity.")
    revision = fingerprint.hexdigest()
    result = {"revision": revision, "before": initial, "after": initial, "sourceSize": source_size, "proposalSize": source_size, "verified": False}
    changes = request.get("changes")
    if changes is None:
        return result
    require(request.get("revision") == revision, "File changed since tags were loaded. Reload before previewing.")
    changed = {KEYS[field] for field in changes}
    retained = untouched(audio.tags, changed)
    media = mdat_hash(temp)
    if audio.tags is None:
        audio.add_tags()
    for field, values in changes.items():
        key = KEYS[field]
        if values:
            audio.tags[key] = values
        else:
            audio.tags.pop(key, None)
    audio.save()
    reread = MP4(temp)
    proposed = readable_tags(reread)
    require(all(proposed[field] == values for field, values in changes.items()), "Proposed tags could not be verified.")
    require(untouched(reread.tags, changed) == retained, "Unrelated tags changed; proposal rejected.")
    require(mdat_hash(temp) == media, "Media data changed; proposal rejected.")
    return {**result, "after": proposed, "proposalSize": os.path.getsize(temp), "verified": True}

if __name__ == "__main__":
    try:
        raw = sys.stdin.buffer.read(32769)
        require(len(raw) <= 32768, "Metadata preview request too large.")
        print(json.dumps(inspect(json.loads(raw)), ensure_ascii=True))
    except PreviewError as error:
        print(json.dumps({"error": str(error)}))
        sys.exit(1)
    except Exception:
        print(json.dumps({"error": "Unable to read or verify M4A metadata."}))
        sys.exit(1)
