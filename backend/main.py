import base64
import binascii
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import json
import logging
from pathlib import Path
import time
from uuid import uuid4
from weakref import WeakKeyDictionary
from fastapi import Depends, FastAPI, File, HTTPException, Query, Request, Response, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, inspect, or_, text
from sqlalchemy.orm import Session, joinedload

from config import get_settings
from database import Base, SessionLocal, engine, get_db
from models import Spot, SpotUpdate, SpotUpvote, User, UserSession
from rate_limit import make_rate_limit_dependency
from schemas import (
    AuthResponse,
    LoginRequest,
    RefreshTokenRequest,
    RegisterRequest,
    SpotCommentCreateRequest,
    SpotCreateRequest,
    SpotResponse,
    SpotStatusUpdateRequest,
    SpotUpdateResponse,
    UpvoteToggleResponse,
    UserPublic,
)
from security import (
    create_user_session_tokens,
    get_current_session,
    get_current_user,
    hash_password,
    rotate_refresh_session,
    verify_password,
)
from seed import ensure_sqlite_spot_columns, seed_initial_spots
from spatial.models import OfficialProfile
from spatial.router import router as spatial_router
from spatial.service import find_matching_area
from storage import LocalMediaStorage

settings = get_settings()
logger = logging.getLogger("snapspot.api")
if not logger.handlers:
    handler = logging.StreamHandler()
    logger.addHandler(handler)
logger.setLevel(logging.INFO)

SPOT_TO_SPATIAL_CATEGORY = {
    "ROAD": "POTHOLE",
    "SANITATION": "GARBAGE",
    "LIGHTING": "STREETLIGHT",
}

auth_rate_limit = make_rate_limit_dependency(
    "auth",
    max_requests=settings.rate_limit_auth_max,
    window_seconds=settings.rate_limit_window_seconds,
)
upload_rate_limit = make_rate_limit_dependency(
    "upload",
    max_requests=settings.rate_limit_upload_max,
    window_seconds=settings.rate_limit_window_seconds,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    ensure_sqlite_spot_columns(engine)
    if settings.dev_seed:
        db = SessionLocal()
        try:
            seed_initial_spots(db)
        finally:
            db.close()
    yield


app = FastAPI(title="SnapSpot API", version="1.0.0", lifespan=lifespan)
app.include_router(spatial_router)

UPLOAD_DIR = Path(__file__).resolve().parent / "uploads"
media_storage = LocalMediaStorage(UPLOAD_DIR)
app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_allow_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def request_logging_middleware(request: Request, call_next):
    request_id = request.headers.get("x-request-id") or str(uuid4())
    start = time.perf_counter()
    response = await call_next(request)
    duration_ms = round((time.perf_counter() - start) * 1000, 2)
    response.headers["X-Request-ID"] = request_id
    logger.info(
        json.dumps(
            {
                "event": "http_request",
                "request_id": request_id,
                "method": request.method,
                "path": request.url.path,
                "status_code": response.status_code,
                "duration_ms": duration_ms,
            }
        )
    )
    return response


def _resolve_media_url(value: str | None, base_url: str) -> str | None:
    if not value:
        return None
    target_base = settings.cdn_base_url or base_url
    if value.startswith("/uploads/"):
        return f"{target_base}{value}"
    for prefix in ("http://localhost:8000/uploads/", "http://127.0.0.1:8000/uploads/"):
        if value.startswith(prefix):
            return f"{target_base}/uploads/{value[len(prefix):]}"
    return value


def _serialize_spot(spot: Spot, upvoted_ids: set[str], base_url: str = "") -> SpotResponse:
    contractor_name = (
        spot.contractor_display_name
        or (
            spot.assigned_contractor.company_or_party or spot.assigned_contractor.full_name
            if spot.assigned_contractor
            else None
        )
        or "Pending Assignment"
    )
    has_upvoted = spot.id in upvoted_ids
    resolved_before = _resolve_media_url(spot.photo_uri, base_url)
    resolved_after = _resolve_media_url(spot.after_photo_url, base_url)
    return SpotResponse(
        id=spot.id,
        title=spot.title,
        street_title=spot.title,
        description=spot.description,
        category=spot.category,
        status=spot.status,
        address=spot.address,
        latitude=spot.latitude,
        longitude=spot.longitude,
        gps_accuracy=spot.gps_accuracy,
        captured_at=spot.captured_at,
        photo_uri=resolved_before,
        before_photo_url=resolved_before,
        after_photo_url=resolved_after,
        image_width=spot.image_width,
        image_height=spot.image_height,
        image_mime_type=spot.image_mime_type,
        image_size_bytes=spot.image_size_bytes,
        image_exif_json=spot.image_exif_json,
        official_name=spot.official_name or "Municipal Ward Office",
        contractor_name=contractor_name,
        upvotes_count=spot.upvotes_count,
        verifications_count=spot.upvotes_count,
        has_upvoted=has_upvoted,
        user_verified=has_upvoted,
        reporter_id=spot.reporter_id,
        reporter_name=spot.reporter.full_name,
        area_id=spot.area_id,
        overseeing_official_id=spot.overseeing_official_id,
        assigned_contractor_id=spot.assigned_contractor_id,
        assigned_contractor_name=(
            spot.assigned_contractor.full_name if spot.assigned_contractor else None
        ),
        created_at=spot.created_at,
        updated_at=spot.updated_at,
        resolved_at=spot.resolved_at,
    )


def _decode_base64_payload(raw_b64: str) -> bytes:
    cleaned = raw_b64.split(",", 1)[-1].strip()
    try:
        return base64.b64decode(cleaned, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid base64 image data.",
        )


_TABLE_EXISTS_CACHE: WeakKeyDictionary = WeakKeyDictionary()


def _has_table(db: Session, table_name: str) -> bool:
    bind = db.get_bind()
    if bind is None:
        return False
    cache = _TABLE_EXISTS_CACHE.setdefault(bind, {})
    if table_name not in cache:
        cache[table_name] = inspect(bind).has_table(table_name)
    return cache[table_name]


@app.get("/health")
def health_check():
    return {"status": "ok", "service": "snapspot-api", "env": settings.app_env}


@app.get("/ready")
def readiness_check(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
        return {"status": "ready", "database": "connected"}
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database connection unavailable.",
        )


@app.post(
    "/upload/photo",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(upload_rate_limit)],
)
async def upload_photo(
    request: Request,
    file: UploadFile = File(...),
    _current_user: User = Depends(get_current_user),
):
    data = await file.read()
    filename, rel_path, mime_type, size_bytes = await run_in_threadpool(
        media_storage.save_image,
        data,
    )
    base = settings.cdn_base_url or str(request.base_url).rstrip("/")
    return {
        "filename": filename,
        "path": rel_path,
        "url": f"{base}{rel_path}",
        "size_bytes": size_bytes,
        "mime_type": mime_type,
    }


@app.post(
    "/auth/register",
    response_model=AuthResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(auth_rate_limit)],
)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    phone = payload.phone.strip()
    email = payload.email.strip().lower() if payload.email and payload.email.strip() else None

    if db.query(User).filter(User.phone == phone).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this phone number already exists.",
        )

    if email and db.query(User).filter(func.lower(User.email) == email).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user = User(
        full_name=payload.full_name.strip(),
        phone=phone,
        email=email,
        password_hash=hash_password(payload.password),
        role=payload.role,
        company_or_party=(
            payload.company_or_party.strip()
            if payload.role == "CONTRACTOR" and payload.company_or_party
            else None
        ),
        license_or_govt_id=(
            payload.license_or_govt_id.strip().upper()
            if payload.role == "CONTRACTOR" and payload.license_or_govt_id
            else None
        ),
    )
    db.add(user)
    db.flush()

    access_token, refresh_token = create_user_session_tokens(db, user)
    db.commit()
    db.refresh(user)

    return AuthResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        role=user.role,  # type: ignore[arg-type]
        user_id=user.id,
        user=UserPublic.model_validate(user),
    )


@app.post(
    "/auth/login",
    response_model=AuthResponse,
    dependencies=[Depends(auth_rate_limit)],
)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    ident = payload.identifier.strip()
    user = (
        db.query(User)
        .filter(
            or_(
                User.phone == ident,
                func.lower(User.email) == ident.lower(),
            )
        )
        .first()
    )

    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid phone/email or password.",
        )

    if user.role != payload.role:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"This account is registered as {user.role.title()}. Switch tabs to log in.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been deactivated.",
        )

    access_token, refresh_token = create_user_session_tokens(db, user)
    db.commit()

    return AuthResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        role=user.role,  # type: ignore[arg-type]
        user_id=user.id,
        user=UserPublic.model_validate(user),
    )


@app.post(
    "/auth/refresh",
    response_model=AuthResponse,
    dependencies=[Depends(auth_rate_limit)],
)
def refresh_auth(payload: RefreshTokenRequest, db: Session = Depends(get_db)):
    user, access_token, new_refresh = rotate_refresh_session(db, payload.refresh_token)
    return AuthResponse(
        access_token=access_token,
        refresh_token=new_refresh,
        role=user.role,  # type: ignore[arg-type]
        user_id=user.id,
        user=UserPublic.model_validate(user),
    )


@app.get("/auth/me", response_model=UserPublic)
def get_me(current_user: User = Depends(get_current_user)):
    return UserPublic.model_validate(current_user)


@app.post("/auth/logout")
def logout(
    session_ctx: tuple[User, UserSession] = Depends(get_current_session),
    db: Session = Depends(get_db),
):
    _, session_row = session_ctx
    session_row.revoked_at = datetime.now(timezone.utc)
    db.commit()
    return {"message": "Logged out successfully."}


@app.delete("/auth/me")
def delete_account(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Deactivate user account and revoke all active sessions (store compliance)."""
    now = datetime.now(timezone.utc)
    current_user.is_active = False
    (
        db.query(UserSession)
        .filter(UserSession.user_id == current_user.id, UserSession.revoked_at.is_(None))
        .update({UserSession.revoked_at: now}, synchronize_session=False)
    )
    db.commit()
    return {"message": "Account deactivated and sessions revoked."}


@app.get("/spots", response_model=list[SpotResponse])
def list_spots(
    request: Request,
    response: Response,
    status_filter: str | None = Query(default=None, alias="status"),
    category: str | None = Query(default=None),
    q: str | None = Query(default=None),
    mine: bool = Query(default=False),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(Spot)

    if status_filter:
        query = query.filter(Spot.status == status_filter)
    if category:
        query = query.filter(Spot.category == category)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        query = query.filter(
            or_(
                Spot.title.ilike(pattern),
                Spot.description.ilike(pattern),
                Spot.address.ilike(pattern),
                Spot.official_name.ilike(pattern),
                Spot.contractor_display_name.ilike(pattern),
            )
        )
    if mine:
        if current_user.role == "CONTRACTOR":
            query = query.filter(Spot.assigned_contractor_id == current_user.id)
        else:
            query = query.filter(Spot.reporter_id == current_user.id)

    total_count = query.count()
    response.headers["X-Total-Count"] = str(total_count)

    spots = (
        query.options(
            joinedload(Spot.reporter),
            joinedload(Spot.assigned_contractor),
        )
        .order_by(Spot.created_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    spot_ids = [spot.id for spot in spots]
    upvoted_ids = (
        {
            row.spot_id
            for row in db.query(SpotUpvote.spot_id)
            .filter(
                SpotUpvote.user_id == current_user.id,
                SpotUpvote.spot_id.in_(spot_ids),
            )
            .all()
        }
        if spot_ids
        else set()
    )
    base_url = str(request.base_url).rstrip("/")
    return [_serialize_spot(spot, upvoted_ids, base_url) for spot in spots]


@app.post("/spots", response_model=SpotResponse, status_code=status.HTTP_201_CREATED)
def create_spot(
    request: Request,
    payload: SpotCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    photo_uri = payload.photo_uri.strip() if payload.photo_uri and payload.photo_uri.strip() else None
    image_size_bytes = payload.image_size_bytes
    image_mime_type = payload.image_mime_type

    if not photo_uri and payload.photo_base64:
        decoded = _decode_base64_payload(payload.photo_base64)
        _, rel_path, detected_mime, saved_bytes = media_storage.save_image(decoded)
        photo_uri = rel_path
        image_size_bytes = saved_bytes
        image_mime_type = detected_mime

    area_id: str | None = None
    overseeing_official_id: str | None = None
    official_name = (
        payload.official_name.strip()
        if payload.official_name and payload.official_name.strip()
        else None
    )
    contractor_display_name: str | None = None

    if payload.latitude is not None and payload.longitude is not None:
        if _has_table(db, "areas"):
            spatial_cat = SPOT_TO_SPATIAL_CATEGORY.get(payload.category, "POTHOLE")
            matched_area, _ = find_matching_area(
                db=db,
                latitude=payload.latitude,
                longitude=payload.longitude,
                category=spatial_cat,  # type: ignore[arg-type]
            )
            if matched_area:
                area_id = matched_area.id
                overseeing_official_id = matched_area.overseeing_official_id
                entity_ids = [
                    eid
                    for eid in {
                        matched_area.overseeing_official_id,
                        matched_area.assigned_contractor_id,
                    }
                    if eid is not None
                ]
                if entity_ids and _has_table(db, "official_profiles"):
                    (
                        db.query(OfficialProfile)
                        .filter(OfficialProfile.id.in_(entity_ids))
                        .update(
                            {OfficialProfile.total_assigned: OfficialProfile.total_assigned + 1},
                            synchronize_session="fetch",
                        )
                    )
                    if matched_area.overseeing_official and not official_name:
                        official_name = matched_area.overseeing_official.name
                    if matched_area.assigned_contractor:
                        contractor_display_name = matched_area.assigned_contractor.name

    spot = Spot(
        reporter_id=current_user.id,
        area_id=area_id,
        overseeing_official_id=overseeing_official_id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        category=payload.category,
        status="OPEN",
        address=payload.address.strip() if payload.address and payload.address.strip() else None,
        latitude=payload.latitude,
        longitude=payload.longitude,
        gps_accuracy=payload.gps_accuracy,
        captured_at=payload.captured_at or datetime.now(timezone.utc),
        photo_uri=photo_uri,
        image_width=payload.image_width,
        image_height=payload.image_height,
        image_mime_type=image_mime_type,
        image_size_bytes=image_size_bytes,
        image_exif_json=payload.image_exif_json,
        official_name=official_name,
        contractor_display_name=contractor_display_name,
    )
    db.add(spot)
    db.flush()

    initial_update = SpotUpdate(
        spot_id=spot.id,
        author_id=current_user.id,
        status_from=None,
        status_to="OPEN",
        note="Reported via SnapSpot.",
    )
    db.add(initial_update)
    db.commit()
    db.refresh(spot)

    base_url = str(request.base_url).rstrip("/")
    return _serialize_spot(spot, set(), base_url)


@app.patch("/spots/{spot_id}/status", response_model=SpotResponse)
def update_spot_status(
    request: Request,
    spot_id: str,
    payload: SpotStatusUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role != "CONTRACTOR":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only contractor accounts can claim or resolve spots.",
        )

    spot = db.query(Spot).filter(Spot.id == spot_id).first()
    if not spot:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Spot not found.")

    proof_photo_uri = payload.proof_photo_uri
    if not proof_photo_uri and payload.proof_photo_base64:
        decoded = _decode_base64_payload(payload.proof_photo_base64)
        _, rel_path, _, _ = media_storage.save_image(decoded)
        proof_photo_uri = rel_path

    previous_status = spot.status
    spot.status = payload.status
    spot.assigned_contractor_id = current_user.id
    spot.contractor_display_name = current_user.company_or_party or current_user.full_name
    if payload.status == "RESOLVED":
        spot.resolved_at = datetime.now(timezone.utc)
        if proof_photo_uri:
            spot.after_photo_url = proof_photo_uri
        if previous_status != "RESOLVED" and spot.overseeing_official_id:
            if _has_table(db, "official_profiles"):
                (
                    db.query(OfficialProfile)
                    .filter(OfficialProfile.id == spot.overseeing_official_id)
                    .update(
                        {OfficialProfile.total_resolved: OfficialProfile.total_resolved + 1},
                        synchronize_session="fetch",
                    )
                )

    update_note = (
        payload.note.strip()
        if payload.note and payload.note.strip()
        else (
            "Contractor started work on this spot."
            if payload.status == "IN_PROGRESS"
            else "Marked as resolved by contractor."
        )
    )
    db.add(
        SpotUpdate(
            spot_id=spot.id,
            author_id=current_user.id,
            status_from=previous_status,
            status_to=payload.status,
            note=update_note,
            proof_photo_uri=proof_photo_uri,
        )
    )
    db.commit()
    db.refresh(spot)

    upvoted = (
        db.query(SpotUpvote)
        .filter(SpotUpvote.spot_id == spot.id, SpotUpvote.user_id == current_user.id)
        .first()
        is not None
    )
    base_url = str(request.base_url).rstrip("/")
    return _serialize_spot(spot, {spot.id} if upvoted else set(), base_url)


@app.post("/spots/{spot_id}/upvote", response_model=UpvoteToggleResponse)
def toggle_upvote(
    spot_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    spot = db.query(Spot).filter(Spot.id == spot_id).first()
    if not spot:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Spot not found.")

    existing = (
        db.query(SpotUpvote)
        .filter(SpotUpvote.spot_id == spot_id, SpotUpvote.user_id == current_user.id)
        .first()
    )

    if existing:
        db.delete(existing)
        spot.upvotes_count = max(0, spot.upvotes_count - 1)
        has_upvoted = False
    else:
        db.add(SpotUpvote(user_id=current_user.id, spot_id=spot_id))
        spot.upvotes_count += 1
        has_upvoted = True

    db.commit()
    return UpvoteToggleResponse(
        spot_id=spot.id,
        upvotes_count=spot.upvotes_count,
        has_upvoted=has_upvoted,
    )


@app.get("/spots/{spot_id}/updates", response_model=list[SpotUpdateResponse])
def list_spot_updates(
    spot_id: str,
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    spot = db.query(Spot).filter(Spot.id == spot_id).first()
    if not spot:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Spot not found.")

    updates = (
        db.query(SpotUpdate)
        .options(joinedload(SpotUpdate.author))
        .filter(SpotUpdate.spot_id == spot.id)
        .order_by(SpotUpdate.created_at.desc())
        .all()
    )
    return [
        SpotUpdateResponse(
            id=u.id,
            spot_id=u.spot_id,
            author_id=u.author_id,
            author_name=u.author.full_name,
            status_from=u.status_from,
            status_to=u.status_to,
            note=u.note,
            proof_photo_uri=u.proof_photo_uri,
            created_at=u.created_at,
        )
        for u in updates
    ]


@app.post(
    "/spots/{spot_id}/updates",
    response_model=SpotUpdateResponse,
    status_code=status.HTTP_201_CREATED,
)
def add_spot_comment(
    spot_id: str,
    payload: SpotCommentCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    spot = db.query(Spot).filter(Spot.id == spot_id).first()
    if not spot:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Spot not found.")

    entry = SpotUpdate(
        spot_id=spot.id,
        author_id=current_user.id,
        status_from=spot.status,
        status_to=spot.status,
        note=payload.note.strip(),
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)

    return SpotUpdateResponse(
        id=entry.id,
        spot_id=entry.spot_id,
        author_id=entry.author_id,
        author_name=current_user.full_name,
        status_from=entry.status_from,
        status_to=entry.status_to,
        note=entry.note,
        proof_photo_uri=entry.proof_photo_uri,
        created_at=entry.created_at,
    )
