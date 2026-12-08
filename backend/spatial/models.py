from datetime import datetime, timezone
from uuid import uuid4
from geoalchemy2 import Geometry
from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from .database import SpatialBase


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def new_uuid() -> str:
    return str(uuid4())


class OfficialProfile(SpatialBase):
    """Responsible government official or contractor profile."""

    __tablename__ = "official_profiles"
    __table_args__ = (
        UniqueConstraint(
            "name",
            "role",
            "constituency_or_ward",
            name="uq_official_name_role_constituency",
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    role: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    constituency_or_ward: Mapped[str] = mapped_column(String(160), nullable=False)
    license_or_govt_id: Mapped[str | None] = mapped_column(
        String(80), unique=True, index=True, nullable=True
    )
    is_claimed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    total_assigned: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_resolved: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    overseen_areas: Mapped[list["Area"]] = relationship(
        back_populates="overseeing_official",
        foreign_keys="Area.overseeing_official_id",
    )
    contracted_areas: Mapped[list["Area"]] = relationship(
        back_populates="assigned_contractor",
        foreign_keys="Area.assigned_contractor_id",
    )


class Area(SpatialBase):
    """Geographic ward, constituency, or category-specific boundary in PostGIS (SRID 4326)."""

    __tablename__ = "areas"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    name: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    city: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    issue_category: Mapped[str | None] = mapped_column(
        String(40), nullable=True, index=True
    )
    overseeing_official_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("official_profiles.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    assigned_contractor_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("official_profiles.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    # GeoAlchemy2 automatically creates a PostGIS GIST spatial index when spatial_index=True.
    boundary: Mapped[object] = mapped_column(
        Geometry(geometry_type="MULTIPOLYGON", srid=4326, spatial_index=True),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    overseeing_official: Mapped["OfficialProfile | None"] = relationship(
        back_populates="overseen_areas",
        foreign_keys=[overseeing_official_id],
    )
    assigned_contractor: Mapped["OfficialProfile | None"] = relationship(
        back_populates="contracted_areas",
        foreign_keys=[assigned_contractor_id],
    )


class SpatialReport(SpatialBase):
    """Citizen report linked to a matched PostGIS Area and responsible entities."""

    __tablename__ = "spatial_reports"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    category: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    location: Mapped[object] = mapped_column(
        Geometry(geometry_type="POINT", srid=4326, spatial_index=True),
        nullable=False,
    )
    area_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("areas.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    overseeing_official_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("official_profiles.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    assigned_contractor_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("official_profiles.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )

    area: Mapped["Area | None"] = relationship()
    overseeing_official: Mapped["OfficialProfile | None"] = relationship(
        foreign_keys=[overseeing_official_id]
    )
    assigned_contractor: Mapped["OfficialProfile | None"] = relationship(
        foreign_keys=[assigned_contractor_id]
    )
