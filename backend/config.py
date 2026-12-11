"""Centralized environment-driven configuration for SnapSpot backend."""

from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache

DEV_FALLBACK_JWT_SECRET = "snapspot-local-dev-secret-key-change-me"


@dataclass(frozen=True)
class Settings:
    app_env: str
    jwt_secret_key: str
    jwt_algorithm: str
    access_token_expire_minutes: int
    refresh_token_expire_days: int
    cors_allow_origins: list[str]
    dev_seed: bool
    media_storage_backend: str
    cdn_base_url: str | None
    max_upload_bytes: int
    rate_limit_auth_max: int
    rate_limit_upload_max: int
    rate_limit_window_seconds: int

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"


def _parse_bool(raw: str | None, default: bool) -> bool:
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    app_env = os.getenv("APP_ENV", "development").strip().lower()
    raw_secret = os.getenv("SNAPSPOT_JWT_SECRET", "").strip()

    if app_env == "production" and (not raw_secret or raw_secret == DEV_FALLBACK_JWT_SECRET):
        raise RuntimeError(
            "SNAPSPOT_JWT_SECRET must be set to a strong non-default secret in production."
        )

    jwt_secret_key = raw_secret or DEV_FALLBACK_JWT_SECRET

    raw_origins = os.getenv("CORS_ALLOW_ORIGINS", "").strip()
    if raw_origins:
        cors_origins = [o.strip() for o in raw_origins.split(",") if o.strip()]
    elif app_env == "production":
        cors_origins = []
    else:
        cors_origins = ["*"]

    return Settings(
        app_env=app_env,
        jwt_secret_key=jwt_secret_key,
        jwt_algorithm="HS256",
        access_token_expire_minutes=int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60")),
        refresh_token_expire_days=int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", "30")),
        cors_allow_origins=cors_origins,
        dev_seed=_parse_bool(os.getenv("DEV_SEED"), default=(app_env != "production")),
        media_storage_backend=os.getenv("MEDIA_STORAGE_BACKEND", "local").strip().lower(),
        cdn_base_url=os.getenv("CDN_BASE_URL", "").strip().rstrip("/") or None,
        max_upload_bytes=int(os.getenv("MAX_UPLOAD_BYTES", str(10 * 1024 * 1024))),
        rate_limit_auth_max=int(os.getenv("RATE_LIMIT_AUTH_MAX", "20")),
        rate_limit_upload_max=int(os.getenv("RATE_LIMIT_UPLOAD_MAX", "30")),
        rate_limit_window_seconds=int(os.getenv("RATE_LIMIT_WINDOW_SECONDS", "60")),
    )
