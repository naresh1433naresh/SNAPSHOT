from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field, model_validator

UserRole = Literal["CITIZEN", "CONTRACTOR"]
SpotCategory = Literal["ROAD", "WATER", "LIGHTING", "SANITATION", "OTHER"]
SpotStatus = Literal["OPEN", "IN_PROGRESS", "RESOLVED"]


class RegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=1, max_length=120)
    phone: str = Field(..., min_length=4, max_length=32)
    email: str | None = Field(default=None, max_length=255)
    password: str = Field(..., min_length=8, max_length=128)
    role: UserRole
    company_or_party: str | None = Field(default=None, max_length=160)
    license_or_govt_id: str | None = Field(default=None, max_length=80)

    @model_validator(mode="after")
    def validate_contractor_fields(self):
        if self.role == "CONTRACTOR":
            if not (self.company_or_party and self.company_or_party.strip()):
                raise ValueError("Agency or firm name is required for contractors.")
            if not (self.license_or_govt_id and self.license_or_govt_id.strip()):
                raise ValueError("Government license ID is required for contractors.")
        return self


class LoginRequest(BaseModel):
    identifier: str = Field(..., min_length=1, max_length=255)
    password: str = Field(..., min_length=1, max_length=128)
    role: UserRole


class RefreshTokenRequest(BaseModel):
    refresh_token: str = Field(..., min_length=16, max_length=512)


class UserPublic(BaseModel):
    id: str
    full_name: str
    phone: str
    email: str | None
    role: UserRole
    company_or_party: str | None
    license_or_govt_id: str | None
    created_at: datetime

    model_config = {"from_attributes": True}


class AuthResponse(BaseModel):
    access_token: str
    refresh_token: str | None = None
    token_type: str = "bearer"
    role: UserRole
    user_id: str
    user: UserPublic


class SpotCreateRequest(BaseModel):
    title: str = Field(..., min_length=3, max_length=160)
    description: str = Field(..., min_length=3, max_length=2000)
    category: SpotCategory = "ROAD"
    address: str | None = Field(default=None, max_length=255)
    latitude: float | None = None
    longitude: float | None = None
    gps_accuracy: float | None = None
    captured_at: datetime | None = None
    photo_uri: str | None = None
    photo_base64: str | None = None
    image_width: int | None = None
    image_height: int | None = None
    image_mime_type: str | None = Field(default=None, max_length=64)
    image_size_bytes: int | None = None
    image_exif_json: str | None = None
    official_name: str | None = Field(default=None, max_length=120)


class SpotCommentCreateRequest(BaseModel):
    note: str = Field(..., min_length=1, max_length=1000)


class SpotStatusUpdateRequest(BaseModel):
    status: Literal["IN_PROGRESS", "RESOLVED"]
    note: str | None = Field(default=None, max_length=1000)
    proof_photo_uri: str | None = None
    proof_photo_base64: str | None = None


class SpotResponse(BaseModel):
    id: str
    title: str
    street_title: str
    description: str
    category: str
    status: str
    address: str | None
    latitude: float | None
    longitude: float | None
    gps_accuracy: float | None
    captured_at: datetime | None
    photo_uri: str | None
    before_photo_url: str | None
    after_photo_url: str | None
    image_width: int | None
    image_height: int | None
    image_mime_type: str | None
    image_size_bytes: int | None
    image_exif_json: str | None
    official_name: str
    contractor_name: str
    upvotes_count: int
    verifications_count: int
    has_upvoted: bool
    user_verified: bool
    reporter_id: str
    reporter_name: str
    area_id: str | None = None
    overseeing_official_id: str | None = None
    assigned_contractor_id: str | None
    assigned_contractor_name: str | None
    created_at: datetime
    updated_at: datetime
    resolved_at: datetime | None


class SpotUpdateResponse(BaseModel):
    id: str
    spot_id: str
    author_id: str
    author_name: str
    status_from: str | None
    status_to: str | None
    note: str
    proof_photo_uri: str | None
    created_at: datetime


class UpvoteToggleResponse(BaseModel):
    spot_id: str
    upvotes_count: int
    has_upvoted: bool
