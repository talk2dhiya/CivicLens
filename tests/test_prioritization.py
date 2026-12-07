"""
Unit and endpoint tests for explainable rule-based prioritization and manual overrides.
"""

from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException

import backend.database as database
from backend.database import create_report, get_user_by_email, init_db
from backend.main import (
    PriorityOverrideRequest,
    clear_report_priority_override_endpoint,
    get_reports,
    get_single_report,
    override_report_priority_endpoint,
    require_approved_authority_or_admin,
)
from backend.services.auth import seed_initial_admin
from backend.services.prioritization import compute_report_priority


@pytest.fixture(autouse=True)
def isolated_priority_db(tmp_path, monkeypatch):
    """Isolate prioritization tests to a temporary SQLite DB."""
    monkeypatch.setattr(database, "DB_PATH", str(tmp_path / "test_priority.db"))
    init_db()
    seed_initial_admin()


def test_rule_based_priority_scoring_and_caps():
    now = datetime(2026, 12, 6, 12, 0, tzinfo=timezone.utc)
    old_created = (now - timedelta(days=15)).isoformat()

    # Flooding (35) + hotspot (25) + 3 duplicates capped at (20) + 15 days capped at (20) = 100 (Critical)
    report_critical = {
        "id": 1,
        "category": "Flooding / Waterlogging",
        "status": "Pending",
        "created_at": old_created,
    }
    res_crit = compute_report_priority(
        report_critical,
        hotspot_report_ids={1},
        linked_duplicates_count=3,
        now_utc=now,
    )
    assert res_crit["priority"] == "Critical"
    assert res_crit["priority_score"] == 100
    assert res_crit["priority_source"] == "rule_based"
    assert len(res_crit["priority_factors"]) == 4

    # Garbage Overflow (20) + no hotspot (0) + 0 duplicates (0) + Resolved (0 age) = 20 (Low)
    report_low = {
        "id": 2,
        "category": "Garbage Overflow",
        "status": "Resolved",
        "created_at": old_created,
    }
    res_low = compute_report_priority(
        report_low,
        hotspot_report_ids=set(),
        linked_duplicates_count=0,
        now_utc=now,
    )
    assert res_low["priority"] == "Low"
    assert res_low["priority_score"] == 20


def test_manual_priority_override_and_revert():
    admin_user = get_user_by_email("admin@civiclens.local")
    rep = create_report(
        category="Broken Streetlights",
        description="Dark intersection near school",
        location_text="School Cross Road",
        latitude=12.915,
        longitude=79.131,
        image_path="/uploads/light.jpg",
    )

    # Short note must fail with 400
    with pytest.raises(HTTPException) as exc_short:
        override_report_priority_endpoint(
            report_id=rep["id"],
            payload=PriorityOverrideRequest(priority="Critical", note="ok"),
            current_user=admin_user,
        )
    assert exc_short.value.status_code == 400

    # Valid override succeeds and records audit history
    overridden = override_report_priority_endpoint(
        report_id=rep["id"],
        payload=PriorityOverrideRequest(
            priority="Critical",
            note="School zone safety hazard verified on site.",
        ),
        current_user=admin_user,
    )
    assert overridden["priority"] == "Critical"
    assert overridden["priority_source"] == "manual_override"
    assert "School zone safety hazard" in overridden["history"][-1]["note"]

    # Revert back to rule-based
    reverted = clear_report_priority_override_endpoint(
        report_id=rep["id"],
        current_user=admin_user,
    )
    assert reverted["priority_source"] == "rule_based"
    assert reverted["priority"] == "Low"


def test_get_reports_priority_filter_and_sorting():
    r_flood = create_report(
        category="Flooding / Waterlogging",
        description="Waterlogged junction",
        location_text="Junction A",
        latitude=12.91,
        longitude=79.13,
        image_path="/uploads/flood.jpg",
    )
    r_garbage = create_report(
        category="Garbage Overflow",
        description="Bin full",
        location_text="Lane B",
        latitude=12.95,
        longitude=79.15,
        image_path="/uploads/garbage.jpg",
    )

    single = get_single_report(r_flood["id"])
    assert single["priority"] == "Medium"
    assert single["priority_score"] == 35

    sorted_res = get_reports(sort_by="priority")
    ids = [r["id"] for r in sorted_res["reports"]]
    assert ids.index(r_flood["id"]) < ids.index(r_garbage["id"])

    filtered = get_reports(priority="Medium")
    assert all(r["priority"] == "Medium" for r in filtered["reports"])


def test_priority_override_rejects_citizens():
    citizen_user = {"id": 42, "role": "citizen", "account_status": "active"}
    with pytest.raises(HTTPException) as exc:
        require_approved_authority_or_admin(current_user=citizen_user)
    assert exc.value.status_code == 403
