"""Read-only access to the school data the Next.js app writes.

The backend never writes: the authoritative store stays owned by the existing
application until the remaining modules are migrated, so running the Python
service can never corrupt or fork school records.
"""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path
from typing import Any

DEFAULT_STORE = Path(__file__).resolve().parents[2] / ".data" / "authoritative-store.json"

_lock = threading.Lock()
_cache: tuple[float, dict[str, Any]] | None = None


def store_path() -> Path:
    return Path(os.environ.get("SOMASCHOOL_STORE", DEFAULT_STORE))


def load_store() -> dict[str, Any] | None:
    """Parsed store, cached until the file's modification time changes."""
    global _cache
    path = store_path()
    try:
        mtime = path.stat().st_mtime
    except FileNotFoundError:
        return None
    with _lock:
        if _cache and _cache[0] == mtime:
            return _cache[1]
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None
        _cache = (mtime, data)
        return data


def school(school_id: str) -> dict[str, Any] | None:
    store = load_store()
    if not store:
        return None
    return (store.get("schools") or {}).get(school_id)


def schools() -> list[dict[str, Any]]:
    store = load_store()
    if not store:
        return []
    result = []
    for school_id, state in (store.get("schools") or {}).items():
        info = state.get("school") or {}
        result.append({"id": school_id, "name": info.get("name", "School"), "shortName": info.get("shortName")})
    return sorted(result, key=lambda item: item["name"].lower())
