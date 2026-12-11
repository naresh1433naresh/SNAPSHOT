"""Verification suite for SnapSpot PostGIS models, GeoJSON ingestion, and spatial matching."""

from __future__ import annotations

import sys
from pathlib import Path
from fastapi.testclient import TestClient
from geoalchemy2.elements import WKTElement
from shapely import wkb, wkt
from sqlalchemy import case, create_engine, event, func, or_
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from sqlalchemy.schema import CreateIndex, CreateTable

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from main import app  # noqa: E402
from models import User  # noqa: E402
from security import get_current_user  # noqa: E402
from spatial.database import SpatialBase, get_postgis_db  # noqa: E402
from spatial.ingest_boundaries import (  # noqa: E402
    DEFAULT_GEOJSON,
    DEFAULT_OFFICIALS,
    ingest_files,
    normalize_to_multipolygon,
)
from spatial.models import Area, OfficialProfile, SpatialReport  # noqa: E402
from spatial.schemas import ReportLocationInput  # noqa: E402
from spatial.service import build_point_wkt, connect_report_to_entity  # noqa: E402


def _parse_geom(raw: str | bytes):
    if isinstance(raw, bytes):
        return wkb.loads(raw)
    text = raw.strip()
    if text.startswith("SRID="):
        text = text.split(";", 1)[1]
    try:
        return wkb.loads(bytes.fromhex(text))
    except ValueError:
        return wkt.loads(text)


def _sqlite_st_contains(boundary_raw, point_raw) -> int:
    if boundary_raw is None or point_raw is None:
        return 0
    poly = _parse_geom(boundary_raw)
    pt = _parse_geom(point_raw)
    return 1 if poly.contains(pt) else 0


def test_geometry_normalization() -> None:
    polygon_geojson = {
        "type": "Polygon",
        "coordinates": [
            [[77.35, 28.61, 10.0], [77.37, 28.61, 10.0], [77.37, 28.63, 10.0], [77.35, 28.61, 10.0]]
        ],
    }
    mp = normalize_to_multipolygon(polygon_geojson)
    assert mp.geom_type == "MultiPolygon"
    assert not mp.has_z

    gc_geojson = {
        "type": "GeometryCollection",
        "geometries": [polygon_geojson],
    }
    mp_gc = normalize_to_multipolygon(gc_geojson)
    assert mp_gc.geom_type == "MultiPolygon"

    try:
        normalize_to_multipolygon({"type": "Point", "coordinates": [77.35, 28.61]})
        raise AssertionError("Expected ValueError for Point geometry")
    except ValueError:
        pass


def test_postgis_ddl_and_query_compilation() -> None:
    pg = postgresql.dialect()
    area_ddl = str(CreateTable(Area.__table__).compile(dialect=pg))
    assert "geometry(MULTIPOLYGON,4326)" in area_ddl
    assert "overseeing_official_id" in area_ddl
    assert "assigned_contractor_id" in area_ddl

    gist_indexes = [
        str(CreateIndex(idx).compile(dialect=pg))
        for idx in Area.__table__.indexes
    ]
    assert any("USING gist (boundary)" in sql for sql in gist_indexes), gist_indexes

    point_geom = build_point_wkt(77.365, 28.627)
    category_priority = case((Area.issue_category == "POTHOLE", 0), else_=1)
    stmt = (
        Area.__table__.select()
        .where(
            func.ST_Contains(Area.boundary, point_geom),
            or_(Area.issue_category == "POTHOLE", Area.issue_category.is_(None)),
        )
        .order_by(category_priority.asc())
    )
    compiled = str(stmt.compile(dialect=pg))
    assert "ST_Contains(areas.boundary" in compiled
    assert "areas.issue_category IS NULL" in compiled


def _create_spatial_sqlite_session():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(engine, "connect")
    def _register_spatial_funcs(dbapi_conn, _conn_record):
        dbapi_conn.create_function("ST_Contains", 2, _sqlite_st_contains)
        dbapi_conn.create_function("ST_GeomFromText", 2, lambda text, _srid: text)
        dbapi_conn.create_function("GeomFromEWKT", 1, lambda x: x)
        dbapi_conn.create_function(
            "AsEWKB",
            1,
            lambda x: wkt.loads(x.split(";", 1)[-1]).wkb if isinstance(x, str) else x,
        )
        dbapi_conn.create_function("RecoverGeometryColumn", 5, lambda *args: 1)
        dbapi_conn.create_function("DiscardGeometryColumn", 2, lambda *args: 1)

    # Create tables using plain SQLite DDL without SpatiaLite C-extension calls.
    with engine.begin() as conn:
        conn.exec_driver_sql(
            """
            CREATE TABLE official_profiles (
                id VARCHAR(36) PRIMARY KEY,
                name VARCHAR(160) NOT NULL,
                role VARCHAR(40) NOT NULL,
                constituency_or_ward VARCHAR(160) NOT NULL,
                license_or_govt_id VARCHAR(80) UNIQUE,
                is_claimed BOOLEAN NOT NULL DEFAULT 0,
                is_verified BOOLEAN NOT NULL DEFAULT 0,
                total_assigned INTEGER NOT NULL DEFAULT 0,
                total_resolved INTEGER NOT NULL DEFAULT 0,
                created_at DATETIME NOT NULL,
                updated_at DATETIME NOT NULL
            )
            """
        )
        conn.exec_driver_sql(
            """
            CREATE TABLE areas (
                id VARCHAR(36) PRIMARY KEY,
                name VARCHAR(160) NOT NULL,
                city VARCHAR(120) NOT NULL,
                issue_category VARCHAR(40),
                overseeing_official_id VARCHAR(36) REFERENCES official_profiles(id),
                assigned_contractor_id VARCHAR(36) REFERENCES official_profiles(id),
                boundary TEXT NOT NULL,
                created_at DATETIME NOT NULL,
                updated_at DATETIME NOT NULL
            )
            """
        )
        conn.exec_driver_sql(
            """
            CREATE TABLE spatial_reports (
                id VARCHAR(36) PRIMARY KEY,
                title VARCHAR(160) NOT NULL,
                description TEXT,
                category VARCHAR(40) NOT NULL,
                latitude FLOAT NOT NULL,
                longitude FLOAT NOT NULL,
                location TEXT NOT NULL,
                area_id VARCHAR(36) REFERENCES areas(id),
                overseeing_official_id VARCHAR(36) REFERENCES official_profiles(id),
                assigned_contractor_id VARCHAR(36) REFERENCES official_profiles(id),
                created_at DATETIME NOT NULL
            )
            """
        )

    return engine, sessionmaker(autocommit=False, autoflush=False, bind=engine)


def test_idempotent_ingestion_and_spatial_matching() -> None:
    engine, SessionFactory = _create_spatial_sqlite_session()

    # Patch WKTElement bind processing for the SQLite unit-test shim.
    orig_bind = WKTElement.__str__
    assert callable(orig_bind)

    with SessionFactory() as db:
        # 1. Initial ingest
        stats1 = ingest_files(db, DEFAULT_GEOJSON, DEFAULT_OFFICIALS)
        assert stats1.officials_inserted == 5, stats1
        assert stats1.areas_inserted == 3, stats1
        assert stats1.skipped == 0, stats1

        # 2. Idempotent re-run creates zero duplicates
        stats2 = ingest_files(db, DEFAULT_GEOJSON, DEFAULT_OFFICIALS)
        assert stats2.officials_inserted == 0, stats2
        assert stats2.officials_updated == 5, stats2
        assert stats2.areas_inserted == 0, stats2
        assert stats2.areas_updated == 3, stats2

        assert db.query(OfficialProfile).count() == 5
        assert db.query(Area).count() == 3

        # 3. Category-specific match in Sector 62 (POTHOLE)
        matched = connect_report_to_entity(
            db,
            ReportLocationInput(
                latitude=28.627,
                longitude=77.365,
                category="POTHOLE",
                title="Sector 62 Main Road Pothole",
            ),
        )
        assert matched.matched_by_category is True
        assert matched.area is not None and matched.area.name == "Sector 62"
        assert matched.overseeing_official is not None
        assert matched.overseeing_official.name == "Dr. Mahesh Sharma"
        assert matched.overseeing_official.total_assigned == 1
        assert matched.assigned_contractor is not None
        assert matched.assigned_contractor.name == "R.K. Infra"
        assert matched.assigned_contractor.total_assigned == 1

        # 4. General polygon fallback in Knowledge Park III (contractor unmapped -> None)
        fallback = connect_report_to_entity(
            db,
            ReportLocationInput(
                latitude=28.475,
                longitude=77.482,
                category="STREETLIGHT",
            ),
        )
        assert fallback.matched_by_category is False
        assert fallback.area is not None and fallback.area.name == "Knowledge Park III"
        assert fallback.overseeing_official is not None
        assert fallback.overseeing_official.name == "Pankaj Singh"
        assert fallback.overseeing_official.total_assigned == 1
        assert fallback.assigned_contractor_id is None
        assert fallback.assigned_contractor is None

        # 5. Unmatched coordinates outside all boundaries
        unmatched = connect_report_to_entity(
            db,
            ReportLocationInput(latitude=28.10, longitude=77.10, category="GARBAGE"),
        )
        assert unmatched.area_id is None
        assert unmatched.overseeing_official_id is None
        assert unmatched.assigned_contractor_id is None

        assert db.query(SpatialReport).count() == 3

    # 6. FastAPI router integration check
    def override_pg_db():
        with SessionFactory() as session:
            yield session

    def override_user():
        return User(
            id="test-user-1",
            full_name="Test Citizen",
            phone="+91 90000 00099",
            password_hash="x",
            role="CITIZEN",
            is_active=True,
        )

    app.dependency_overrides[get_postgis_db] = override_pg_db
    try:
        with TestClient(app) as client:
            unauth = client.get("/spatial/areas")
            assert unauth.status_code == 401

            app.dependency_overrides[get_current_user] = override_user
            res = client.post(
                "/spatial/match-report",
                json={"latitude": 28.589, "longitude": 77.340, "category": "GARBAGE"},
            )
            assert res.status_code == 201, res.text
            body = res.json()
            assert body["area"]["name"] == "Ward 14"
            assert body["assigned_contractor"]["name"] == "Noida CleanTech"
            assert body["assigned_contractor"]["total_assigned"] == 1

            areas_res = client.get("/spatial/areas")
            assert areas_res.status_code == 200 and len(areas_res.json()) == 3

            officials_res = client.get("/spatial/officials")
            assert officials_res.status_code == 200 and len(officials_res.json()) == 5
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


if __name__ == "__main__":
    assert SpatialBase is not None
    test_geometry_normalization()
    test_postgis_ddl_and_query_compilation()
    test_idempotent_ingestion_and_spatial_matching()
    print("ALL_SPATIAL_TESTS_PASSED")
