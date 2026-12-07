"""
Geocoding service for CivicLens using OpenStreetMap Nominatim.
Provides forward address search and reverse geocoding with a thread-safe
1-request/second rate limiter and an in-memory TTL cache.
"""

import json
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

NOMINATIM_BASE_URL = "https://nominatim.openstreetmap.org"
REQUEST_TIMEOUT_SECONDS = 6
MIN_REQUEST_INTERVAL_SECONDS = 1.05
CACHE_TTL_SECONDS = 900  # 15 minutes

_rate_lock = threading.Lock()
_last_request_ts = 0.0

_cache_lock = threading.Lock()
_cache: Dict[str, Tuple[float, Any]] = {}


def _get_user_agent() -> str:
    return os.environ.get("GEOCODER_USER_AGENT", "CivicLens/1.0")


def _get_cached(key: str) -> Optional[Any]:
    now = time.monotonic()
    with _cache_lock:
        entry = _cache.get(key)
        if not entry:
            return None
        expires_at, value = entry
        if now >= expires_at:
            del _cache[key]
            return None
        return value


def _set_cached(key: str, value: Any) -> None:
    expires_at = time.monotonic() + CACHE_TTL_SECONDS
    with _cache_lock:
        if len(_cache) > 512:
            _cache.clear()
        _cache[key] = (expires_at, value)


def clear_geocoding_cache() -> None:
    """Clear the in-memory geocoding cache (useful for testing)."""
    with _cache_lock:
        _cache.clear()


def _fetch_nominatim_json(endpoint: str, params: Dict[str, Any]) -> Any:
    """Execute a rate-limited GET request to OpenStreetMap Nominatim."""
    global _last_request_ts

    query_string = urllib.parse.urlencode(params)
    url = f"{NOMINATIM_BASE_URL}/{endpoint}?{query_string}"
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": _get_user_agent(),
            "Accept": "application/json",
        },
    )

    with _rate_lock:
        elapsed = time.monotonic() - _last_request_ts
        if elapsed < MIN_REQUEST_INTERVAL_SECONDS:
            time.sleep(MIN_REQUEST_INTERVAL_SECONDS - elapsed)
        _last_request_ts = time.monotonic()

    with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT_SECONDS) as resp:
        raw_body = resp.read().decode("utf-8")
        return json.loads(raw_body)


def format_nominatim_address(item: Dict[str, Any]) -> str:
    """Build a concise, readable location label from a Nominatim result object."""
    addr = item.get("address") or {}
    parts: List[str] = []

    primary_keys = ("road", "pedestrian", "footway", "amenity", "building", "neighbourhood", "suburb")
    for key in primary_keys:
        val = addr.get(key)
        if val and val not in parts:
            parts.append(val)
            if len(parts) >= 2:
                break

    city = addr.get("city") or addr.get("town") or addr.get("village") or addr.get("county")
    if city and city not in parts:
        parts.append(city)

    if parts:
        return ", ".join(parts)

    display_name = (item.get("display_name") or "").strip()
    if display_name:
        short_parts = [p.strip() for p in display_name.split(",") if p.strip()][:3]
        return ", ".join(short_parts)

    return ""


def search_address(query: str, limit: int = 5) -> Dict[str, Any]:
    """Search for matching geographic locations for a street/landmark query."""
    cleaned = (query or "").strip()
    if len(cleaned) < 2:
        raise ValueError("Search query must be at least 2 characters.")

    bounded_limit = max(1, min(int(limit), 10))
    cache_key = f"search:{cleaned.lower()}:{bounded_limit}"
    cached = _get_cached(cache_key)
    if cached is not None:
        return cached

    try:
        data = _fetch_nominatim_json(
            "search",
            {
                "q": cleaned,
                "format": "jsonv2",
                "addressdetails": 1,
                "limit": bounded_limit,
            },
        )
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        return {
            "query": cleaned,
            "results": [],
            "provider": "openstreetmap-nominatim",
            "unavailable": True,
            "error": f"Geocoding service temporarily unavailable: {exc}",
        }

    results: List[Dict[str, Any]] = []
    if isinstance(data, list):
        for item in data:
            try:
                lat = round(float(item["lat"]), 6)
                lng = round(float(item["lon"]), 6)
            except (KeyError, TypeError, ValueError):
                continue

            results.append(
                {
                    "label": format_nominatim_address(item) or item.get("display_name", ""),
                    "display_name": item.get("display_name", ""),
                    "latitude": lat,
                    "longitude": lng,
                }
            )

    payload = {
        "query": cleaned,
        "results": results,
        "provider": "openstreetmap-nominatim",
        "unavailable": False,
    }
    _set_cached(cache_key, payload)
    return payload


def reverse_geocode(latitude: float, longitude: float) -> Dict[str, Any]:
    """Resolve latitude and longitude into a human-readable street/area label."""
    if not (-90.0 <= latitude <= 90.0):
        raise ValueError("Latitude must be between -90 and 90.")
    if not (-180.0 <= longitude <= 180.0):
        raise ValueError("Longitude must be between -180 and 180.")

    lat_rounded = round(float(latitude), 5)
    lng_rounded = round(float(longitude), 5)
    cache_key = f"reverse:{lat_rounded}:{lng_rounded}"
    cached = _get_cached(cache_key)
    if cached is not None:
        return cached

    try:
        data = _fetch_nominatim_json(
            "reverse",
            {
                "lat": lat_rounded,
                "lon": lng_rounded,
                "format": "jsonv2",
                "addressdetails": 1,
            },
        )
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        return {
            "latitude": float(latitude),
            "longitude": float(longitude),
            "address": "",
            "display_name": "",
            "provider": "openstreetmap-nominatim",
            "unavailable": True,
            "error": f"Reverse geocoding temporarily unavailable: {exc}",
        }

    if not isinstance(data, dict) or data.get("error"):
        return {
            "latitude": float(latitude),
            "longitude": float(longitude),
            "address": "",
            "display_name": "",
            "provider": "openstreetmap-nominatim",
            "unavailable": False,
        }

    payload = {
        "latitude": float(latitude),
        "longitude": float(longitude),
        "address": format_nominatim_address(data),
        "display_name": data.get("display_name", ""),
        "provider": "openstreetmap-nominatim",
        "unavailable": False,
    }
    _set_cached(cache_key, payload)
    return payload
