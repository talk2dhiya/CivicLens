"""
Unit and endpoint tests for duplicate report detection, linking, dismissal, and unlinking.
"""

from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException

import backend.database as database
from backend.database import (
    create_report,
    create_user,
    get_report_by_id,
    get_user_by_email,
    init_db,
    list_reports,
    update_report_status,
)
from backend.main import (
    DuplicateDismissRequest,
    DuplicateLinkRequest,
    DuplicatePrecheckRequest,
    check_duplicates_precheck_endpoint,
    dismiss_duplicate_endpoint,
    get_dashboard_duplicate_suggestions_endpoint,
    get_duplicate_suggestions_endpoint,
    link_duplicate_endpoint,
    require_approved_authority_or_admin,
    unlink_duplicate_endpoint,
)
from backend.services.auth import seed_initial_admin
from backend.services.duplicates import find_duplicate_candidates


@pytest.fixture(autouse=True)
def isolated_test_db(tmp_path, monkeypatch):
    """Isolate duplicate tests to a temporary SQLite DB so live civiclens.db stays clean."""
    monkeypatch.setattr(database, "DB_PATH", str(tmp_path / "test_duplicates.db"))
    init_db()
    seed_initial_admin()


def test_find_duplicate_candidates_spatial_and_boundaries():
    now_iso = datetime.now(timezone.utc).isoformat()
    old_iso = (datetime.now(timezone.utc) - timedelta(days=45)).isoformat()

    target = {
        "id": 10,
        "category": "Road Damage / Potholes",
        "location_text": "Anna Salai near Market Gate",
        "description": "Deep pothole blocking left lane",
        "latitude": 12.9165,
        "longitude": 79.1325,
        "created_at": now_iso,
        "status": "Pending",
    }

    all_reports = [
        target,
        # ~40m away, same category -> should match
        {
            "id": 11,
            "category": "Road Damage / Potholes",
            "location_text": "Anna Salai Market Gate 2",
            "description": "Large pothole on left lane",
            "latitude": 12.9168,
            "longitude": 79.1326,
            "created_at": now_iso,
            "status": "In Progress",
            "duplicate_of_report_id": None,
        },
        # > 1km away -> should NOT match
        {
            "id": 12,
            "category": "Road Damage / Potholes",
            "location_text": "Katpadi Highway",
            "description": "Pothole",
            "latitude": 12.9698,
            "longitude": 79.1559,
            "created_at": now_iso,
            "status": "Pending",
            "duplicate_of_report_id": None,
        },
        # Different category nearby -> should NOT match
        {
            "id": 13,
            "category": "Water Leakage",
            "location_text": "Anna Salai Market Gate",
            "description": "Pipe leak",
            "latitude": 12.9166,
            "longitude": 79.1325,
            "created_at": now_iso,
            "status": "Pending",
            "duplicate_of_report_id": None,
        },
        # 45 days old -> outside 30-day window
        {
            "id": 14,
            "category": "Road Damage / Potholes",
            "location_text": "Anna Salai Market Gate",
            "description": "Old pothole",
            "latitude": 12.9165,
            "longitude": 79.1325,
            "created_at": old_iso,
            "status": "Resolved",
            "duplicate_of_report_id": None,
        },
    ]

    results = find_duplicate_candidates(target, all_reports)
    assert len(results) == 1
    assert results[0]["primary_report_id"] == 11
    assert results[0]["distance_meters"] is not None
    assert results[0]["distance_meters"] <= 150.0


def test_find_duplicate_candidates_no_gps_fallback():
    now_iso = datetime.now(timezone.utc).isoformat()
    target = {
        "id": 20,
        "category": "Water Leakage",
        "location_text": "Gandhi Nagar 3rd Cross Main Pipe",
        "description": "Broken water main flooding road",
        "latitude": None,
        "longitude": None,
        "created_at": now_iso,
    }
    all_reports = [
        target,
        {
            "id": 21,
            "category": "Water Leakage",
            "location_text": "Gandhi Nagar 3rd Cross Main Pipe",
            "description": "Broken water main flooding street",
            "latitude": None,
            "longitude": None,
            "created_at": now_iso,
            "duplicate_of_report_id": None,
        },
        {
            "id": 22,
            "category": "Water Leakage",
            "location_text": "Completely Different Ward 9",
            "description": "Small tap drip",
            "latitude": None,
            "longitude": None,
            "created_at": now_iso,
            "duplicate_of_report_id": None,
        },
    ]

    results = find_duplicate_candidates(target, all_reports)
    assert len(results) == 1
    assert results[0]["primary_report_id"] == 21
    assert results[0]["distance_meters"] is None
    assert results[0]["text_similarity"] >= 65


def test_duplicate_link_dismiss_and_unlink_workflow():
    init_db()
    admin_user = get_user_by_email("admin@civiclens.local")
    assert admin_user is not None

    primary = create_report(
        category="Broken Streetlights",
        description="Streetlight pole 14 completely dark",
        location_text="5th Cross Road, Sector 2",
        latitude=12.9210,
        longitude=79.1410,
        image_path="/uploads/light_primary.jpg",
    )
    dup = create_report(
        category="Broken Streetlights",
        description="Streetlight pole 14 not working at night",
        location_text="5th Cross Road, Sector 2",
        latitude=12.9211,
        longitude=79.1411,
        image_path="/uploads/light_dup.jpg",
    )

    # 1. Suggestions endpoint surfaces primary for dup
    sugg_res = get_duplicate_suggestions_endpoint(report_id=dup["id"], current_user=admin_user)
    suggested_ids = [s["primary_report_id"] for s in sugg_res["suggestions"]]
    assert primary["id"] in suggested_ids

    # 2. Link dup -> primary marks dup Rejected with follow-up note & preserves original record
    link_res = link_duplicate_endpoint(
        report_id=dup["id"],
        payload=DuplicateLinkRequest(primary_report_id=primary["id"]),
        current_user=admin_user,
    )
    linked_dup = link_res["report"]
    assert linked_dup["id"] == dup["id"]
    assert linked_dup["duplicate_of_report_id"] == primary["id"]
    assert linked_dup["status"] == "Rejected"
    assert f"Report #{primary['id']}" in linked_dup["history"][-1]["note"]

    # Primary report reflects linked duplicate
    primary_after = get_report_by_id(primary["id"])
    assert primary_after["linked_duplicates_count"] >= 1
    assert any(d["id"] == dup["id"] for d in primary_after["linked_duplicates"])

    # 3. Unlink and then dismiss suggestion
    unlink_res = unlink_duplicate_endpoint(report_id=dup["id"], current_user=admin_user)
    assert unlink_res["report"]["duplicate_of_report_id"] is None

    dismiss_duplicate_endpoint(
        report_id=dup["id"],
        payload=DuplicateDismissRequest(primary_report_id=primary["id"]),
        current_user=admin_user,
    )
    sugg_after_dismiss = get_duplicate_suggestions_endpoint(report_id=dup["id"], current_user=admin_user)
    assert primary["id"] not in [s["primary_report_id"] for s in sugg_after_dismiss["suggestions"]]


def test_duplicate_endpoints_reject_citizens():
    citizen_user = {"id": 999, "role": "citizen", "account_status": "active"}
    with pytest.raises(HTTPException) as exc:
        require_approved_authority_or_admin(current_user=citizen_user)
    assert exc.value.status_code == 403


def test_list_reports_search_by_report_id():
    rep = create_report(
        category="Road Damage / Potholes",
        description="Test search by ID",
        location_text="Unique Search Lane",
        latitude=12.91,
        longitude=79.13,
        image_path="/uploads/test_id_search.jpg",
    )
    by_num = list_reports(search=str(rep["id"]))
    assert any(r["id"] == rep["id"] for r in by_num)

    by_hash = list_reports(search=f"#{rep['id']}")
    assert any(r["id"] == rep["id"] for r in by_hash)


def test_precheck_duplicates_endpoint():
    active_rep = create_report(
        category="Water Leakage",
        description="Burst main pipe near gate",
        location_text="Market Gate 1, Main Road",
        latitude=12.9180,
        longitude=79.1340,
        image_path="/uploads/pipe_active.jpg",
    )
    res = check_duplicates_precheck_endpoint(
        DuplicatePrecheckRequest(
            category="Water Leakage",
            location_text="Market Gate 1",
            description="Water pipe burst",
            latitude=12.9181,
            longitude=79.1341,
        )
    )
    assert res["count"] >= 1
    assert any(m["primary_report_id"] == active_rep["id"] for m in res["matches"])


def test_duplicate_scenarios_a_through_f_and_lifecycle():
    """
    Verify Scenarios A-F and the full citizen -> authority duplicate lifecycle
    on an isolated temporary database.
    """
    admin_user = get_user_by_email("admin@civiclens.local")
    assert admin_user is not None

    # Scenario A & B setup: existing pothole at 12.9165, 79.1325
    existing_pothole = create_report(
        category="Road Damage / Potholes",
        description="Deep pothole near Market Gate 2",
        location_text="Market Gate 2, Anna Salai",
        latitude=12.9165,
        longitude=79.1325,
        image_path="/uploads/pothole_a.jpg",
    )

    # Scenario A: Strong spatial match (same location, category, similar description)
    res_a = check_duplicates_precheck_endpoint(
        DuplicatePrecheckRequest(
            category="Road Damage / Potholes",
            location_text="Market Gate 2, Anna Salai",
            description="Deep pothole near Market Gate 2 blocking traffic",
            latitude=12.9165,
            longitude=79.1325,
        )
    )
    assert res_a["count"] >= 1
    assert res_a["matches"][0]["primary_report_id"] == existing_pothole["id"]
    assert res_a["matches"][0]["distance_meters"] == 0.0

    # Scenario B: Nearby report (~90m away, within 150m & 30d)
    res_b = check_duplicates_precheck_endpoint(
        DuplicatePrecheckRequest(
            category="Road Damage / Potholes",
            location_text="Anna Salai",
            description="Road pothole",
            latitude=12.9173,
            longitude=79.1325,
        )
    )
    assert res_b["count"] >= 1
    assert any(
        m["primary_report_id"] == existing_pothole["id"] and m["distance_meters"] <= 150.0
        for m in res_b["matches"]
    )

    # Scenario C: Text similarity fallback without GPS (even when new report leaves description blank)
    no_gps_existing = create_report(
        category="Water Leakage",
        description="Broken pipe leaking water continuously",
        location_text="Park Street Corner",
        latitude=None,
        longitude=None,
        image_path="/uploads/leak_c.jpg",
    )
    res_c = check_duplicates_precheck_endpoint(
        DuplicatePrecheckRequest(
            category="Water Leakage",
            location_text="Park Street Corner",
            description="",
            latitude=None,
            longitude=None,
        )
    )
    assert res_c["count"] >= 1
    assert any(m["primary_report_id"] == no_gps_existing["id"] for m in res_c["matches"])

    # Scenario D: Different issue category at exact same location -> NO match
    res_d = check_duplicates_precheck_endpoint(
        DuplicatePrecheckRequest(
            category="Garbage Overflow",
            location_text="Market Gate 2, Anna Salai",
            description="Garbage overflowing",
            latitude=12.9165,
            longitude=79.1325,
        )
    )
    assert res_d["count"] == 0

    # Scenario E: Distant issue (~6km away) with similar description -> NO match
    res_e = check_duplicates_precheck_endpoint(
        DuplicatePrecheckRequest(
            category="Road Damage / Potholes",
            location_text="Katpadi Outer Ring",
            description="Deep pothole near Market Gate 2",
            latitude=12.9698,
            longitude=79.1559,
        )
    )
    assert res_e["count"] == 0

    # Scenario F: Old report outside 30-day window -> NO match
    old_pothole = create_report(
        category="Broken Streetlights",
        description="Dark pole near Old Bus Stand",
        location_text="Old Bus Stand",
        latitude=12.9300,
        longitude=79.1400,
        image_path="/uploads/old_light.jpg",
    )
    old_ts = (datetime.now(timezone.utc) - timedelta(days=45)).isoformat()
    with database.get_db_connection() as conn:
        conn.execute("UPDATE reports SET created_at = ? WHERE id = ?", (old_ts, old_pothole["id"]))
        conn.commit()

    res_f = check_duplicates_precheck_endpoint(
        DuplicatePrecheckRequest(
            category="Broken Streetlights",
            location_text="Old Bus Stand",
            description="Dark pole near Old Bus Stand",
            latitude=12.9300,
            longitude=79.1400,
        )
    )
    assert res_f["count"] == 0

    # End-to-end lifecycle: citizen chooses File Anyway -> Authority links -> Verify primary/child -> Unlink -> Dismiss
    filed_anyway = create_report(
        category="Road Damage / Potholes",
        description="Pothole near Market Gate 2 filed anyway",
        location_text="Market Gate 2, Anna Salai",
        latitude=12.9166,
        longitude=79.1325,
        image_path="/uploads/pothole_filed.jpg",
    )
    auth_suggs = get_duplicate_suggestions_endpoint(
        report_id=filed_anyway["id"],
        current_user=admin_user,
    )
    assert any(s["primary_report_id"] == existing_pothole["id"] for s in auth_suggs["suggestions"])

    linked = link_duplicate_endpoint(
        report_id=filed_anyway["id"],
        payload=DuplicateLinkRequest(primary_report_id=existing_pothole["id"]),
        current_user=admin_user,
    )["report"]
    assert linked["duplicate_of_report_id"] == existing_pothole["id"]
    assert linked["primary_report_status"] == existing_pothole["status"]
    assert linked["status"] == "Rejected"

    primary_detail = get_report_by_id(existing_pothole["id"])
    assert any(c["id"] == filed_anyway["id"] for c in primary_detail["linked_duplicates"])

    unlinked = unlink_duplicate_endpoint(report_id=filed_anyway["id"], current_user=admin_user)["report"]
    assert unlinked["duplicate_of_report_id"] is None

    dismiss_duplicate_endpoint(
        report_id=filed_anyway["id"],
        payload=DuplicateDismissRequest(primary_report_id=existing_pothole["id"]),
        current_user=admin_user,
    )
    after_dismiss = get_duplicate_suggestions_endpoint(
        report_id=filed_anyway["id"],
        current_user=admin_user,
    )
    assert all(s["primary_report_id"] != existing_pothole["id"] for s in after_dismiss["suggestions"])


def test_dashboard_duplicate_suggestions_endpoint_scenarios():
    admin_user = get_user_by_email("admin@civiclens.local")
    roads_authority = create_user(
        display_name="Roads Officer",
        email="roads.officer@civiclens.local",
        password_hash="hashed",
        role="authority",
        department="Roads & Infrastructure",
        account_status="active",
    )
    sanitation_authority = create_user(
        display_name="Sanitation Officer",
        email="sanitation.officer@civiclens.local",
        password_hash="hashed",
        role="authority",
        department="Solid Waste Management",
        account_status="active",
    )
    citizen_user = create_user(
        display_name="Regular Citizen",
        email="citizen.dup@civiclens.local",
        password_hash="hashed",
        role="citizen",
        account_status="active",
    )

    # Empty state when no reports exist
    empty_res = get_dashboard_duplicate_suggestions_endpoint(current_user=admin_user)
    assert empty_res["count"] == 0
    assert empty_res["suggestions"] == []

    # 1) GPS match within 150m (Roads)
    pothole_1 = create_report(
        category="Road Damage / Potholes",
        description="Deep pothole outside central market gate",
        location_text="Central Market Gate, Main Road",
        latitude=12.9165,
        longitude=79.1325,
        image_path="/uploads/p1.jpg",
    )
    pothole_2 = create_report(
        category="Road Damage / Potholes",
        description="Large pothole at central market entrance",
        location_text="Central Market Entrance, Main Road",
        latitude=12.9166,
        longitude=79.1326,
        image_path="/uploads/p2.jpg",
    )

    # 2) No-GPS high text similarity match (Solid Waste Management)
    garbage_1 = create_report(
        category="Garbage Overflow",
        description="Overflowing garbage bin near bus stand causing foul smell",
        location_text="City Bus Stand North",
        latitude=None,
        longitude=None,
        image_path="/uploads/g1.jpg",
    )
    garbage_2 = create_report(
        category="Garbage Overflow",
        description="Overflowing garbage bin near bus stand with foul smell",
        location_text="City Bus Stand North",
        latitude=None,
        longitude=None,
        image_path="/uploads/g2.jpg",
    )

    # 3) Unrelated report (Water Leakage) & Rejected report (Roads)
    unrelated_water = create_report(
        category="Water Leakage",
        description="Broken water pipe on Lakeview Street",
        location_text="Lakeview Street",
        latitude=12.9500,
        longitude=79.1800,
        image_path="/uploads/w1.jpg",
    )
    rejected_pothole = create_report(
        category="Road Damage / Potholes",
        description="Rejected duplicate-like pothole near central market",
        location_text="Central Market Gate",
        latitude=12.91655,
        longitude=79.13255,
        image_path="/uploads/p3.jpg",
    )
    update_report_status(rejected_pothole["id"], "Rejected", note="Rejected test report")

    # Admin sees both pairs citywide, no unrelated/rejected, and no reversed pairs
    admin_res = get_dashboard_duplicate_suggestions_endpoint(current_user=admin_user)
    pairs = {(s["duplicate_report_id"], s["primary_report_id"]) for s in admin_res["suggestions"]}
    assert (pothole_2["id"], pothole_1["id"]) in pairs
    assert (pothole_1["id"], pothole_2["id"]) not in pairs
    assert (garbage_2["id"], garbage_1["id"]) in pairs
    assert (garbage_1["id"], garbage_2["id"]) not in pairs
    assert all(
        unrelated_water["id"] not in (s["duplicate_report_id"], s["primary_report_id"])
        for s in admin_res["suggestions"]
    )
    assert all(
        rejected_pothole["id"] not in (s["duplicate_report_id"], s["primary_report_id"])
        for s in admin_res["suggestions"]
    )

    # Admin optional department filter
    admin_roads = get_dashboard_duplicate_suggestions_endpoint(
        department="Roads & Infrastructure",
        current_user=admin_user,
    )
    assert all(s["category"] == "Road Damage / Potholes" for s in admin_roads["suggestions"])
    assert any(s["duplicate_report_id"] == pothole_2["id"] for s in admin_roads["suggestions"])

    # Authority department enforcement
    roads_res = get_dashboard_duplicate_suggestions_endpoint(current_user=roads_authority)
    assert roads_res["count"] == 1
    assert roads_res["suggestions"][0]["duplicate_report_id"] == pothole_2["id"]
    assert roads_res["suggestions"][0]["primary_report_id"] == pothole_1["id"]

    sanitation_res = get_dashboard_duplicate_suggestions_endpoint(current_user=sanitation_authority)
    assert sanitation_res["count"] == 1
    assert sanitation_res["suggestions"][0]["duplicate_report_id"] == garbage_2["id"]
    assert sanitation_res["suggestions"][0]["primary_report_id"] == garbage_1["id"]

    # Citizen cannot access dashboard duplicate suggestions
    with pytest.raises(HTTPException) as exc_info:
        require_approved_authority_or_admin(citizen_user)
    assert exc_info.value.status_code == 403

    # Mark pothole_2 as duplicate of pothole_1 -> removed from dashboard suggestions
    link_duplicate_endpoint(
        report_id=pothole_2["id"],
        payload=DuplicateLinkRequest(primary_report_id=pothole_1["id"]),
        current_user=roads_authority,
    )
    roads_after_link = get_dashboard_duplicate_suggestions_endpoint(current_user=roads_authority)
    assert roads_after_link["count"] == 0

    # Dismiss garbage_2 vs garbage_1 -> removed from dashboard suggestions
    dismiss_duplicate_endpoint(
        report_id=garbage_2["id"],
        payload=DuplicateDismissRequest(primary_report_id=garbage_1["id"]),
        current_user=sanitation_authority,
    )
    sanitation_after_dismiss = get_dashboard_duplicate_suggestions_endpoint(current_user=sanitation_authority)
    assert sanitation_after_dismiss["count"] == 0

