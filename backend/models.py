from datetime import datetime, timezone
from uuid import uuid4
from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def new_uuid() -> str:
    return str(uuid4())


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    phone: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    email: Mapped[str | None] = mapped_column(String(255), unique=True, index=True, nullable=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False)  # CITIZEN | CONTRACTOR
    company_or_party: Mapped[str | None] = mapped_column(String(160), nullable=True)
    license_or_govt_id: Mapped[str | None] = mapped_column(String(80), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    sessions: Mapped[list["UserSession"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    reported_spots: Mapped[list["Spot"]] = relationship(
        back_populates="reporter", foreign_keys="Spot.reporter_id"
    )
    assigned_spots: Mapped[list["Spot"]] = relationship(
        back_populates="assigned_contractor", foreign_keys="Spot.assigned_contractor_id"
    )


class UserSession(Base):
    __tablename__ = "sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    token_jti: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    refresh_token_hash: Mapped[str | None] = mapped_column(
        String(128), unique=True, index=True, nullable=True
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    user: Mapped["User"] = relationship(back_populates="sessions")


class Spot(Base):
    __tablename__ = "spots"
    __table_args__ = (
        Index("ix_spots_status_created_at", "status", "created_at"),
        Index("ix_spots_contractor_status", "assigned_contractor_id", "status"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    reporter_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    area_id: Mapped[str | None] = mapped_column(String(36), index=True, nullable=True)
    overseeing_official_id: Mapped[str | None] = mapped_column(
        String(36), index=True, nullable=True
    )
    assigned_contractor_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), index=True, nullable=True
    )
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(50), default="ROAD", nullable=False)
    status: Mapped[str] = mapped_column(String(30), default="OPEN", index=True, nullable=False)
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    gps_accuracy: Mapped[float | None] = mapped_column(Float, nullable=True)
    captured_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    address: Mapped[str | None] = mapped_column(String(255), nullable=True)
    photo_uri: Mapped[str | None] = mapped_column(Text, nullable=True)
    image_width: Mapped[int | None] = mapped_column(Integer, nullable=True)
    image_height: Mapped[int | None] = mapped_column(Integer, nullable=True)
    image_mime_type: Mapped[str | None] = mapped_column(String(64), nullable=True)
    image_size_bytes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    image_exif_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    after_photo_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    official_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    contractor_display_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    upvotes_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    reporter: Mapped["User"] = relationship(
        back_populates="reported_spots", foreign_keys=[reporter_id]
    )
    assigned_contractor: Mapped["User | None"] = relationship(
        back_populates="assigned_spots", foreign_keys=[assigned_contractor_id]
    )
    updates: Mapped[list["SpotUpdate"]] = relationship(
        back_populates="spot", cascade="all, delete-orphan", order_by="SpotUpdate.created_at.desc()"
    )
    upvotes: Mapped[list["SpotUpvote"]] = relationship(
        back_populates="spot", cascade="all, delete-orphan"
    )


class SpotUpdate(Base):
    __tablename__ = "spot_updates"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    spot_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("spots.id", ondelete="CASCADE"), index=True, nullable=False
    )
    author_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    status_from: Mapped[str | None] = mapped_column(String(30), nullable=True)
    status_to: Mapped[str | None] = mapped_column(String(30), nullable=True)
    note: Mapped[str] = mapped_column(Text, nullable=False)
    proof_photo_uri: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    spot: Mapped["Spot"] = relationship(back_populates="updates")
    author: Mapped["User"] = relationship()


class SpotUpvote(Base):
    __tablename__ = "spot_upvotes"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    spot_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("spots.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    spot: Mapped["Spot"] = relationship(back_populates="upvotes")
