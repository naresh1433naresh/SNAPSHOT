"""Spatial query and transactional assignment service for citizen reports."""

from __future__ import annotations

from geoalchemy2.elements import WKTElement
from sqlalchemy import case, func, or_
from sqlalchemy.orm import Session

from .models import Area, OfficialProfile, SpatialReport
from .schemas import (
    AreaSummary,
    MatchedReportResponse,
    OfficialProfileSummary,
    ReportCategory,
    ReportLocationInput,
)


def build_point_wkt(longitude: float, latitude: float) -> WKTElement:
    """Build an SRID 4326 WKT POINT(longitude latitude) for PostGIS spatial queries."""
    return WKTElement(f"POINT({longitude} {latitude})", srid=4326)


def find_matching_area(
    db: Session,
    latitude: float,
    longitude: float,
    category: ReportCategory,
) -> tuple[Area | None, bool]:
    """
    Find the containing Area polygon in PostGIS using ST_Contains.

    Category-specific boundaries (issue_category == category) take precedence over
    general ward/constituency polygons (issue_category IS NULL).
    """
    point_geom = build_point_wkt(longitude=longitude, latitude=latitude)
    category_priority = case((Area.issue_category == category, 0), else_=1)

    matched_area = (
        db.query(Area)
        .filter(
            func.ST_Contains(Area.boundary, point_geom),
            or_(Area.issue_category == category, Area.issue_category.is_(None)),
        )
        .order_by(category_priority.asc())
        .first()
    )

    if matched_area is None:
        return None, False

    return matched_area, matched_area.issue_category == category


def connect_report_to_entity(
    db: Session,
    payload: ReportLocationInput,
    persist_report: bool = True,
) -> MatchedReportResponse:
    """
    Match report coordinates to an Area, link responsible entities, and atomically
    increment total_assigned on matched OfficialProfile record(s) in one transaction.
    """
    matched_area, matched_by_category = find_matching_area(
        db=db,
        latitude=payload.latitude,
        longitude=payload.longitude,
        category=payload.category,
    )

    area_id = matched_area.id if matched_area else None
    overseeing_official_id = matched_area.overseeing_official_id if matched_area else None
    assigned_contractor_id = matched_area.assigned_contractor_id if matched_area else None

    report_id: str | None = None
    if persist_report:
        report = SpatialReport(
            title=(payload.title or f"{payload.category.title()} Report").strip(),
            description=payload.description.strip() if payload.description else None,
            category=payload.category,
            latitude=payload.latitude,
            longitude=payload.longitude,
            location=build_point_wkt(payload.longitude, payload.latitude),
            area_id=area_id,
            overseeing_official_id=overseeing_official_id,
            assigned_contractor_id=assigned_contractor_id,
        )
        db.add(report)
        db.flush()
        report_id = report.id

    entity_ids = [
        eid
        for eid in {overseeing_official_id, assigned_contractor_id}
        if eid is not None
    ]
    if entity_ids:
        (
            db.query(OfficialProfile)
            .filter(OfficialProfile.id.in_(entity_ids))
            .update(
                {OfficialProfile.total_assigned: OfficialProfile.total_assigned + 1},
                synchronize_session="fetch",
            )
        )

    db.commit()

    profiles_by_id: dict[str, OfficialProfile] = {}
    if entity_ids:
        profiles = (
            db.query(OfficialProfile)
            .filter(OfficialProfile.id.in_(entity_ids))
            .all()
        )
        profiles_by_id = {p.id: p for p in profiles}

    overseeing_official = (
        profiles_by_id.get(overseeing_official_id) if overseeing_official_id else None
    )
    assigned_contractor = (
        profiles_by_id.get(assigned_contractor_id) if assigned_contractor_id else None
    )

    return MatchedReportResponse(
        report_id=report_id,
        latitude=payload.latitude,
        longitude=payload.longitude,
        category=payload.category,
        matched_by_category=matched_by_category,
        area_id=area_id,
        overseeing_official_id=overseeing_official_id,
        assigned_contractor_id=assigned_contractor_id,
        area=AreaSummary.model_validate(matched_area) if matched_area else None,
        overseeing_official=(
            OfficialProfileSummary.model_validate(overseeing_official)
            if overseeing_official
            else None
        ),
        assigned_contractor=(
            OfficialProfileSummary.model_validate(assigned_contractor)
            if assigned_contractor
            else None
        ),
    )
