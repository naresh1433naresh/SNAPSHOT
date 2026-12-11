# SnapSpot Production Roadmap

This document outlines the phased plan to take **SnapSpot** from its current local prototype (Expo React Native client + SQLite FastAPI backend + standalone PostGIS spatial module) to a production-grade mobile and backend system.

---

## Current Baseline vs. Production Gaps

| Area | Current State in Repo | Production Target |
| :--- | :--- | :--- |
| **Database** | Local SQLite (`backend/snapspot.db`) for auth/spots; separate PostGIS models in `backend/spatial/` | Unified **PostgreSQL + PostGIS** managed database with **Alembic** migrations |
| **Spatial Routing** | Standalone `/spatial/*` router (`backend/spatial/router.py`) | Integrated directly into `POST /spots` with real municipal GeoJSON boundaries |
| **Auth & Secrets** | Fallback dev JWT key in `backend/security.py`; `AsyncStorage` token storage; open CORS (`*`) | Required env secret, refresh tokens, OTP verification, `expo-secure-store`, strict CORS, rate limiting |
| **Media Storage** | Local disk `backend/uploads/` served by FastAPI `StaticFiles` | S3 / GCS / Cloudflare R2 presigned uploads + CDN + image compression |
| **Mobile Builds** | Expo Go / local dev server (`src/config/api.ts` LAN/emulator URLs) | EAS Build (`eas.json`), production bundle IDs, HTTPS API, `expo-updates`, push notifications |
| **Testing & Ops** | Unit/API scripts (`test_api.py`, `test_spatial.py`) | CI/CD pipeline, real PostGIS test container, structured logging, Sentry, automated backups |

---

## Phase 1: Security, Authentication & API Hardening

1. **Enforce Secrets & Configuration**
   - Remove the hardcoded default fallback for `SNAPSPOT_JWT_SECRET` in `backend/security.py`; fail fast on startup if missing in non-dev environments.
   - Move `SECRET_KEY`, `DATABASE_URL`, and storage credentials to environment variables / secret manager.
2. **Strengthen Auth Flows**
   - Add phone/email OTP verification during `POST /auth/register` and password-reset endpoints.
   - Replace long-lived 30-day access tokens with short-lived JWT access tokens (e.g., 15–60 min) plus rotating refresh tokens stored hashed in `sessions`.
   - Enforce password complexity rules in `backend/schemas.py` (`RegisterRequest`).
   - Add rate limiting (e.g., SlowAPI / Redis) on `/auth/login`, `/auth/register`, and `/upload/photo`.
3. **Protect Endpoints & CORS**
   - Add `Depends(get_current_user)` (and role checks where needed) to `/spatial/match-report`, `/spatial/areas`, and `/spatial/officials` in `backend/spatial/router.py`.
   - Restrict `CORSMiddleware` `allow_origins` in `backend/main.py` to production web/admin domains instead of `["*"]`.
4. **Secure Client Token Storage**
   - Replace `AsyncStorage` in `src/services/sessionStorage.ts` with `expo-secure-store` on iOS/Android for storing `access_token` and refresh tokens.

---

## Phase 2: Unified PostgreSQL + PostGIS Database & Migrations

1. **Consolidate Database Engines**
   - Retire `backend/snapspot.db` SQLite runtime for production and run both core tables (`users`, `sessions`, `spots`, `spot_updates`, `spot_upvotes`) and spatial tables (`areas`, `official_profiles`, `spatial_reports`) on a single managed **PostgreSQL + PostGIS** instance (`RDS` / `Cloud SQL` / `Supabase`).
   - Replace `Base.metadata.create_all` and `ensure_sqlite_spot_columns` (`backend/seed.py`) with versioned **Alembic** migrations.
2. **Integrate Spatial Matching into Spot Creation**
   - Connect `POST /spots` (`backend/main.py`) directly to `find_matching_area` and transactional `total_assigned` updates from `backend/spatial/service.py`, linking each new `Spot` to its `area_id`, `overseeing_official_id`, and `assigned_contractor_id`.
   - Increment `OfficialProfile.total_resolved` inside `PATCH /spots/{spot_id}/status` when a contractor marks a spot `RESOLVED`.
3. **Ingest Real Civic Boundary & Contractor Datasets**
   - Run `backend/spatial/ingest_boundaries.py` against verified city ward, MLA, and MP GeoJSON shapefiles and active government contractor tender rosters.
   - Keep `backend/seed.py` sample data strictly gated behind a `DEV_SEED=true` flag so demo posts are never seeded in production.
4. **Pagination & Query Performance**
   - Add cursor or limit/offset pagination (`limit`, `cursor`) to `GET /spots` and `GET /spatial/areas` instead of returning unbounded result sets.
   - Add composite indexes for common feed queries (e.g., `(status, created_at DESC)` and `(assigned_contractor_id, status)`).

---

## Phase 3: Cloud Media Storage & Image Pipeline

1. **Object Storage + CDN**
   - Replace local `backend/uploads/` disk storage with **Amazon S3**, **Google Cloud Storage**, or **Cloudflare R2** served behind a CDN.
   - Issue short-lived presigned upload URLs from the backend (`POST /upload/presign`) so mobile clients upload images directly to object storage without saturating API workers.
2. **Upload Validation & Optimization**
   - Enforce maximum file size (e.g., 5–10 MB), verify image magic bytes (JPEG/PNG/WebP), and strip sensitive device EXIF tags while retaining only needed capture metadata (`image_width`, `image_height`, GPS coordinates).
   - Generate resized feed thumbnails (e.g., 800px wide WebP/JPEG) asynchronously to reduce mobile data usage and improve `FlatList` scrolling speed.
   - Remove the `photo_base64` / `proof_photo_base64` JSON payload path once direct object-storage uploads are live.

---

## Phase 4: Mobile App Polish & Expo EAS Release Setup

1. **App Configuration & Environments**
   - Add `ios.bundleIdentifier`, `android.package`, `runtimeVersion`, and release channels in `app.json`.
   - Create `eas.json` with `development`, `preview`, and `production` build profiles setting `EXPO_PUBLIC_API_URL` to your HTTPS API domain.
   - Remove local emulator/LAN IP fallback assumptions from production builds in `src/config/api.ts`.
2. **Core UX & Reliability Enhancements**
   - **Contractor Verification & Claiming:** Require admin/government verification (`is_verified`) before contractors can mark public spots `RESOLVED`, and add a task-claim (`IN_PROGRESS`) step so multiple contractors do not resolve the same spot simultaneously.
   - **Offline Queue & Error Handling:** Cache pending snaps locally and retry when connectivity returns; add a global React Error Boundary.
   - **Push Notifications:** Integrate `expo-notifications` + FCM/APNs to notify citizens when their reported spot is claimed or resolved, and notify contractors when a new spot lands in their assigned boundary.
   - **Accessibility & Legal:** Add Terms of Service, Privacy Policy (required for Camera + Location permissions in App Store / Play Store review), and account deletion flow (`DELETE /auth/me`).

---

## Phase 5: Infrastructure, Observability & CI/CD

1. **Backend Deployment**
   - Containerize `backend/` with a multi-stage `Dockerfile` running `gunicorn -k uvicorn.workers.UvicornWorker`.
   - Terminate TLS (HTTPS) at a load balancer / reverse proxy (`Nginx`, `ALB`, or `Cloud Run`) and set `GET /health` + `GET /ready` (checking DB connectivity).
2. **Monitoring & Backups**
   - Add structured JSON logging with request IDs, latency metrics, and error tracking (**Sentry** for both FastAPI and React Native).
   - Configure automated daily PostgreSQL + PostGIS snapshots with point-in-time recovery.
3. **Automated CI/CD**
   - Run on every pull request via GitHub Actions:
     - Backend tests (`backend/test_api.py` + `backend/spatial/test_spatial.py` against a live PostGIS Docker service container)
     - TypeScript & Lint (`npx tsc --noEmit` and `npx eslint .`)
   - Automate mobile preview/production builds and store submissions with `npx eas-cli@latest build` and `eas submit`, plus OTA JS fixes via `eas update`.

---

## Production Launch Checklist

- [ ] `SNAPSPOT_JWT_SECRET` set from secrets manager (no default fallback)
- [ ] PostgreSQL + PostGIS provisioned with `GIST` spatial indexes and Alembic migrations applied
- [ ] `POST /spots` connected to spatial `ST_Contains` assignment and `OfficialProfile` counters
- [ ] Direct cloud object storage + CDN configured for `BEFORE` and `AFTER` photos
- [ ] `expo-secure-store` enabled for auth tokens and HTTPS-only `EXPO_PUBLIC_API_URL` configured
- [ ] Privacy Policy, Terms, and Account Deletion implemented for App Store / Google Play review
- [ ] Sentry, structured logs, rate limiting, and automated DB backups active
- [ ] All CI checks (`test_api.py`, PostGIS `test_spatial.py`, `tsc --noEmit`, `eslint`) passing on `main`
