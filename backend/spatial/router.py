"""FastAPI router exposing PostGIS area matching and official/area read endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from .database import get_postgis_db
from .models import Area, OfficialProfile
from .schemas import (
    AreaSummary,
    MatchedReportResponse,
    OfficialProfileSummary,
    ReportLocationInput,
)
from .service import connect_report_to_entity

router = APIRouter(prefix="/spatial", tags=["spatial"])


@router.post(
    "/match-report",
    response_model=MatchedReportResponse,
    status_code=status.HTTP_201_CREATED,
)
def match_report_location(
    payload: ReportLocationInput,
    db: Session = Depends(get_postgis_db),
) -> MatchedReportResponse:
    """Match GPS coordinates + category to a PostGIS Area and assign official/contractor."""
    return connect_report_to_entity(db=db, payload=payload, persist_report=True)


@router.get("/areas", response_model=list[AreaSummary])
def list_areas(db: Session = Depends(get_postgis_db)) -> list[AreaSummary]:
    """List ingested geographic boundaries and their linked official/contractor IDs."""
    areas = db.query(Area).order_by(Area.city.asc(), Area.name.asc()).all()
    return [AreaSummary.model_validate(a) for a in areas]


@router.get("/officials", response_model=list[OfficialProfileSummary])
def list_officials(db: Session = Depends(get_postgis_db)) -> list[OfficialProfileSummary]:
    """List official and contractor profiles with assigned/resolved metrics."""
    officials = (
        db.query(OfficialProfile)
        .order_by(OfficialProfile.total_assigned.desc(), OfficialProfile.name.asc())
        .all()
    )
    return [OfficialProfileSummary.model_validate(o) for o in officials]
