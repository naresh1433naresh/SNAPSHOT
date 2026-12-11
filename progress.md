# SnapSpot Optimization Progress

Tracking implementation and verification of all optimizations documented in [optimized.md](file:///c:/Users/NARESH%20KUMAR%20SHAW/OneDrive/Desktop/snapshot%202/optimized.md).

## Backend & Spatial Pipeline

- [x] **B1** — Eager-load `Spot.reporter`, `Spot.assigned_contractor`, and `SpotUpdate.author` with `joinedload` (`backend/main.py`)
- [x] **B2** — Scope `SpotUpvote` lookup to paginated `spot_ids` (`backend/main.py`)
- [x] **B3** — Offload CPU/disk image processing in `upload_photo` to `run_in_threadpool` (`backend/main.py`)
- [x] **B4** — Cache table-existence checks per SQLAlchemy bind via `WeakKeyDictionary` (`backend/main.py`)
- [x] **B5** — Cache PostGIS `Engine` and `sessionmaker` (`backend/spatial/database.py`)
- [x] **B6** — Batch-load overseeing official & contractor in one `IN` query (`backend/spatial/service.py`)
- [x] **B7** — Avoid fetching `Area.boundary` WKB in `list_areas` using `load_only` (`backend/spatial/router.py`)
- [x] **B8** — Preload existing `Area` keys in `ingest_from_payload` for O(1) upsert lookups (`backend/spatial/ingest_boundaries.py`)

## Frontend & Mobile App

- [x] **F1** — Debounce feed search queries (`300ms`) in `CitizenFeedScreen.tsx`
- [x] **F2** — Add request timeouts (`AbortController`) and single-flight `401` token refresh retry in `src/services/api.ts`
- [x] **F3** — Extract `React.memo` feed/task card components (`FeedPostCard`, `ContractorTaskCard`) and tune `FlatList` props
- [x] **F4** — Deduplicate Citizen/Contractor Profile UI into shared `src/components/ProfileView.tsx`
- [x] **F5** — Cache location permission & reuse nearby reverse-geocoded address on shutter press (`SnapCaptureScreen.tsx`)

## Verification

- [x] `python backend/test_api.py` (`ALL_BACKEND_TESTS_PASSED`, exit `0`)
- [x] `python backend/spatial/test_spatial.py` (`ALL_SPATIAL_TESTS_PASSED`, exit `0`)
- [x] `npx tsc --noEmit` (exit `0`)
- [x] `npx eslint .` (exit `0`)
