"""Validated media storage abstraction (local disk dev + CDN/S3 production config)."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path
from uuid import uuid4
from fastapi import HTTPException, status
from PIL import Image, ImageOps, UnidentifiedImageError

from config import get_settings


def validate_image_bytes(data: bytes) -> tuple[str, str]:
    """Validate non-empty size limit and magic bytes; return (extension, mime_type)."""
    settings = get_settings()
    if not data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded image is empty.",
        )
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Image exceeds max size of {settings.max_upload_bytes // (1024 * 1024)} MB.",
        )

    if data.startswith(b"\xff\xd8\xff"):
        return ".jpg", "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png", "image/png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp", "image/webp"

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Unsupported image format. Upload a valid JPEG, PNG, or WebP image.",
    )


def optimize_image_bytes(data: bytes, ext: str, max_dimension: int = 1600) -> bytes:
    """Apply EXIF auto-orientation and cap image dimensions while stripping bloated metadata."""
    try:
        with Image.open(BytesIO(data)) as img:
            img = ImageOps.exif_transpose(img)
            if max(img.size) > max_dimension:
                img.thumbnail((max_dimension, max_dimension), Image.Resampling.LANCZOS)

            out = BytesIO()
            fmt = "JPEG" if ext in {".jpg", ".jpeg"} else ext.lstrip(".").upper()
            if fmt == "JPEG" and img.mode not in ("RGB", "L"):
                img = img.convert("RGB")
            save_kwargs = {"quality": 85, "optimize": True} if fmt in {"JPEG", "WEBP"} else {}
            img.save(out, format=fmt, **save_kwargs)
            optimized = out.getvalue()
            return optimized or data
    except (UnidentifiedImageError, OSError):
        # Preserve validated magic-byte payloads that are synthetic or non-PIL streams.
        return data


class LocalMediaStorage:
    def __init__(self, upload_dir: Path) -> None:
        self.upload_dir = upload_dir
        self.upload_dir.mkdir(parents=True, exist_ok=True)

    def save_image(self, data: bytes) -> tuple[str, str, str, int]:
        """Validate, optimize, and store image bytes. Returns (filename, rel_path, mime, size)."""
        ext, mime_type = validate_image_bytes(data)
        processed = optimize_image_bytes(data, ext)
        filename = f"{uuid4().hex}{ext}"
        (self.upload_dir / filename).write_bytes(processed)
        return filename, f"/uploads/{filename}", mime_type, len(processed)
