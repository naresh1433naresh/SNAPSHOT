# SnapSpot Codebase Optimization Audit

This document catalogs concrete performance, concurrency, query-efficiency, and maintainability bottlenecks identified across the SnapSpot backend (`backend/`) and React Native client (`src/`), along with the optimization fixes applied.

---

## 1. Backend & Database Optimizations (`backend/`)

| ID | File(s) | Bottleneck Found | Optimization Applied |
| :--- | :--- | :--- | :--- |
| **B1** | `backend/main.py` (`list_spots`, `list_spot_updates`) | **N+1 lazy-loading queries:** Serializing `Spot` accessed `spot.reporter.full_name` and `spot.assigned_contractor.full_name` lazily (`2N` extra `SELECT`s per request); `list_spot_updates` accessed `u.author.full_name` lazily. | Eager-load relationships via `joinedload(Spot.reporter)`, `joinedload(Spot.assigned_contractor)`, and `joinedload(SpotUpdate.author)`. |
| **B2** | `backend/main.py` (`list_spots`) | **Unbounded upvote lookup:** Loaded all `SpotUpvote` rows ever created by `current_user` across the entire table instead of only the current page of spot IDs. | Filter `SpotUpvote.spot_id.in_(spot_ids)` strictly to the paginated page IDs (skipping the query when `spots` is empty). |
| **B3** | `backend/main.py` (`upload_photo`) | **Event-loop blocking:** `async def upload_photo` ran synchronous Pillow image decoding/resizing and disk I/O directly on FastAPI's asyncio event loop. | Offload `media_storage.save_image` to FastAPI's worker threadpool via `run_in_threadpool` so concurrent requests never stall. |
| **B4** | `backend/main.py` (`create_spot`, `update_spot_status`) | **Repeated schema inspection:** Called `inspect(bind).has_table(...)` on every write request, triggering extra metadata queries per write. | Cache table existence per engine URL/identity via `@lru_cache` in `_has_table(bind, table_name)`. |
| **B5** | `backend/spatial/database.py` (`get_postgis_db`) | **Engine & pool leak per request:** Created a brand-new `create_engine(...)` and `sessionmaker` on every HTTP call to `/spatial/*`, bypassing connection pooling. | Cache `Engine` and `sessionmaker` instances with `@lru_cache(maxsize=4)` keyed by database URL. |
| **B6** | `backend/spatial/service.py` (`connect_report_to_entity`) | **Duplicate entity lookups:** Executed two separate `SELECT` queries for `overseeing_official` and `assigned_contractor` after committing. | Fetch both profiles in a single `OfficialProfile.id.in_(entity_ids)` query and map by ID. |
| **B7** | `backend/spatial/router.py` (`list_areas`) | **Over-fetching heavy geometry blobs:** `db.query(Area)` loaded the full `MultiPolygon` `boundary` column even though `AreaSummary` never exposes `boundary`. | Use `load_only(...)` to fetch only the 6 scalar fields required by `AreaSummary`. |
| **B8** | `backend/spatial/ingest_boundaries.py` (`ingest_from_payload`) | **N per-feature area lookups:** `_find_existing_area` ran a `SELECT` per GeoJSON feature during ingestion. | Preload all existing `(name, city, issue_category)` `Area` rows once before the loop for `O(1)` in-memory matching. |

---

## 2. Frontend & Mobile Client Optimizations (`src/`)

| ID | File(s) | Bottleneck Found | Optimization Applied |
| :--- | :--- | :--- | :--- |
| **F1** | `src/screens/CitizenFeedScreen.tsx` | **Unthrottled keystroke API spam:** Typing in the search bar fired `GET /spots?q=...` on every keystroke without debouncing. | Debounce `searchText` by `300ms` so rapid typing triggers a single search request. |
| **F2** | `src/services/api.ts` | **No mid-session `401` token refresh or timeouts:** Expired 60-min access tokens failed mid-session instead of refreshing, and stalled requests had no `AbortController` timeout. | Add `15s` request timeouts and an automatic single-flight `401` refresh-and-retry interceptor (`refreshInFlight` lock prevents concurrent refresh race conditions). |
| **F3** | `src/screens/CitizenFeedScreen.tsx`, `src/screens/HomeScreen.tsx` | **FlatList re-render overhead:** Inline `renderItem` functions and unmemoized cards caused unnecessary item re-renders during scrolling and state changes. | Extract `React.memo` card components (`FeedPostCard`, `ContractorTaskCard`), stabilize `renderItem`/`keyExtractor` with `useCallback`, and tune `FlatList` windowing (`initialNumToRender`, `maxToRenderPerBatch`, `windowSize`, `removeClippedSubviews`). |
| **F4** | `src/screens/CitizenFeedScreen.tsx`, `src/screens/HomeScreen.tsx` | **Duplicated profile & account-deletion UI:** ~120 lines of identical profile card JSX, styles, and delete-confirmation Alert logic lived in both screens. | Extract a shared memoized [ProfileView.tsx](file:///c:/Users/NARESH%20KUMAR%20SHAW/OneDrive/Desktop/snapshot%202/src/components/ProfileView.tsx) component reused by both Citizen and Contractor dashboards. |
| **F5** | `src/screens/SnapCaptureScreen.tsx` | **Redundant permission & reverse-geocode calls on shutter:** Every shutter click re-requested permissions and called `reverseGeocodeAsync` even when coordinates barely changed. | Cache granted location permission and reuse the reverse-geocoded area label when the new GPS fix is within ~25 meters of the locked snapshot. |
