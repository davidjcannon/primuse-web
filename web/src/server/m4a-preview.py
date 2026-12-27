# SPDX-License-Identifier: AGPL-3.0-only
"""Read and verify M4A tag proposals on temporary copies only."""
import hashlib
import json
import os
import re
import struct
import sys

from mutagen.mp4 import MP4, MP4FreeForm, AtomDataType

MAX_SOURCE = 128 * 1024 * 1024
KEYS = {"title": "\xa9nam", "artist": "\xa9ART", "album": "\xa9alb", "albumArtist": "aART", "date": "\xa9day", "comment": "\xa9cmt", "genres": "\xa9gen", "composer": "\xa9wrt", "grouping": "\xa9grp", "copyright": "cprt", "trackNumber": "trkn", "discNumber": "disk", "bpm": "tmpo"}


class PreviewError(Exception):
    pass


def require(ok, message):
    if not ok:
        raise PreviewError(message)


NUMERIC = {"trackNumber", "discNumber", "bpm"}
CUSTOM_PREFIX = "----:com.apple.iTunes:"
RESERVED = {"TITLE","ARTIST","ALBUM","ALBUMARTIST","DATE","YEAR","COMMENT","GENRE","GENRES","COMPOSER","GROUPING","COPYRIGHT","TRACK","TRACKNUMBER","TRACKTOTAL","TOTALTRACKS","DISC","DISCNUMBER","DISCTOTAL","TOTALDISCS","BPM","LYRICS","ARTWORK","COVER","COVERART"}


def canonical_name(name):
    if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z][A-Za-z0-9 _.-]{0,63}", name) or name != name.strip():
        return None
    canonical = name.upper()
    alias = re.sub(r"[ _.-]", "", canonical)
    return None if alias in RESERVED or alias.startswith("ITUN") else canonical


def readable_tags(audio):
    tags = audio.tags or {}
    result = {}
    for field, key in KEYS.items():
        value = tags.get(key, [])
        require(isinstance(value, list) and len(value) <= 64, "Unsupported embedded tag data.")
        if field in ("trackNumber", "discNumber"):
            require(len(value) <= 1 and all(isinstance(v, tuple) and len(v) == 2 and all(isinstance(n, int) and 0 <= n <= 65535 for n in v) for v in value), "Unsupported track/disc data.")
            result[field] = [f"{v[0]}/{v[1]}" if v[1] else str(v[0]) for v in value]
        elif field == "bpm":
            require(len(value) <= 1 and all(isinstance(v, int) and 0 <= v <= 65535 for v in value), "Unsupported BPM data.")
            result[field] = [str(v) for v in value]
        else:
            require(all(isinstance(v, str) and len(v) <= 2048 for v in value), "Unsupported embedded tag data.")
            result[field] = list(value)
    return result


def custom_groups(tags):
    groups = {}
    for key in tags or {}:
        if key.startswith(CUSTOM_PREFIX):
            name = canonical_name(key[len(CUSTOM_PREFIX):])
            if name:
                groups.setdefault(name, []).append(key)
    return groups


def custom_values(value):
    if not isinstance(value, list) or len(value) > 32:
        return None
    result = []
    for item in value:
        if not isinstance(item, MP4FreeForm) or item.dataformat != AtomDataType.UTF8 or item.version != 0:
            return None
        try:
            text = bytes(item).decode("utf-8")
        except UnicodeDecodeError:
            return None
        if not text.strip() or len(text) > 512 or any(ord(c) < 32 or ord(c) == 127 for c in text):
            return None
        result.append(text)
    return result


def readable_custom(audio):
    tags = audio.tags or {}
    groups = custom_groups(tags)
    result = []
    for name, keys in sorted(groups.items()):
        if len(keys) != 1:
            continue
        values = custom_values(tags[keys[0]])
        if values is not None and len(result) < 64:
            result.append({"name": name, "values": values})
    # Count only eligible-name freeform fields that are hidden due to format,
    # ambiguity or limits. Reserved/system tags always remain untouched.
    return result, len(groups) - len(result)


def resolve_custom(audio, edits):
    groups = custom_groups(audio.tags)
    resolved = {}
    seen = set()
    for edit in edits:
        name = canonical_name(edit["name"])
        require(name is not None and name == edit["name"] and name not in seen, "Invalid custom tag name.")
        seen.add(name)
        keys = groups.get(name, [])
        require(len(keys) <= 1, "Custom tag has ambiguous existing spelling.")
        key = keys[0] if keys else CUSTOM_PREFIX + name
        if keys:
            require(custom_values(audio.tags[key]) is not None, "Existing custom tag is not editable text.")
        resolved[key] = edit["values"]
    return resolved


def native_value(field, values):
    if field in ("trackNumber", "discNumber"):
        number, _, total = values[0].partition("/")
        return [(int(number), int(total or "0"))]
    if field == "bpm":
        return [int(values[0])]
    return values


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
        return (type(value).__name__, bytes(value), getattr(value, "imageformat", None), getattr(value, "dataformat", None), getattr(value, "version", None))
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
    initial_custom, omitted = readable_custom(audio)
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
    result = {"revision": revision, "before": initial, "after": initial, "sourceSize": source_size, "proposalSize": source_size, "verified": False, "beforeCustom": initial_custom, "afterCustom": initial_custom, "customOmitted": omitted}
    changes = request.get("changes")
    if changes is None:
        return result
    require(request.get("revision") == revision, "File changed since tags were loaded. Reload before previewing.")
    custom_edits = request.get("customChanges", [])
    resolved = resolve_custom(audio, custom_edits)
    changed = {KEYS[field] for field in changes} | set(resolved)
    retained = untouched(audio.tags, changed)
    media = mdat_hash(temp)
    if audio.tags is None:
        audio.add_tags()
    for field, values in changes.items():
        key = KEYS[field]
        if values:
            audio.tags[key] = native_value(field, values)
        else:
            audio.tags.pop(key, None)
    for key, values in resolved.items():
        if values:
            audio.tags[key] = [MP4FreeForm(value.encode("utf-8"), dataformat=AtomDataType.UTF8) for value in values]
        else:
            audio.tags.pop(key, None)
    audio.save()
    reread = MP4(temp)
    proposed = readable_tags(reread)
    proposed_custom, proposed_omitted = readable_custom(reread)
    verified_custom = {item["name"]: item["values"] for item in proposed_custom}
    require(all(verified_custom.get(edit["name"], []) == edit["values"] for edit in custom_edits), "Proposed custom tags could not be verified.")
    require(all(proposed[field] == values for field, values in changes.items()), "Proposed tags could not be verified.")
    require(untouched(reread.tags, changed) == retained, "Unrelated tags changed; proposal rejected.")
    require(mdat_hash(temp) == media, "Media data changed; proposal rejected.")
    return {**result, "after": proposed, "afterCustom": proposed_custom, "customOmitted": proposed_omitted, "proposalSize": os.path.getsize(temp), "verified": True}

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
