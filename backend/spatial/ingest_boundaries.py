"""Idempotent GeoJSON + Official/Tender ingestion script for PostgreSQL/PostGIS."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

from geoalchemy2.elements import WKTElement
from shapely import force_2d, make_valid
from shapely.geometry import GeometryCollection, MultiPolygon, Polygon, shape
from shapely.geometry.base import BaseGeometry
from sqlalchemy.orm import Session, load_only, sessionmaker

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from spatial.database import create_postgis_engine, get_postgis_url, init_postgis_schema
from spatial.models import Area, OfficialProfile
from spatial.schemas import IngestStats, OfficialProfileInput

SAMPLE_DIR = Path(__file__).resolve().parent / "sample_data"
DEFAULT_GEOJSON = SAMPLE_DIR / "noida_boundaries.geojson"
DEFAULT_OFFICIALS = SAMPLE_DIR / "noida_officials.json"


def normalize_to_multipolygon(geometry_dict: dict[str, Any]) -> MultiPolygon:
    """Convert any GeoJSON Polygon/MultiPolygon into a valid 2D MultiPolygon."""
    geom: BaseGeometry = shape(geometry_dict)
    geom = force_2d(geom)
    if not geom.is_valid:
        geom = make_valid(geom)

    if isinstance(geom, Polygon):
        return MultiPolygon([geom])

    if isinstance(geom, MultiPolygon):
        return geom

    if isinstance(geom, GeometryCollection):
        polygons = [g for g in geom.geoms if isinstance(g, Polygon) and not g.is_empty]
        for g in geom.geoms:
            if isinstance(g, MultiPolygon):
                polygons.extend([p for p in g.geoms if not p.is_empty])
        if polygons:
            return MultiPolygon(polygons)

    raise ValueError(f"Unsupported geometry type for Area boundary: {geom.geom_type}")


def _natural_key(name: str, role: str, constituency: str) -> tuple[str, str, str]:
    return (name.strip().lower(), role.strip().upper(), constituency.strip().lower())


def upsert_official(
    db: Session,
    payload: OfficialProfileInput,
    by_govt_id: dict[str, OfficialProfile],
    by_natural: dict[tuple[str, str, str], OfficialProfile],
) -> tuple[OfficialProfile, bool]:
    """Upsert an OfficialProfile idempotently. Returns (profile, inserted)."""
    govt_id = payload.license_or_govt_id.strip() if payload.license_or_govt_id else None
    nat_key = _natural_key(payload.name, payload.role, payload.constituency_or_ward)

    existing: OfficialProfile | None = None
    if govt_id and govt_id in by_govt_id:
        existing = by_govt_id[govt_id]
    elif nat_key in by_natural:
        existing = by_natural[nat_key]
    else:
        if govt_id:
            existing = (
                db.query(OfficialProfile)
                .filter(OfficialProfile.license_or_govt_id == govt_id)
                .first()
            )
        if existing is None:
            existing = (
                db.query(OfficialProfile)
                .filter(
                    OfficialProfile.name == payload.name.strip(),
                    OfficialProfile.role == payload.role.strip().upper(),
                    OfficialProfile.constituency_or_ward == payload.constituency_or_ward.strip(),
                )
                .first()
            )

    if existing is not None:
        existing.name = payload.name.strip()
        existing.role = payload.role.strip().upper()
        existing.constituency_or_ward = payload.constituency_or_ward.strip()
        if govt_id:
            existing.license_or_govt_id = govt_id
        existing.is_claimed = payload.is_claimed
        existing.is_verified = payload.is_verified
        if existing.license_or_govt_id:
            by_govt_id[existing.license_or_govt_id] = existing
        by_natural[nat_key] = existing
        return existing, False

    created = OfficialProfile(
        name=payload.name.strip(),
        role=payload.role.strip().upper(),
        constituency_or_ward=payload.constituency_or_ward.strip(),
        license_or_govt_id=govt_id,
        is_claimed=payload.is_claimed,
        is_verified=payload.is_verified,
    )
    db.add(created)
    db.flush()
    if created.license_or_govt_id:
        by_govt_id[created.license_or_govt_id] = created
    by_natural[nat_key] = created
    return created, True


def _resolve_entity_id(
    ref: str | None,
    by_govt_id: dict[str, OfficialProfile],
    by_name: dict[str, OfficialProfile],
) -> str | None:
    if not ref or not str(ref).strip():
        return None
    key = str(ref).strip()
    if key in by_govt_id:
        return by_govt_id[key].id
    if key.lower() in by_name:
        return by_name[key.lower()].id
    return None


def ingest_from_payload(
    db: Session,
    geojson_data: dict[str, Any],
    official_records: list[dict[str, Any]] | None = None,
) -> IngestStats:
    """Idempotently upsert officials and bulk-insert/update GeoJSON Area polygons."""
    stats = IngestStats()
    by_govt_id: dict[str, OfficialProfile] = {}
    by_natural: dict[tuple[str, str, str], OfficialProfile] = {}
    by_name: dict[str, OfficialProfile] = {}

    for existing_official in db.query(OfficialProfile).all():
        if existing_official.license_or_govt_id:
            by_govt_id[existing_official.license_or_govt_id] = existing_official
        by_natural[
            _natural_key(
                existing_official.name,
                existing_official.role,
                existing_official.constituency_or_ward,
            )
        ] = existing_official
        by_name[existing_official.name.strip().lower()] = existing_official

    for raw_official in official_records or []:
        parsed = OfficialProfileInput.model_validate(raw_official)
        profile, inserted = upsert_official(db, parsed, by_govt_id, by_natural)
        by_name[profile.name.strip().lower()] = profile
        if inserted:
            stats.officials_inserted += 1
        else:
            stats.officials_updated += 1

    existing_areas_by_key: dict[tuple[str, str, str | None], Area] = {
        (
            area.name.strip().lower(),
            area.city.strip().lower(),
            area.issue_category.strip().upper() if area.issue_category else None,
        ): area
        for area in db.query(Area)
        .options(load_only(Area.id, Area.name, Area.city, Area.issue_category))
        .all()
    }

    new_areas: list[Area] = []
    seen_area_keys: set[tuple[str, str, str | None]] = set()

    for feature in geojson_data.get("features", []):
        geometry_dict = feature.get("geometry")
        props = feature.get("properties") or {}
        raw_name = props.get("name") or props.get("ward_name") or props.get("constituency")
        raw_city = props.get("city") or "Unknown"

        if not geometry_dict or not raw_name:
            stats.skipped += 1
            continue

        name = str(raw_name).strip()
        city = str(raw_city).strip()
        raw_cat = props.get("issue_category")
        issue_category = str(raw_cat).strip().upper() if raw_cat else None

        dedup_key = (name.lower(), city.lower(), issue_category)
        if dedup_key in seen_area_keys:
            stats.skipped += 1
            continue
        seen_area_keys.add(dedup_key)

        try:
            multipolygon = normalize_to_multipolygon(geometry_dict)
        except ValueError:
            stats.skipped += 1
            continue

        overseeing_id = _resolve_entity_id(
            props.get("overseeing_official_id") or props.get("overseeing_official_name"),
            by_govt_id,
            by_name,
        )
        contractor_id = _resolve_entity_id(
            props.get("assigned_contractor_id") or props.get("assigned_contractor_name"),
            by_govt_id,
            by_name,
        )
        boundary_wkt = WKTElement(multipolygon.wkt, srid=4326)

        existing_area = existing_areas_by_key.get(dedup_key)
        if existing_area is not None:
            existing_area.boundary = boundary_wkt
            existing_area.overseeing_official_id = overseeing_id
            existing_area.assigned_contractor_id = contractor_id
            stats.areas_updated += 1
        else:
            new_areas.append(
                Area(
                    name=name,
                    city=city,
                    issue_category=issue_category,
                    overseeing_official_id=overseeing_id,
                    assigned_contractor_id=contractor_id,
                    boundary=boundary_wkt,
                )
            )
            stats.areas_inserted += 1

    if new_areas:
        db.add_all(new_areas)

    db.commit()
    return stats


def ingest_files(
    db: Session,
    geojson_path: Path,
    officials_path: Path | None = None,
) -> IngestStats:
    """Load GeoJSON and optional officials JSON from disk and ingest into PostGIS."""
    geojson_data = json.loads(geojson_path.read_text(encoding="utf-8"))
    official_records = (
        json.loads(officials_path.read_text(encoding="utf-8"))
        if officials_path and officials_path.exists()
        else None
    )
    return ingest_from_payload(db, geojson_data, official_records)


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Ingest GeoJSON ward/constituency boundaries and official profiles into PostGIS."
    )
    parser.add_argument("--geojson", type=Path, default=DEFAULT_GEOJSON)
    parser.add_argument("--officials", type=Path, default=DEFAULT_OFFICIALS)
    parser.add_argument("--database-url", type=str, default=None)
    args = parser.parse_args()

    engine = create_postgis_engine(args.database_url or get_postgis_url())
    init_postgis_schema(engine)
    session_local = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    with session_local() as db:
        stats = ingest_files(db, args.geojson, args.officials)
        print(stats.model_dump_json(indent=2))


if __name__ == "__main__":
    main()
