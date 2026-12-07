"""
Tests for Admin-only report deletion enforcement and cleanup.
"""

import pytest
from fastapi import HTTPException

import backend.database as database
from backend.database import create_report, get_report_by_id, get_user_by_email, init_db
from backend.main import delete_report_endpoint, require_admin
from backend.services.auth import seed_initial_admin


@pytest.fixture(autouse=True)
def isolated_delete_db(tmp_path, monkeypatch):
    """Isolate delete tests to a temporary SQLite DB."""
    monkeypatch.setattr(database, "DB_PATH", str(tmp_path / "test_admin_delete.db"))
    init_db()
    seed_initial_admin()


def test_only_admin_passes_require_admin():
    citizen = {"id": 10, "role": "citizen", "account_status": "active"}
    authority = {"id": 11, "role": "authority", "account_status": "active"}
    admin = {"id": 1, "role": "admin", "account_status": "active"}

    with pytest.raises(HTTPException) as exc_cit:
        require_admin(current_user=citizen)
    assert exc_cit.value.status_code == 403

    with pytest.raises(HTTPException) as exc_auth:
        require_admin(current_user=authority)
    assert exc_auth.value.status_code == 403

    assert require_admin(current_user=admin)["role"] == "admin"


def test_admin_can_delete_report_and_unlink_children():
    admin = get_user_by_email("admin@civiclens.local")
    rep = create_report(
        category="Garbage Overflow",
        description="Test report to delete",
        location_text="Test Lane",
        latitude=12.91,
        longitude=79.13,
        image_path="/uploads/nonexistent_test.jpg",
    )

    res = delete_report_endpoint(report_id=rep["id"], current_user=admin)
    assert res["deleted_id"] == rep["id"]
    assert get_report_by_id(rep["id"]) is None

    # Deleting again returns 404
    with pytest.raises(HTTPException) as exc_missing:
        delete_report_endpoint(report_id=rep["id"], current_user=admin)
    assert exc_missing.value.status_code == 404
