import os
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile, status as http_status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

from backend.database import (
    ALLOWED_CATEGORIES,
    ALLOWED_TRANSITIONS,
    clear_report_priority_override,
    create_report,
    create_user,
    delete_report_by_id,
    dismiss_duplicate_suggestion,
    get_all_dismissed_duplicate_pairs,
    get_dismissed_duplicate_ids,
    get_linked_duplicates_counts_map,
    get_report_by_id,
    get_statistics_summary,
    get_user_by_email,
    get_user_by_id,
    init_db,
    link_duplicate_report,
    list_duplicate_candidate_pool,
    list_map_reports,
    list_reports,
    list_users,
    set_report_priority_override,
    unlink_duplicate_report,
    update_report_status,
    update_user_status,
)
from backend.services.auth import (
    create_access_token,
    decode_access_token,
    hash_password,
    seed_initial_admin,
    verify_password,
)
from backend.services.duplicates import find_duplicate_candidates
from backend.services.geocoding import reverse_geocode, search_address
from backend.services.hotspots import find_hotspots
from backend.services.prioritization import (
    ALLOWED_PRIORITIES,
    compute_report_priority,
    enrich_reports_with_priority,
)

BASE_DIR = Path(__file__).resolve().parent.parent
UPLOAD_DIR = BASE_DIR / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024  # 5 MB
ALLOWED_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
ALLOWED_MIME_TYPES = {"image/jpeg", "image/png", "image/webp"}


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Initialize SQLite database and seed initial admin account
    init_db()
    seed_initial_admin()
    yield


app = FastAPI(
    title="CivicLens API",
    description="Backend API for CivicLens - AI-Powered Neighborhood Intelligence & Response Platform",
    version="0.1.0",
    lifespan=lifespan,
)

# CORS configuration allowing frontend development server
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Serve uploaded photos statically
app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")


@app.get("/")
def read_root():
    return {
        "name": "CivicLens API",
        "status": "online",
        "message": "Welcome to CivicLens - AI-Powered Neighborhood Intelligence & Response Platform",
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "database": "sqlite",
    }


@app.get("/api/v1/categories")
def get_categories():
    return {"categories": ALLOWED_CATEGORIES}


# --- Authentication Models & Dependencies ---

class RegisterRequest(BaseModel):
    email: str
    password: str
    display_name: str
    role: str = "citizen"
    department: Optional[str] = None


class LoginRequest(BaseModel):
    email: str
    password: str


def get_current_user(authorization: Optional[str] = Header(None)) -> Dict[str, Any]:
    """Extract and validate JWT Bearer token from Authorization header."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=http_status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please provide a valid Bearer token.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    token = authorization.split("Bearer ", 1)[1].strip()
    payload = decode_access_token(token)
    if not payload or "sub" not in payload:
        raise HTTPException(
            status_code=http_status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session token. Please log in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    user = get_user_by_id(int(payload["sub"]))
    if not user:
        raise HTTPException(
            status_code=http_status.HTTP_401_UNAUTHORIZED,
            detail="User account no longer exists.",
        )
    if user.get("account_status") == "disabled":
        raise HTTPException(
            status_code=http_status.HTTP_403_FORBIDDEN,
            detail="Your account has been disabled by an administrator.",
        )
    return user


def require_approved_authority_or_admin(
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    """Verify that current user is an active Authority or an Administrator."""
    role = current_user.get("role")
    account_status = current_user.get("account_status")

    if role not in ("authority", "admin"):
        raise HTTPException(
            status_code=http_status.HTTP_403_FORBIDDEN,
            detail="Permission denied. Only municipal authorities or administrators can update report status.",
        )
    if role == "authority" and account_status != "active":
        raise HTTPException(
            status_code=http_status.HTTP_403_FORBIDDEN,
            detail="Your authority account is currently pending administrator approval.",
        )
    return current_user


def require_admin(
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    """Verify that current user is an Administrator."""
    if current_user.get("role") != "admin":
        raise HTTPException(
            status_code=http_status.HTTP_403_FORBIDDEN,
            detail="Permission denied. Administrator access required.",
        )
    return current_user


# --- Authentication Endpoints ---

@app.post("/api/v1/auth/register", status_code=http_status.HTTP_201_CREATED)
def register_endpoint(payload: RegisterRequest):
    if payload.role not in ("citizen", "authority"):
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail="Invalid role. Registration only allows 'citizen' or 'authority'.",
        )
    try:
        pw_hash = hash_password(payload.password)
        new_user = create_user(
            email=payload.email,
            password_hash=pw_hash,
            display_name=payload.display_name,
            role=payload.role,
            department=payload.department,
        )

        access_token = None
        if new_user["account_status"] == "active":
            access_token = create_access_token(
                {
                    "sub": str(new_user["id"]),
                    "email": new_user["email"],
                    "role": new_user["role"],
                    "account_status": new_user["account_status"],
                }
            )

        sanitized_user = {k: v for k, v in new_user.items() if k != "password_hash"}
        return {
            "message": (
                "Registration successful."
                if new_user["account_status"] == "active"
                else "Authority registration submitted. Your account is pending administrator approval before activation."
            ),
            "user": sanitized_user,
            "access_token": access_token,
            "token_type": "bearer" if access_token else None,
        }
    except ValueError as err:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        )



@app.post("/api/v1/auth/login")
def login_endpoint(payload: LoginRequest):
    user = get_user_by_email(payload.email)
    if not user or not verify_password(payload.password, user["password_hash"]):
        raise HTTPException(
            status_code=http_status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if user["account_status"] == "disabled":
        raise HTTPException(
            status_code=http_status.HTTP_403_FORBIDDEN,
            detail="Your account has been disabled by an administrator.",
        )

    access_token = create_access_token(
        {
            "sub": str(user["id"]),
            "email": user["email"],
            "role": user["role"],
            "account_status": user["account_status"],
        }
    )
    sanitized_user = {k: v for k, v in user.items() if k != "password_hash"}
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "user": sanitized_user,
    }


@app.get("/api/v1/auth/me")
def get_me_endpoint(current_user: Dict[str, Any] = Depends(get_current_user)):
    sanitized = {k: v for k, v in current_user.items() if k != "password_hash"}
    return {"user": sanitized}


# --- Admin Authority Approval Endpoints ---

@app.get("/api/v1/admin/authorities")
def list_authorities_endpoint(current_user: Dict[str, Any] = Depends(require_admin)):
    authorities = list_users(role="authority")
    sanitized = [{k: v for k, v in u.items() if k != "password_hash"} for u in authorities]
    return {"authorities": sanitized, "count": len(sanitized)}


@app.patch("/api/v1/admin/authorities/{user_id}/approve")
def approve_authority_endpoint(
    user_id: int, current_user: Dict[str, Any] = Depends(require_admin)
):
    try:
        user = get_user_by_id(user_id)
        if not user or user["role"] != "authority":
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Authority user not found.",
            )
        updated = update_user_status(user_id, "active")
        sanitized = {k: v for k, v in updated.items() if k != "password_hash"}
        return {
            "message": f"Authority '{sanitized['display_name']}' approved successfully.",
            "user": sanitized,
        }
    except ValueError as err:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        )



@app.patch("/api/v1/admin/authorities/{user_id}/reject")
def reject_authority_endpoint(
    user_id: int, current_user: Dict[str, Any] = Depends(require_admin)
):
    try:
        user = get_user_by_id(user_id)
        if not user or user["role"] != "authority":
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Authority user not found.",
            )
        updated = update_user_status(user_id, "disabled")
        sanitized = {k: v for k, v in updated.items() if k != "password_hash"}
        return {
            "message": f"Authority '{sanitized['display_name']}' rejected/disabled.",
            "user": sanitized,
        }
    except ValueError as err:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        )



# --- Report Endpoints ---

@app.post("/api/v1/reports", status_code=http_status.HTTP_201_CREATED)
async def submit_report(
    category: str = Form(...),
    location_text: str = Form(...),
    image: UploadFile = File(...),
    description: Optional[str] = Form(None),
    latitude: Optional[float] = Form(None),
    longitude: Optional[float] = Form(None),
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    if not image or not image.filename:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail="Photo attachment is compulsory for reporting an issue.",
        )

    ext = Path(image.filename).suffix.lower()
    if ext not in ALLOWED_IMAGE_EXTENSIONS:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported image type '{ext}'. Allowed formats: {', '.join(sorted(ALLOWED_IMAGE_EXTENSIONS))}",
        )

    if image.content_type and image.content_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported MIME type '{image.content_type}'. Must be image/jpeg, image/png, or image/webp.",
        )

    contents = await image.read()
    if len(contents) == 0:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail="Uploaded image file is empty.",
        )

    if len(contents) > MAX_IMAGE_SIZE_BYTES:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail=f"Image size exceeds 5MB limit ({len(contents) / (1024 * 1024):.2f}MB).",
        )

    filename = f"{uuid.uuid4().hex}{ext}"
    file_path = UPLOAD_DIR / filename
    with open(file_path, "wb") as f:
        f.write(contents)
    image_rel_path = f"/uploads/{filename}"

    try:
        report = create_report(
            category=category,
            location_text=location_text,
            image_path=image_rel_path,
            description=description,
            latitude=latitude,
            longitude=longitude,
            user_id=current_user["id"],
        )
        return report
    except ValueError as err:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        )



PRIORITY_TIER_RANK = {"Critical": 4, "High": 3, "Medium": 2, "Low": 1}


def _get_active_hotspot_report_ids() -> set:
    try:
        geolocated = list_map_reports()
        hotspot_res = find_hotspots(reports=geolocated)
        ids = set()
        for hs in hotspot_res.get("hotspots", []):
            ids.update(hs.get("report_ids", []))
        return ids
    except Exception:
        return set()


def _enrich_single_report(report: Dict[str, Any]) -> Dict[str, Any]:
    hotspot_ids = _get_active_hotspot_report_ids()
    enriched = dict(report)
    enriched.update(
        compute_report_priority(
            enriched,
            hotspot_report_ids=hotspot_ids,
            linked_duplicates_count=enriched.get("linked_duplicates_count", 0),
        )
    )
    return enriched


@app.get("/api/v1/reports")
def get_reports(
    category: Optional[str] = None,
    status: Optional[str] = None,
    search: Optional[str] = None,
    priority: Optional[str] = None,
    sort_by: str = "newest",
    limit: int = 50,
    offset: int = 0,
):
    fetch_limit = 500 if (priority and priority != "ALL") or sort_by == "priority" else limit
    fetch_offset = 0 if (priority and priority != "ALL") or sort_by == "priority" else offset
    reports = list_reports(
        category=category,
        status=status,
        search=search,
        limit=fetch_limit,
        offset=fetch_offset,
    )
    hotspot_ids = _get_active_hotspot_report_ids()
    counts_map = get_linked_duplicates_counts_map([r["id"] for r in reports])
    enriched = enrich_reports_with_priority(
        reports,
        hotspot_report_ids=hotspot_ids,
        linked_counts_map=counts_map,
    )
    if priority and priority != "ALL":
        if priority not in ALLOWED_PRIORITIES:
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid priority filter '{priority}'.",
            )
        enriched = [r for r in enriched if r.get("priority") == priority]

    if sort_by == "priority":
        enriched.sort(
            key=lambda r: (
                PRIORITY_TIER_RANK.get(r.get("priority"), 0),
                r.get("priority_score", 0),
                r.get("id", 0),
            ),
            reverse=True,
        )

    if (priority and priority != "ALL") or sort_by == "priority":
        enriched = enriched[offset : offset + limit]

    return {"reports": enriched, "count": len(enriched)}


@app.get("/api/v1/reports/my")
def get_my_reports_endpoint(current_user: Dict[str, Any] = Depends(get_current_user)):
    """Fetch reports submitted by the authenticated user."""
    reports = list_reports(limit=200)
    my_reports = [r for r in reports if r.get("user_id") == current_user["id"]]
    hotspot_ids = _get_active_hotspot_report_ids()
    counts_map = get_linked_duplicates_counts_map([r["id"] for r in my_reports])
    enriched = enrich_reports_with_priority(
        my_reports,
        hotspot_report_ids=hotspot_ids,
        linked_counts_map=counts_map,
    )
    return {"reports": enriched, "count": len(enriched)}


@app.get("/api/v1/reports/duplicate-suggestions")
def get_dashboard_duplicate_suggestions_endpoint(
    department: Optional[str] = None,
    limit: int = 25,
    current_user: Dict[str, Any] = Depends(require_approved_authority_or_admin),
):
    """
    Retrieve potential duplicate report pairs across reports accessible to the
    authenticated authority or admin, reusing find_duplicate_candidates.
    """
    from backend.database import DEPARTMENT_TO_CATEGORY

    role = current_user.get("role")
    officer_dept = current_user.get("department")

    effective_dept = department
    if role == "authority" and officer_dept in DEPARTMENT_TO_CATEGORY:
        effective_dept = officer_dept

    target_category = (
        DEPARTMENT_TO_CATEGORY.get(effective_dept) if effective_dept else None
    )

    pool = list_duplicate_candidate_pool(
        category=target_category,
        exclude_rejected=True,
    )
    if not pool:
        return {
            "suggestions": [],
            "count": 0,
            "filter_department": effective_dept,
            "filter_category": target_category,
        }

    dismissed_pairs_raw = get_all_dismissed_duplicate_pairs()
    dismissed_map: Dict[int, set] = {}
    for a, b in dismissed_pairs_raw:
        dismissed_map.setdefault(a, set()).add(b)
        dismissed_map.setdefault(b, set()).add(a)

    by_category: Dict[str, List[Dict[str, Any]]] = {}
    by_id: Dict[int, Dict[str, Any]] = {}
    for rep in pool:
        by_id[rep["id"]] = rep
        by_category.setdefault(rep["category"], []).append(rep)

    seen_pairs = set()
    pairs: List[Dict[str, Any]] = []

    for rep in pool:
        rep_id = rep["id"]
        same_cat = by_category.get(rep["category"], [])
        if len(same_cat) < 2:
            continue

        dismissed_for_rep = list(dismissed_map.get(rep_id, ()))
        candidates = find_duplicate_candidates(
            target_report=rep,
            all_reports=same_cat,
            dismissed_ids=dismissed_for_rep,
            limit=3,
        )
        for cand in candidates:
            primary_id = cand["primary_report_id"]
            pair_key = (min(rep_id, primary_id), max(rep_id, primary_id))
            if pair_key in seen_pairs:
                continue
            seen_pairs.add(pair_key)

            # Present the newer report as the potential duplicate and the older as primary
            if rep_id > primary_id:
                dup_rep = rep
                prim_rep = by_id.get(primary_id, {})
            else:
                dup_rep = by_id.get(primary_id, {})
                prim_rep = rep

            pairs.append(
                {
                    "duplicate_report_id": dup_rep.get("id", rep_id),
                    "duplicate_status": dup_rep.get("status", rep.get("status")),
                    "duplicate_location": dup_rep.get("location_text", rep.get("location_text")),
                    "duplicate_description": dup_rep.get("description") or "",
                    "duplicate_created_at": dup_rep.get("created_at", rep.get("created_at")),
                    "primary_report_id": prim_rep.get("id", primary_id),
                    "primary_status": prim_rep.get("status", cand.get("status")),
                    "primary_location": prim_rep.get("location_text", cand.get("location_text")),
                    "primary_description": prim_rep.get("description") or "",
                    "primary_created_at": prim_rep.get("created_at", cand.get("created_at")),
                    "category": rep["category"],
                    "score": cand["score"],
                    "distance_meters": cand["distance_meters"],
                    "text_similarity": cand["text_similarity"],
                    "days_apart": cand["days_apart"],
                    "reasons": cand["reasons"],
                }
            )

    pairs.sort(key=lambda item: (-item["score"], -item["duplicate_report_id"]))
    bounded = pairs[: max(1, min(int(limit), 100))]
    return {
        "suggestions": bounded,
        "count": len(bounded),
        "filter_department": effective_dept,
        "filter_category": target_category,
    }


@app.get("/api/v1/reports/{report_id}")
def get_single_report(report_id: int):
    report = get_report_by_id(report_id)
    if not report:
        raise HTTPException(
            status_code=http_status.HTTP_404_NOT_FOUND,
            detail=f"Report with ID {report_id} not found.",
        )
    return _enrich_single_report(report)


def _safe_remove_upload(rel_path: Optional[str]) -> None:
    if not rel_path or not rel_path.startswith("/uploads/"):
        return
    filename = rel_path.split("/uploads/", 1)[1]
    if not filename or "/" in filename or "\\" in filename:
        return
    target = (UPLOAD_DIR / filename).resolve()
    if target.parent == UPLOAD_DIR.resolve() and target.is_file():
        try:
            target.unlink()
        except OSError:
            pass


@app.delete("/api/v1/reports/{report_id}")
def delete_report_endpoint(
    report_id: int,
    current_user: Dict[str, Any] = Depends(require_admin),
):
    """Permanently delete a civic report (strictly restricted to Administrators)."""
    try:
        deleted = delete_report_by_id(report_id)
        _safe_remove_upload(deleted.get("image_path"))
        _safe_remove_upload(deleted.get("resolution_image_path"))
        return {"message": f"Report #{report_id} permanently deleted.", "deleted_id": report_id}
    except ValueError as err:
        raise HTTPException(
            status_code=http_status.HTTP_404_NOT_FOUND,
            detail=str(err),
        )


class StatusUpdateRequest(BaseModel):
    status: str
    note: Optional[str] = None
    resolution_image_path: Optional[str] = None


class PriorityOverrideRequest(BaseModel):
    priority: str
    note: str


@app.patch("/api/v1/reports/{report_id}/priority")
def override_report_priority_endpoint(
    report_id: int,
    payload: PriorityOverrideRequest,
    current_user: Dict[str, Any] = Depends(require_approved_authority_or_admin),
):
    """Manually override a report's rule-based priority tier with an audit reason."""
    try:
        updated = set_report_priority_override(
            report_id=report_id,
            priority=payload.priority,
            note=payload.note,
            user_id=str(current_user["id"]),
        )
        return _enrich_single_report(updated)
    except ValueError as err:
        detail = str(err)
        code = (
            http_status.HTTP_404_NOT_FOUND
            if "does not exist" in detail
            else http_status.HTTP_400_BAD_REQUEST
        )
        raise HTTPException(status_code=code, detail=detail)


@app.delete("/api/v1/reports/{report_id}/priority")
def clear_report_priority_override_endpoint(
    report_id: int,
    current_user: Dict[str, Any] = Depends(require_approved_authority_or_admin),
):
    """Clear a manual priority override and revert to rule-based prioritization."""
    try:
        updated = clear_report_priority_override(
            report_id=report_id,
            user_id=str(current_user["id"]),
        )
        return _enrich_single_report(updated)
    except ValueError as err:
        detail = str(err)
        code = (
            http_status.HTTP_404_NOT_FOUND
            if "does not exist" in detail
            else http_status.HTTP_400_BAD_REQUEST
        )
        raise HTTPException(status_code=code, detail=detail)


@app.patch("/api/v1/reports/{report_id}/status")
def update_status_endpoint(
    report_id: int,
    payload: StatusUpdateRequest,
    current_user: Dict[str, Any] = Depends(require_approved_authority_or_admin),
):
    try:
        updated_report = update_report_status(
            report_id=report_id,
            new_status=payload.status,
            user_id=str(current_user["id"]),
            note=payload.note,
            resolution_image_path=payload.resolution_image_path,
        )
        return updated_report
    except ValueError as err:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        )



@app.post("/api/v1/reports/{report_id}/resolution-evidence")
async def submit_resolution_evidence_endpoint(
    report_id: int,
    image: UploadFile = File(...),
    note: str = Form(...),
    current_user: Dict[str, Any] = Depends(require_approved_authority_or_admin),
):
    """
    Submit mandatory after-repair photo evidence and completion note,
    transitioning the report status to 'Resolved'.
    """
    clean_note = note.strip()
    if not clean_note or len(clean_note) < 5:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail="A completion note of at least 5 characters is compulsory when resolving an issue.",
        )

    # Validate image MIME type
    if image.content_type not in ("image/jpeg", "image/png", "image/webp"):
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail="Invalid image format. Supported formats are JPEG, PNG, and WebP.",
        )

    image_bytes = await image.read()
    if len(image_bytes) == 0:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail="Uploaded resolution image is empty.",
        )
    if len(image_bytes) > MAX_IMAGE_SIZE_BYTES:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail=f"Image size exceeds the {MAX_IMAGE_SIZE_BYTES // (1024 * 1024)}MB limit.",
        )

    ext = Path(image.filename).suffix.lower() if image.filename else ".jpg"
    if ext not in (".jpg", ".jpeg", ".png", ".webp"):
        ext = ".jpg"
    unique_filename = f"res_{uuid.uuid4().hex}{ext}"
    dest_path = UPLOAD_DIR / unique_filename

    with open(dest_path, "wb") as f:
        f.write(image_bytes)

    image_rel_path = f"/uploads/{unique_filename}"

    try:
        updated_report = update_report_status(
            report_id=report_id,
            new_status="Resolved",
            user_id=str(current_user["id"]),
            note=clean_note,
            resolution_image_path=image_rel_path,
        )
        return updated_report
    except ValueError as err:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        )



@app.get("/api/v1/statistics/summary")
def get_statistics_summary_endpoint(
    department: Optional[str] = None,
):
    """
    Compute operational KPIs, status counts, category distribution,
    and active hotspot cluster statistics.
    """
    summary = get_statistics_summary(department=department)
    try:
        hotspots_result = find_hotspots(
            category=summary.get("filter_category"),
            eps_meters=500.0,
            min_samples=3,
        )
        summary["active_hotspots_count"] = len(hotspots_result.get("hotspots", []))
        summary["reports_in_hotspots_count"] = sum(
            len(h.get("report_ids", [])) for h in hotspots_result.get("hotspots", [])
        )
    except Exception:
        summary["active_hotspots_count"] = 0
        summary["reports_in_hotspots_count"] = 0

    return summary


@app.get("/api/v1/map/reports")
def get_map_reports_endpoint(
    category: Optional[str] = None,
    status: Optional[str] = None,
    time_range: str = "all",
):
    """
    Fetch all reports that have valid latitude and longitude coordinates.
    Filtered optionally by category, status, and time range.
    """
    reports = list_map_reports(
        category=category,
        status=status,
        time_range=time_range,
    )
    return {"reports": reports, "count": len(reports)}


@app.get("/api/v1/analytics/hotspots")
def get_hotspots_endpoint(
    category: Optional[str] = None,
    status: Optional[str] = None,
    time_range: str = "all",
    eps_meters: float = 500.0,
    min_samples: int = 3,
):
    """
    Execute DBSCAN clustering on geolocated reports to find geographic hotspots.
    Decoupled from ML road damage models.
    """
    try:
        all_geolocated_reports = list_map_reports()
        result = find_hotspots(
            reports=all_geolocated_reports,
            category=category,
            status=status,
            time_range=time_range,
            eps_meters=eps_meters,
            min_samples=min_samples,
        )
        return result
    except ValueError as err:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        )


@app.get("/api/v1/geocode/search")
def geocode_search_endpoint(q: str, limit: int = 5):
    """Search for matching street or landmark coordinates via OpenStreetMap Nominatim."""
    try:
        return search_address(query=q, limit=limit)
    except ValueError as err:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        )


@app.get("/api/v1/geocode/reverse")
def geocode_reverse_endpoint(lat: float, lng: float):
    """Resolve latitude and longitude into a human-readable street/area label."""
    try:
        return reverse_geocode(latitude=lat, longitude=lng)
    except ValueError as err:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        )


class DuplicateLinkRequest(BaseModel):
    primary_report_id: int
    note: Optional[str] = None


class DuplicateDismissRequest(BaseModel):
    primary_report_id: int
    note: Optional[str] = None


class DuplicateUnlinkRequest(BaseModel):
    note: Optional[str] = None


class DuplicatePrecheckRequest(BaseModel):
    category: str
    location_text: str
    description: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None


@app.post("/api/v1/reports/check-duplicates")
def check_duplicates_precheck_endpoint(payload: DuplicatePrecheckRequest):
    """Pre-submission check to warn citizens if similar active reports already exist nearby."""
    if payload.category not in ALLOWED_CATEGORIES:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported category '{payload.category}'.",
        )

    same_category = list_duplicate_candidate_pool(
        category=payload.category,
        exclude_rejected=True,
    )
    synthetic_target = {
        "id": -1,
        "category": payload.category,
        "location_text": payload.location_text.strip(),
        "description": (payload.description or "").strip(),
        "latitude": payload.latitude,
        "longitude": payload.longitude,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    matches = find_duplicate_candidates(
        target_report=synthetic_target,
        all_reports=same_category,
        limit=3,
    )
    return {"matches": matches, "count": len(matches)}


@app.get("/api/v1/reports/{report_id}/duplicates")
def get_duplicate_suggestions_endpoint(
    report_id: int,
    current_user: Dict[str, Any] = Depends(require_approved_authority_or_admin),
):
    """Return potential duplicate primary report candidates for authority review."""
    report = get_report_by_id(report_id)
    if not report:
        raise HTTPException(
            status_code=http_status.HTTP_404_NOT_FOUND,
            detail=f"Report with ID {report_id} not found.",
        )

    all_same_category = list_duplicate_candidate_pool(category=report["category"])
    dismissed_ids = get_dismissed_duplicate_ids(report_id)
    suggestions = find_duplicate_candidates(
        target_report=report,
        all_reports=all_same_category,
        dismissed_ids=dismissed_ids,
    )
    return {
        "report_id": report_id,
        "duplicate_of_report_id": report.get("duplicate_of_report_id"),
        "linked_duplicates": report.get("linked_duplicates", []),
        "suggestions": suggestions,
    }


@app.post("/api/v1/reports/{report_id}/duplicates/link")
def link_duplicate_endpoint(
    report_id: int,
    payload: DuplicateLinkRequest,
    current_user: Dict[str, Any] = Depends(require_approved_authority_or_admin),
):
    """Mark report_id as a duplicate of primary_report_id (preserving original report and notifying citizen)."""
    try:
        updated = link_duplicate_report(
            report_id=report_id,
            primary_report_id=payload.primary_report_id,
            decided_by_user_id=str(current_user["id"]),
            note=payload.note,
        )
        return {
            "message": f"Report #{report_id} linked as duplicate of Report #{payload.primary_report_id}.",
            "report": updated,
        }
    except ValueError as err:
        detail = str(err)
        code = (
            http_status.HTTP_404_NOT_FOUND
            if "does not exist" in detail
            else http_status.HTTP_400_BAD_REQUEST
        )
        raise HTTPException(status_code=code, detail=detail)


@app.post("/api/v1/reports/{report_id}/duplicates/dismiss")
def dismiss_duplicate_endpoint(
    report_id: int,
    payload: DuplicateDismissRequest,
    current_user: Dict[str, Any] = Depends(require_approved_authority_or_admin),
):
    """Dismiss a suggested duplicate pair so it is no longer surfaced."""
    try:
        return dismiss_duplicate_suggestion(
            report_id=report_id,
            primary_report_id=payload.primary_report_id,
            decided_by_user_id=str(current_user["id"]),
            note=payload.note,
        )
    except ValueError as err:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        )


@app.post("/api/v1/reports/{report_id}/duplicates/unlink")
def unlink_duplicate_endpoint(
    report_id: int,
    payload: Optional[DuplicateUnlinkRequest] = None,
    current_user: Dict[str, Any] = Depends(require_approved_authority_or_admin),
):
    """Unlink a report previously marked as a duplicate."""
    try:
        updated = unlink_duplicate_report(
            report_id=report_id,
            decided_by_user_id=str(current_user["id"]),
            note=payload.note if payload else None,
        )
        return {
            "message": f"Report #{report_id} unlinked from duplicate group.",
            "report": updated,
        }
    except ValueError as err:
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        )



