"""
Explainable rule-based prioritization service for CivicLens.
Computes a transparent 0-100 triage score and tier (Critical, High, Medium, Low)
from documented civic factors, kept strictly separate from ML model confidence.
"""

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set

ALLOWED_PRIORITIES = ["Critical", "High", "Medium", "Low"]

CATEGORY_BASELINES = {
    "Flooding / Waterlogging": 35,
    "Water Leakage": 30,
    "Road Damage / Potholes": 25,
    "Broken Streetlights": 20,
    "Garbage Overflow": 20,
}

OPEN_STATUSES = {"Pending", "Acknowledged", "In Progress"}

PRIORITY_DISCLAIMER = (
    "Priority is a transparent rule-based triage aid derived from category, "
    "hotspot density, corroborated duplicates, and open duration — not an objective "
    "measurement of ground-truth danger."
)


def _score_to_tier(score: int) -> str:
    if score >= 75:
        return "Critical"
    if score >= 55:
        return "High"
    if score >= 35:
        return "Medium"
    return "Low"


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


def compute_report_priority(
    report: Dict[str, Any],
    hotspot_report_ids: Optional[Set[int]] = None,
    linked_duplicates_count: Optional[int] = None,
    now_utc: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Compute transparent rule-based priority and factor breakdown for a single report.
    Respects manual authority overrides if priority_override_at is set.
    """
    hotspot_ids = hotspot_report_ids or set()
    dup_count = (
        linked_duplicates_count
        if linked_duplicates_count is not None
        else int(report.get("linked_duplicates_count") or 0)
    )
    current_time = now_utc or datetime.now(timezone.utc)

    factors: List[Dict[str, Any]] = []

    # 1. Category baseline (0-35)
    cat = report.get("category") or ""
    cat_pts = CATEGORY_BASELINES.get(cat, 20)
    factors.append(
        {
            "label": "Category Baseline",
            "points": cat_pts,
            "detail": f"{cat or 'General'} baseline weight",
        }
    )

    # 2. DBSCAN hotspot cluster membership (0 or +25)
    is_hotspot = report.get("id") in hotspot_ids
    hotspot_pts = 25 if is_hotspot else 0
    factors.append(
        {
            "label": "Hotspot Cluster",
            "points": hotspot_pts,
            "detail": "Inside active spatial hotspot cluster" if is_hotspot else "Not in an active cluster",
        }
    )

    # 3. Community corroboration via linked duplicates (0 to +20)
    dup_pts = min(20, max(0, dup_count) * 10)
    factors.append(
        {
            "label": "Corroborating Duplicates",
            "points": dup_pts,
            "detail": (
                f"{dup_count} linked duplicate report(s)"
                if dup_count > 0
                else "No linked duplicate reports"
            ),
        }
    )

    # 4. Unresolved age (0 to +20)
    status = report.get("status") or "Pending"
    created_dt = _parse_iso_utc(report.get("created_at"))
    age_days = 0
    age_pts = 0
    if status in OPEN_STATUSES and created_dt is not None:
        age_days = max(0, int((current_time - created_dt).total_seconds() // 86400))
        age_pts = min(20, age_days * 2)

    factors.append(
        {
            "label": "Unresolved Duration",
            "points": age_pts,
            "detail": (
                f"Open for {age_days} day(s)"
                if status in OPEN_STATUSES
                else f"Closed ({status}); no age escalation"
            ),
        }
    )

    total_score = min(100, cat_pts + hotspot_pts + dup_pts + age_pts)
    rule_tier = _score_to_tier(total_score)

    has_manual_override = bool(report.get("priority_override_at") and report.get("priority") in ALLOWED_PRIORITIES)
    effective_tier = report["priority"] if has_manual_override else rule_tier
    source = "manual_override" if has_manual_override else "rule_based"

    return {
        "priority": effective_tier,
        "priority_score": total_score,
        "priority_source": source,
        "priority_factors": factors,
        "priority_disclaimer": PRIORITY_DISCLAIMER,
        "priority_override_note": report.get("priority_override_note"),
        "priority_override_by": report.get("priority_override_by"),
        "priority_override_at": report.get("priority_override_at"),
    }


def enrich_reports_with_priority(
    reports: List[Dict[str, Any]],
    hotspot_report_ids: Optional[Set[int]] = None,
    linked_counts_map: Optional[Dict[int, int]] = None,
) -> List[Dict[str, Any]]:
    """Attach computed priority metadata to a list of report dictionaries."""
    counts = linked_counts_map or {}
    now_utc = datetime.now(timezone.utc)
    enriched: List[Dict[str, Any]] = []
    for rep in reports:
        rep_copy = dict(rep)
        rep_id = rep_copy.get("id")
        dup_count = counts.get(rep_id, rep_copy.get("linked_duplicates_count", 0))
        rep_copy["linked_duplicates_count"] = dup_count
        rep_copy.update(
            compute_report_priority(
                rep_copy,
                hotspot_report_ids=hotspot_report_ids,
                linked_duplicates_count=dup_count,
                now_utc=now_utc,
            )
        )
        enriched.append(rep_copy)
    return enriched
