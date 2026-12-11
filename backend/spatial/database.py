from collections.abc import Generator
from functools import lru_cache
import os
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

DEFAULT_POSTGIS_URL = "postgresql+psycopg2://postgres:postgres@localhost:5432/snapspot"


class SpatialBase(DeclarativeBase):
    """Declarative base for PostgreSQL/PostGIS spatial models."""


def get_postgis_url() -> str:
    return (
        os.getenv("POSTGIS_DATABASE_URL")
        or os.getenv("DATABASE_URL")
        or DEFAULT_POSTGIS_URL
    )


@lru_cache(maxsize=4)
def _cached_engine_and_sessionmaker(target_url: str) -> tuple[Engine, sessionmaker]:
    engine = create_engine(target_url, pool_pre_ping=True, future=True)
    return engine, sessionmaker(autocommit=False, autoflush=False, bind=engine)


def create_postgis_engine(url: str | None = None) -> Engine:
    target_url = url or get_postgis_url()
    engine, _ = _cached_engine_and_sessionmaker(target_url)
    return engine


def init_postgis_schema(engine: Engine) -> None:
    """Ensure the PostGIS extension and spatial tables/indexes exist."""
    from . import models  # noqa: F401

    with engine.begin() as conn:
        if conn.dialect.name == "postgresql":
            conn.execute(text("CREATE EXTENSION IF NOT EXISTS postgis"))
    SpatialBase.metadata.create_all(bind=engine)


def get_postgis_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a pooled PostgreSQL/PostGIS SQLAlchemy session."""
    _, session_local = _cached_engine_and_sessionmaker(get_postgis_url())
    db = session_local()
    try:
        yield db
    finally:
        db.close()
