"""
Duplicate report suggestion service for CivicLens.
Detects potential duplicate civic reports using category matching,
Haversine spatial proximity, time window, and text similarity.
"""

import re
from datetime import datetime, timezone
from difflib import SequenceMatcher
from typing import Any, Dict, List, Optional, Set

from backend.services.hotspots import haversine_distance_meters

DEFAULT_MAX_DISTANCE_METERS = 150.0
DEFAULT_MAX_DAYS = 30
DEFAULT_MIN_TEXT_SIMILARITY_NO_GPS = 0.65


def _parse_iso_utc(value: Optional[str]) -> Optional[datetime]:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(value)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


def _tokenize(text: str) -> Set[str]:
    return set(re.findall(r"[a-z0-9]+", (text or "").lower()))


def compute_text_similarity(text_a: str, text_b: str) -> float:
    """Compute a [0.0, 1.0] similarity score combining token Jaccard and sequence ratio."""
    clean_a = " ".join((text_a or "").lower().split())
    clean_b = " ".join((text_b or "").lower().split())
    if not clean_a or not clean_b:
        return 0.0

    tokens_a = _tokenize(clean_a)
    tokens_b = _tokenize(clean_b)
    if not tokens_a or not tokens_b:
        return 0.0

    jaccard = len(tokens_a & tokens_b) / len(tokens_a | tokens_b)
    seq_ratio = SequenceMatcher(None, clean_a, clean_b).ratio()
    return round(0.5 * jaccard + 0.5 * seq_ratio, 4)


def _combined_report_text(report: Dict[str, Any]) -> str:
    loc = report.get("location_text") or ""
    desc = report.get("description") or ""
    return f"{loc} {desc}".strip()


def _report_text_similarity(report_a: Dict[str, Any], report_b: Dict[str, Any]) -> float:
    """
    Compute text similarity between two reports, taking the stronger of
    full-text (location + description) and location-only similarity so an
    empty optional description never masks an identical street/landmark.
    """
    combined_sim = compute_text_similarity(
        _combined_report_text(report_a),
        _combined_report_text(report_b),
    )
    loc_a = (report_a.get("location_text") or "").strip()
    loc_b = (report_b.get("location_text") or "").strip()
    if loc_a and loc_b:
        loc_sim = compute_text_similarity(loc_a, loc_b)
        return max(combined_sim, loc_sim)
    return combined_sim


def find_duplicate_candidates(
    target_report: Dict[str, Any],
    all_reports: List[Dict[str, Any]],
    dismissed_ids: Optional[List[int]] = None,
    max_distance_meters: float = DEFAULT_MAX_DISTANCE_METERS,
    max_days: int = DEFAULT_MAX_DAYS,
    min_text_similarity_no_gps: float = DEFAULT_MIN_TEXT_SIMILARITY_NO_GPS,
    limit: int = 5,
) -> List[Dict[str, Any]]:
    """
    Find ranked potential primary reports that target_report may duplicate.
    Preserves explainable reasons (distance_meters, text_similarity, days_apart).
    """
    target_id = target_report["id"]
    target_cat = target_report.get("category")
    target_lat = target_report.get("latitude")
    target_lng = target_report.get("longitude")
    target_has_gps = target_lat is not None and target_lng is not None
    target_dt = _parse_iso_utc(target_report.get("created_at"))
    dismissed_set = set(dismissed_ids or [])

    candidates: List[Dict[str, Any]] = []

    for cand in all_reports:
        cand_id = cand.get("id")
        if cand_id is None or cand_id == target_id:
            continue
        if cand_id in dismissed_set:
            continue
        if cand.get("duplicate_of_report_id") is not None:
            continue
        if cand.get("category") != target_cat:
            continue

        # Time window check
        cand_dt = _parse_iso_utc(cand.get("created_at"))
        days_apart = 0.0
        if target_dt and cand_dt:
            days_apart = abs((target_dt - cand_dt).total_seconds()) / 86400.0
            if days_apart > max_days:
                continue

        cand_lat = cand.get("latitude")
        cand_lng = cand.get("longitude")
        cand_has_gps = cand_lat is not None and cand_lng is not None

        distance_meters: Optional[float] = None
        reasons: List[str] = [f"Same category ({target_cat})"]

        if target_has_gps and cand_has_gps:
            distance_meters = round(
                haversine_distance_meters(
                    float(target_lat),
                    float(target_lng),
                    float(cand_lat),
                    float(cand_lng),
                ),
                1,
            )
            if distance_meters > max_distance_meters:
                continue

            text_sim = _report_text_similarity(target_report, cand)
            spatial_score = max(0.0, 1.0 - (distance_meters / max_distance_meters))
            combined_score = 0.6 * spatial_score + 0.4 * text_sim
            reasons.append(f"{distance_meters}m apart (within {int(max_distance_meters)}m)")
            if text_sim >= 0.25:
                reasons.append(f"{int(round(text_sim * 100))}% text similarity")
        else:
            text_sim = _report_text_similarity(target_report, cand)
            if text_sim < min_text_similarity_no_gps:
                continue
            combined_score = text_sim
            reasons.append(f"{int(round(text_sim * 100))}% text similarity (no GPS match)")

        if days_apart <= max_days:
            reasons.append(f"{int(round(days_apart))}d apart")

        candidates.append(
            {
                "primary_report_id": cand_id,
                "category": cand.get("category"),
                "status": cand.get("status"),
                "location_text": cand.get("location_text"),
                "created_at": cand.get("created_at"),
                "score": int(round(combined_score * 100)),
                "distance_meters": distance_meters,
                "text_similarity": int(round(text_sim * 100)),
                "days_apart": round(days_apart, 1),
                "reasons": reasons,
            }
        )

    candidates.sort(key=lambda item: (-item["score"], item["primary_report_id"]))
    return candidates[:limit]
