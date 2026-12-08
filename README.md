# SnapSpot

SnapSpot is a civic issue reporting and accountability mobile application built with **Expo / React Native** and a **FastAPI** backend. Citizens can snap GPS-locked photos of civic issues (potholes, sanitation/garbage, streetlights), verify reports, and track resolution before/after photos. Contractors can view pending tasks and upload completion proof photos to resolve issues.

---

## Tech Stack

- **Mobile / Web Client:** Expo SDK 58 (`~58.1.1`), React 19, React Native (`0.88.1`), TypeScript (`~6.0.3`), `expo-camera`, `expo-location`, `react-native-svg`, `lucide-react-native`, `@react-native-async-storage/async-storage`, `react-native-safe-area-context`
- **Backend API:** FastAPI, SQLAlchemy 2.0, Pydantic v2, `bcrypt`, `python-jose` (JWT), SQLite (`backend/snapspot.db`)
- **PostGIS Spatial Pipeline:** GeoAlchemy2, Shapely, `psycopg2-binary`, PostgreSQL + PostGIS

---

## Project Structure

```text
├── App.tsx                                # Session bootstrap & role-based navigation
├── app.json                               # Expo config + camera & location permissions
├── package.json                           # Frontend & API scripts
├── src/
│   ├── config/api.ts                      # Platform-aware API base URL resolver
│   ├── theme/colors.ts                    # Shared color tokens
│   ├── types/auth.ts                      # TypeScript types for auth & spots
│   ├── components/
│   │   ├── MinimalSnapSpotMark.tsx        # Brand SVG mark
│   │   ├── RoleTabs.tsx                   # Citizen / Contractor tab selector
│   │   ├── PasswordInput.tsx              # Password field with visibility toggle
│   │   └── CurvedBottomBar.tsx            # 3-slot bottom bar with curved center arch
│   ├── services/
│   │   ├── api.ts                         # Typed REST & multipart photo upload client
│   │   └── sessionStorage.ts              # AsyncStorage session persistence
│   └── screens/
│       ├── LoginScreen.tsx                # Citizen / Contractor login
│       ├── SignupScreen.tsx               # Citizen / Contractor registration
│       ├── CitizenFeedScreen.tsx          # Citizen feed (All / Resolved, verify, profile)
│       ├── HomeScreen.tsx                 # Contractor task dashboard & KPIs
│       └── SnapCaptureScreen.tsx          # Full-screen camera + exact GPS capture
└── backend/
    ├── main.py                            # FastAPI app, auth, uploads, and spots routes
    ├── database.py                        # SQLAlchemy engine & session setup
    ├── models.py                          # User, UserSession, Spot, SpotUpdate, SpotUpvote
    ├── schemas.py                         # Pydantic request/response schemas
    ├── security.py                        # bcrypt hashing & JWT session validation
    ├── seed.py                            # Default sample posts & SQLite schema sync
    ├── requirements.txt                   # Python dependencies
    ├── test_api.py                        # Core API & SQLite integration tests
    └── spatial/                           # PostgreSQL + PostGIS spatial pipeline
        ├── database.py                    # PostGIS engine & extension/table init
        ├── models.py                      # Area (MultiPolygon), OfficialProfile, SpatialReport
        ├── schemas.py                     # Spatial & ingestion Pydantic schemas
        ├── ingest_boundaries.py           # Idempotent GeoJSON & official CLI ingestor
        ├── service.py                     # ST_Contains matching & atomic counter updates
        ├── router.py                      # /spatial FastAPI router
        ├── sample_data/                   # Sample Noida GeoJSON & officials JSON
        └── test_spatial.py                # Spatial normalization, DDL, & matching tests
```

---

## Getting Started

### 1. Install Dependencies

**Frontend (Node.js):**
```bash
npm install
```

**Backend (Python 3.11+):**
```bash
pip install -r backend/requirements.txt
```

### 2. Run the Backend API

Start the FastAPI server on port `8000` (listens on `0.0.0.0` so emulators and physical Expo Go devices on the same network can connect):
```bash
npm run api
```

On startup, `backend/main.py` initializes `backend/snapspot.db`, runs lightweight column migrations, and seeds initial sample civic spots with local images from `backend/uploads/defaults/`.

### 3. Run the Expo App

In a second terminal:
```bash
npm start
```
Then open in:
- **Android emulator:** `npm run android` (connects via `http://10.0.2.2:8000`)
- **iOS simulator:** `npm run ios` (connects via `http://localhost:8000`)
- **Physical device (Expo Go):** Scan the QR code; `src/config/api.ts` automatically derives your computer's LAN IP from Expo `hostUri`.
- **Custom API URL:** Set `EXPO_PUBLIC_API_URL=http://<your-ip>:8000`.

---

## Core API Endpoints

- `GET /health` — Service health check
- `POST /auth/register` — Register a `CITIZEN` or `CONTRACTOR` account
- `POST /auth/login` — Authenticate via phone/email + role and issue JWT session
- `GET /auth/me` — Fetch the authenticated user's profile
- `POST /auth/logout` — Revoke active session token
- `POST /upload/photo` — Multipart image upload saved to `backend/uploads/`
- `GET /spots` — List spots (`?status=`, `?category=`, `?q=`, `?mine=`)
- `POST /spots` — Save a new spot with GPS coordinates, accuracy, and image metadata
- `PATCH /spots/{spot_id}/status` — Contractor-only status update (`IN_PROGRESS` / `RESOLVED`) with optional completion photo (`proof_photo_uri` / `proof_photo_base64`)
- `POST /spots/{spot_id}/upvote` — Toggle verification/upvote on a spot
- `GET /spots/{spot_id}/updates` & `POST /spots/{spot_id}/updates` — View or post spot timeline updates

---

## PostGIS Spatial Pipeline (`backend/spatial/`)

For PostgreSQL + PostGIS deployments, `backend/spatial/` provides GeoJSON boundary ingestion and spatial report routing:

1. **Ingest Ward/Constituency Boundaries & Officials (Idempotent):**
   ```bash
   python backend/spatial/ingest_boundaries.py \
     --database-url postgresql+psycopg2://postgres:postgres@localhost:5432/snapspot \
     --geojson backend/spatial/sample_data/noida_boundaries.geojson \
     --officials backend/spatial/sample_data/noida_officials.json
   ```
   - Normalizes `Polygon`, `MultiPolygon`, and `GeometryCollection` geometries to 2D `MultiPolygon` (`SRID 4326`) with a `GIST` spatial index.
   - Upserts `OfficialProfile` and `Area` records safely without duplicates on re-runs.

2. **Spatial Matching Endpoints (`/spatial`):**
   - `POST /spatial/match-report` — Matches `POINT(longitude latitude)` against `Area.boundary` via `ST_Contains` (preferring category-specific polygons with fallback to general `issue_category IS NULL` areas), links `area_id`, `overseeing_official_id`, and `assigned_contractor_id` (nullable), and atomically increments `total_assigned` on matched `OfficialProfile` rows in one transaction.
   - `GET /spatial/areas` — List ingested areas.
   - `GET /spatial/officials` — List officials and contractors with assignment/resolution counts.

---

## Verification

Run backend, TypeScript, and lint checks:

```bash
python backend/test_api.py
python backend/spatial/test_spatial.py
npx tsc --noEmit
npx eslint .
```
