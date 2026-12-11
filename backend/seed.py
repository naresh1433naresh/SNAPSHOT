from datetime import datetime, timedelta, timezone
from sqlalchemy.orm import Session
from models import Spot, SpotUpdate, User
from security import hash_password

DEFAULT_SECTOR62_BEFORE = "/uploads/defaults/sector62-before.jpg"
DEFAULT_SECTOR62_AFTER = "/uploads/defaults/sector62-after.jpg"
DEFAULT_CROSSING_DRAIN = "/uploads/defaults/ward14-drain.jpg"

LEGACY_UNSPLASH_PREFIX = "https://images.unsplash.com/"


def ensure_sqlite_spot_columns(engine) -> None:
    """Safely add new Spot/UserSession columns to existing local SQLite databases."""
    if not str(engine.url).startswith("sqlite"):
        return
    with engine.begin() as conn:
        session_cols = {
            row[1]
            for row in conn.exec_driver_sql("PRAGMA table_info(sessions)").fetchall()
        }
        if "refresh_token_hash" not in session_cols:
            conn.exec_driver_sql(
                "ALTER TABLE sessions ADD COLUMN refresh_token_hash VARCHAR(128)"
            )

        cols = {
            row[1]
            for row in conn.exec_driver_sql("PRAGMA table_info(spots)").fetchall()
        }
        migrations = {
            "area_id": "ALTER TABLE spots ADD COLUMN area_id VARCHAR(36)",
            "overseeing_official_id": "ALTER TABLE spots ADD COLUMN overseeing_official_id VARCHAR(36)",
            "gps_accuracy": "ALTER TABLE spots ADD COLUMN gps_accuracy FLOAT",
            "captured_at": "ALTER TABLE spots ADD COLUMN captured_at DATETIME",
            "image_width": "ALTER TABLE spots ADD COLUMN image_width INTEGER",
            "image_height": "ALTER TABLE spots ADD COLUMN image_height INTEGER",
            "image_mime_type": "ALTER TABLE spots ADD COLUMN image_mime_type VARCHAR(64)",
            "image_size_bytes": "ALTER TABLE spots ADD COLUMN image_size_bytes INTEGER",
            "image_exif_json": "ALTER TABLE spots ADD COLUMN image_exif_json TEXT",
            "after_photo_url": "ALTER TABLE spots ADD COLUMN after_photo_url TEXT",
            "official_name": "ALTER TABLE spots ADD COLUMN official_name VARCHAR(120)",
            "contractor_display_name": "ALTER TABLE spots ADD COLUMN contractor_display_name VARCHAR(120)",
        }
        for col, ddl in migrations.items():
            if col not in cols:
                conn.exec_driver_sql(ddl)


def refresh_default_spot_images(db: Session) -> None:
    """Ensure seeded sample spots use photorealistic local defaults and home-feed order."""
    updated = False
    now = datetime.now(timezone.utc)

    sector62 = db.query(Spot).filter(Spot.title == "Sector 62 Main Road").first()
    if sector62:
        if sector62.photo_uri != DEFAULT_SECTOR62_BEFORE:
            sector62.photo_uri = DEFAULT_SECTOR62_BEFORE
            updated = True
        if sector62.after_photo_url != DEFAULT_SECTOR62_AFTER:
            sector62.after_photo_url = DEFAULT_SECTOR62_AFTER
            updated = True
        sector62.created_at = now
        updated = True

    legacy_kp = (
        db.query(Spot)
        .filter(Spot.title.in_(["Knowledge Park Phase II Lights", "Knowledge Park III Crossing"]))
        .first()
    )
    if legacy_kp:
        legacy_kp.title = "Knowledge Park III Crossing"
        legacy_kp.description = (
            "Broken stormwater slab and waterlogging near Knowledge Park III Crossing."
        )
        legacy_kp.category = "SANITATION"
        legacy_kp.status = "OPEN"
        legacy_kp.address = "Knowledge Park III, Greater Noida"
        legacy_kp.official_name = "MLA: Pankaj Singh"
        legacy_kp.contractor_display_name = "Noida CleanTech"
        if (
            not legacy_kp.photo_uri
            or legacy_kp.photo_uri.startswith(LEGACY_UNSPLASH_PREFIX)
            or legacy_kp.photo_uri.startswith("/uploads/defaults/")
        ):
            legacy_kp.photo_uri = DEFAULT_CROSSING_DRAIN
        legacy_kp.created_at = now - timedelta(hours=2)
        updated = True

    ward14 = db.query(Spot).filter(Spot.title == "Ward 14 Drainage Junction").first()
    if ward14:
        if (
            not ward14.photo_uri
            or ward14.photo_uri.startswith(LEGACY_UNSPLASH_PREFIX)
            or ward14.photo_uri.startswith("/uploads/defaults/")
        ):
            ward14.photo_uri = DEFAULT_CROSSING_DRAIN
        ward14.created_at = now - timedelta(hours=5)
        updated = True

    if updated:
        db.commit()


def seed_initial_spots(db: Session) -> None:
    """Seed initial civic posts when the spots table is empty."""
    if db.query(Spot).count() > 0:
        refresh_default_spot_images(db)
        return

    citizen = db.query(User).filter(User.phone == "+91 90000 00001").first()
    if not citizen:
        citizen = User(
            full_name="Aarav Mehta",
            phone="+91 90000 00001",
            email="aarav.citizen@snapspot.in",
            password_hash=hash_password("snapspot123"),
            role="CITIZEN",
        )
        db.add(citizen)

    contractor = db.query(User).filter(User.phone == "+91 90000 00002").first()
    if not contractor:
        contractor = User(
            full_name="R.K. Sharma",
            phone="+91 90000 00002",
            email="rk.infra@snapspot.in",
            password_hash=hash_password("snapspot123"),
            role="CONTRACTOR",
            company_or_party="R.K. Infra",
            license_or_govt_id="UP-PWD-40291",
        )
        db.add(contractor)

    db.flush()
    now = datetime.now(timezone.utc)

    samples = [
        Spot(
            reporter_id=citizen.id,
            assigned_contractor_id=contractor.id,
            title="Sector 62 Main Road",
            description="Major pothole cluster resurfaced and sealed near Sector 62 Metro.",
            category="ROAD",
            status="RESOLVED",
            address="Sector 62, Noida",
            official_name="MP: Dr. Mahesh Sharma",
            contractor_display_name="R.K. Infra",
            photo_uri=DEFAULT_SECTOR62_BEFORE,
            after_photo_url=DEFAULT_SECTOR62_AFTER,
            upvotes_count=142,
            created_at=now,
        ),
        Spot(
            reporter_id=citizen.id,
            title="Knowledge Park III Crossing",
            description="Broken stormwater slab and waterlogging near Knowledge Park III Crossing.",
            category="SANITATION",
            status="OPEN",
            address="Knowledge Park III, Greater Noida",
            official_name="MLA: Pankaj Singh",
            contractor_display_name="Noida CleanTech",
            photo_uri=DEFAULT_CROSSING_DRAIN,
            upvotes_count=39,
            created_at=now - timedelta(hours=2),
        ),
        Spot(
            reporter_id=citizen.id,
            assigned_contractor_id=contractor.id,
            title="Ward 14 Drainage Junction",
            description="Stormwater drain cover repair underway near Ward 14 primary school.",
            category="SANITATION",
            status="IN_PROGRESS",
            address="Ward 14, Central Avenue",
            official_name="Anita Deshmukh",
            contractor_display_name="R.K. Infra",
            photo_uri=DEFAULT_CROSSING_DRAIN,
            upvotes_count=64,
            created_at=now - timedelta(hours=5),
        ),
    ]

    for spot in samples:
        db.add(spot)
        db.flush()
        db.add(
            SpotUpdate(
                spot_id=spot.id,
                author_id=citizen.id,
                status_from=None,
                status_to=spot.status,
                note="Initial civic spot logged in SnapSpot.",
            )
        )

    db.commit()
