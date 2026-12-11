import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from uuid import uuid4
import bcrypt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from sqlalchemy.orm import Session

from config import get_settings
from database import get_db
from models import User, UserSession

bearer_scheme = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))


def _hash_refresh_token(refresh_token: str) -> str:
    return hashlib.sha256(refresh_token.encode("utf-8")).hexdigest()


def _encode_access_token(user: User, jti: str, expires_at: datetime) -> str:
    settings = get_settings()
    payload = {
        "sub": user.id,
        "role": user.role,
        "jti": jti,
        "exp": int(expires_at.timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def create_user_session_tokens(db: Session, user: User) -> tuple[str, str]:
    """Create short-lived access JWT and persistent rotating refresh token."""
    settings = get_settings()
    now = datetime.now(timezone.utc)
    access_expires = now + timedelta(minutes=settings.access_token_expire_minutes)
    refresh_expires = now + timedelta(days=settings.refresh_token_expire_days)
    jti = str(uuid4())
    refresh_token = secrets.token_urlsafe(48)

    session_row = UserSession(
        user_id=user.id,
        token_jti=jti,
        refresh_token_hash=_hash_refresh_token(refresh_token),
        expires_at=refresh_expires,
    )
    db.add(session_row)
    db.flush()

    access_token = _encode_access_token(user, jti, access_expires)
    return access_token, refresh_token


def create_user_session_token(db: Session, user: User) -> str:
    """Compatibility helper returning only the access token."""
    access_token, _ = create_user_session_tokens(db, user)
    return access_token


def rotate_refresh_session(db: Session, refresh_token: str) -> tuple[User, str, str]:
    """Validate a refresh token, rotate session credentials, and issue new tokens."""
    settings = get_settings()
    token_hash = _hash_refresh_token(refresh_token.strip())
    session_row = (
        db.query(UserSession)
        .filter(UserSession.refresh_token_hash == token_hash)
        .first()
    )
    if not session_row or session_row.revoked_at is not None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or revoked refresh token.",
        )

    now = datetime.now(timezone.utc)
    expires_at = session_row.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < now:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token expired. Please log in again.",
        )

    user = db.query(User).filter(User.id == session_row.user_id, User.is_active.is_(True)).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account not found or inactive.",
        )

    new_jti = str(uuid4())
    new_refresh = secrets.token_urlsafe(48)
    session_row.token_jti = new_jti
    session_row.refresh_token_hash = _hash_refresh_token(new_refresh)
    session_row.expires_at = now + timedelta(days=settings.refresh_token_expire_days)
    db.commit()

    access_token = _encode_access_token(
        user,
        new_jti,
        now + timedelta(minutes=settings.access_token_expire_minutes),
    )
    return user, access_token, new_refresh


def _decode_session(
    credentials: HTTPAuthorizationCredentials | None,
    db: Session,
) -> tuple[User, UserSession]:
    settings = get_settings()
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials were not provided.",
        )

    try:
        payload = jwt.decode(
            credentials.credentials,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
        )
        user_id = payload.get("sub")
        jti = payload.get("jti")
        if not user_id or not jti:
            raise ValueError("Missing claims")
    except (JWTError, ValueError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token.",
        )

    session_row = (
        db.query(UserSession)
        .filter(UserSession.token_jti == jti, UserSession.user_id == user_id)
        .first()
    )
    if not session_row or session_row.revoked_at is not None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session has been revoked. Please log in again.",
        )

    expires_at = session_row.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired. Please log in again.",
        )

    user = db.query(User).filter(User.id == user_id, User.is_active.is_(True)).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account not found or inactive.",
        )

    return user, session_row


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    user, _ = _decode_session(credentials, db)
    return user


def get_current_session(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> tuple[User, UserSession]:
    return _decode_session(credentials, db)
