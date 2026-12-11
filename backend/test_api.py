import sys
from pathlib import Path
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

sys.path.insert(0, str(Path(__file__).resolve().parent))

from database import Base, get_db  # noqa: E402
from main import app  # noqa: E402


def run_tests():
    test_db_path = Path(__file__).resolve().parent / "test_snapspot.db"
    if test_db_path.exists():
        test_db_path.unlink()

    test_engine = create_engine(
        f"sqlite:///{test_db_path.as_posix()}",
        connect_args={"check_same_thread": False},
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
    Base.metadata.create_all(bind=test_engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db

    try:
        with TestClient(app) as client:
            health = client.get("/health")
            assert health.status_code == 200
            assert "X-Request-ID" in health.headers
            assert client.get("/ready").status_code == 200
            assert client.get("/uploads/defaults/sector62-before.jpg").status_code == 200
            assert client.get("/uploads/defaults/sector62-after.jpg").status_code == 200
            assert client.get("/uploads/defaults/ward14-drain.jpg").status_code == 200

            # 0. Weak password rejected (min 8 chars)
            weak_pw = client.post(
                "/auth/register",
                json={
                    "full_name": "Short Pass",
                    "phone": "+91 91111 11111",
                    "password": "short",
                    "role": "CITIZEN",
                },
            )
            assert weak_pw.status_code == 422

            # 1. Register citizen
            r = client.post(
                "/auth/register",
                json={
                    "full_name": "Rahul Verma",
                    "phone": "+91 98765 43210",
                    "email": "rahul@example.com",
                    "password": "secret123",
                    "role": "CITIZEN",
                    "company_or_party": None,
                    "license_or_govt_id": None,
                },
            )
            assert r.status_code == 201, r.text
            citizen_auth = r.json()
            assert citizen_auth["refresh_token"]
            citizen_headers = {"Authorization": f"Bearer {citizen_auth['access_token']}"}
            assert citizen_auth["role"] == "CITIZEN"

            # 1b. Refresh token rotation
            ref_res = client.post(
                "/auth/refresh",
                json={"refresh_token": citizen_auth["refresh_token"]},
            )
            assert ref_res.status_code == 200, ref_res.text
            rotated = ref_res.json()
            assert rotated["refresh_token"] != citizen_auth["refresh_token"]
            # Re-using the old refresh token fails after rotation
            old_ref_retry = client.post(
                "/auth/refresh",
                json={"refresh_token": citizen_auth["refresh_token"]},
            )
            assert old_ref_retry.status_code == 401
            citizen_headers = {"Authorization": f"Bearer {rotated['access_token']}"}

            # 2. Duplicate phone rejected
            dup = client.post(
                "/auth/register",
                json={
                    "full_name": "Rahul Two",
                    "phone": "+91 98765 43210",
                    "email": None,
                    "password": "secret123",
                    "role": "CITIZEN",
                },
            )
            assert dup.status_code == 409

            # 3. Login by email & wrong role rejection
            login_ok = client.post(
                "/auth/login",
                json={"identifier": "RAHUL@example.com", "password": "secret123", "role": "CITIZEN"},
            )
            assert login_ok.status_code == 200, login_ok.text

            login_wrong_role = client.post(
                "/auth/login",
                json={"identifier": "+91 98765 43210", "password": "secret123", "role": "CONTRACTOR"},
            )
            assert login_wrong_role.status_code == 403

            # 4. Citizen profile, photo upload & create spot
            me = client.get("/auth/me", headers=citizen_headers)
            assert me.status_code == 200
            assert me.json()["full_name"] == "Rahul Verma"

            bad_upload = client.post(
                "/upload/photo",
                headers=citizen_headers,
                files={"file": ("bad.jpg", b"not-an-image", "image/jpeg")},
            )
            assert bad_upload.status_code == 400

            upload_res = client.post(
                "/upload/photo",
                headers=citizen_headers,
                files={"file": ("spot.jpg", b"\xff\xd8\xff\xe0dummyjpeg", "image/jpeg")},
            )
            assert upload_res.status_code == 201, upload_res.text
            uploaded_path = upload_res.json()["path"]
            assert client.get(uploaded_path).status_code == 200

            spot_res = client.post(
                "/spots",
                headers=citizen_headers,
                json={
                    "title": "Pothole near MG Road",
                    "description": "Deep pothole near metro pillar 12.",
                    "category": "ROAD",
                    "address": "MG Road, Sector 14",
                    "latitude": 28.6279,
                    "longitude": 77.3649,
                    "gps_accuracy": 4.5,
                    "photo_uri": upload_res.json()["url"],
                    "image_width": 1920,
                    "image_height": 1080,
                    "image_mime_type": upload_res.json()["mime_type"],
                    "image_size_bytes": upload_res.json()["size_bytes"],
                    "image_exif_json": '{"Make":"Apple"}',
                },
            )
            assert spot_res.status_code == 201, spot_res.text
            spot_data = spot_res.json()
            assert spot_data["gps_accuracy"] == 4.5
            assert spot_data["image_width"] == 1920
            assert spot_data["image_size_bytes"] == upload_res.json()["size_bytes"]
            spot_id = spot_data["id"]

            # 5. Upvote toggle
            up1 = client.post(f"/spots/{spot_id}/upvote", headers=citizen_headers)
            assert up1.status_code == 200 and up1.json()["upvotes_count"] == 1
            up2 = client.post(f"/spots/{spot_id}/upvote", headers=citizen_headers)
            assert up2.status_code == 200 and up2.json()["upvotes_count"] == 0

            # 6. Register contractor and claim/resolve spot
            c_res = client.post(
                "/auth/register",
                json={
                    "full_name": "R.K. Sharma",
                    "phone": "+91 99999 11111",
                    "email": "rk@infra.in",
                    "password": "pass1234",
                    "role": "CONTRACTOR",
                    "company_or_party": "R.K. Infra Projects",
                    "license_or_govt_id": "UP-PWD-40291",
                },
            )
            assert c_res.status_code == 201, c_res.text
            contractor_headers = {"Authorization": f"Bearer {c_res.json()['access_token']}"}

            claim = client.patch(
                f"/spots/{spot_id}/status",
                headers=contractor_headers,
                json={"status": "IN_PROGRESS", "note": "Crew dispatched."},
            )
            assert claim.status_code == 200 and claim.json()["status"] == "IN_PROGRESS"

            resolve = client.patch(
                f"/spots/{spot_id}/status",
                headers=contractor_headers,
                json={
                    "status": "RESOLVED",
                    "note": "Resurfaced road patch.",
                    "proof_photo_uri": "/uploads/defaults/sector62-after.jpg",
                },
            )
            assert resolve.status_code == 200 and resolve.json()["status"] == "RESOLVED"
            assert resolve.json()["after_photo_url"].endswith("/uploads/defaults/sector62-after.jpg")

            updates = client.get(f"/spots/{spot_id}/updates", headers=citizen_headers)
            assert updates.status_code == 200 and len(updates.json()) == 3

            # 6b. Citizen comment + search query
            comment = client.post(
                f"/spots/{spot_id}/updates",
                headers=citizen_headers,
                json={"note": "Confirmed smooth road surface now."},
            )
            assert comment.status_code == 201, comment.text

            search = client.get("/spots?q=MG Road&limit=1&offset=0", headers=citizen_headers)
            assert search.status_code == 200 and len(search.json()) == 1
            assert search.headers.get("X-Total-Count") == "1"
            assert search.json()[0]["street_title"] == "Pothole near MG Road"

            # 7. Account deletion revokes session and blocks access
            del_res = client.delete("/auth/me", headers=citizen_headers)
            assert del_res.status_code == 200
            me_after = client.get("/auth/me", headers=citizen_headers)
            assert me_after.status_code == 401

            # Contractor logout revokes contractor session
            c_logout = client.post("/auth/logout", headers=contractor_headers)
            assert c_logout.status_code == 200
            assert client.get("/auth/me", headers=contractor_headers).status_code == 401

        print("ALL_BACKEND_TESTS_PASSED")
    finally:
        app.dependency_overrides.clear()
        test_engine.dispose()
        if test_db_path.exists():
            test_db_path.unlink()
        uploads_dir = Path(__file__).resolve().parent / "uploads"
        for dummy in uploads_dir.glob("*"):
            if dummy.is_file() and dummy.read_bytes().startswith(b"\xff\xd8\xff\xe0dummyjpeg"):
                dummy.unlink()


if __name__ == "__main__":
    run_tests()
