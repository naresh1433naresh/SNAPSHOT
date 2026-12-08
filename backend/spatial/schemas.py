from typing import Literal
from pydantic import BaseModel, Field

ReportCategory = Literal["POTHOLE", "GARBAGE", "STREETLIGHT"]


class OfficialProfileInput(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    role: str = Field(..., min_length=1, max_length=40)
    constituency_or_ward: str = Field(..., min_length=1, max_length=160)
    license_or_govt_id: str | None = Field(default=None, max_length=80)
    is_claimed: bool = False
    is_verified: bool = False


class OfficialProfileSummary(BaseModel):
    id: str
    name: str
    role: str
    constituency_or_ward: str
    license_or_govt_id: str | None
    is_claimed: bool
    is_verified: bool
    total_assigned: int
    total_resolved: int

    model_config = {"from_attributes": True}


class AreaSummary(BaseModel):
    id: str
    name: str
    city: str
    issue_category: str | None
    overseeing_official_id: str | None
    assigned_contractor_id: str | None

    model_config = {"from_attributes": True}


class IngestStats(BaseModel):
    officials_inserted: int = 0
    officials_updated: int = 0
    areas_inserted: int = 0
    areas_updated: int = 0
    skipped: int = 0


class ReportLocationInput(BaseModel):
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    category: ReportCategory
    title: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=2000)


class MatchedReportResponse(BaseModel):
    report_id: str | None = None
    latitude: float
    longitude: float
    category: ReportCategory
    matched_by_category: bool
    area_id: str | None
    overseeing_official_id: str | None
    assigned_contractor_id: str | None
    area: AreaSummary | None
    overseeing_official: OfficialProfileSummary | None
    assigned_contractor: OfficialProfileSummary | None
