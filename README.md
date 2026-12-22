# SecureCross V2.8 — Cross-Branch Cardless Withdrawal, Home Branch Approval & Real-Time Notifications

SecureCross is an academic banking-security prototype demonstrating cardless cash withdrawal authorization at a non-home branch, with multi-bank onboarding, an approved bank directory, honest camera/biometric verification gating, a connected **Home Branch Approval Dashboard**, and real-time **WebSocket notifications** (`/ws/notifications`) with polling fallback.

## What Changed Through V2.8

- **Navigation & Dashboard**:
  - Removed **Security Lab** and **Docs & ERD** from visible navigation (underlying source files and documentation remain in the repository).
  - Removed the **5-STEP SECURE WORKFLOW** panel from the Dashboard.
  - Added **Home Branch** dashboard with overview KPIs, Pending Applications, Approved History, Rejected History, searchable/filterable Transaction History, immutable timeline events, confirmation dialog for approvals, and mandatory rejection rationale.
- **V2.8 Clean Light Theme & Mobile Responsiveness**:
  - `#F5F7FB` canvas, `#FFFFFF` cards/sidebar/header, `#2563EB` primary blue, `#172554` primary text, `#64748B` secondary text, `#E2E8F0` borders, `#16A34A` / `#D97706` / `#DC2626` semantic statuses.
  - `Inter` UI typography + `IBM Plex Mono` for IDs, codes, SWIFT/BIC, hashes, and tabular currency/timestamps.
  - Responsive layout (`320px–1920px`) with zero horizontal overflow, mobile drawer navigation, card fallbacks for tables, and touch-friendly controls.
- **Empty Initial States & Dynamic Banks**:
  - Zero hardcoded/preselected banks, branches, or customer cards on initial load (`"No banks registered yet."`, `"No branch selected"`, `"No visiting branch selected."`, `"Customer identity has not been verified."`).
  - Dynamic visiting branch selector loads only **Approved** banks and **Active** branches from Firestore.
  - Explicit admin-only **Seed Dev Test Data** and **Reset Data** controls inside the profile footer.
- **Fixed Camera Preview & Honest Verification**:
  - `<video>` stays permanently mounted in the DOM (never `display:none` before `srcObject`), uses `autoPlay muted playsInline`, awaits `loadedmetadata` and `video.play()`, verifies `videoWidth > 0 && videoHeight > 0`, prefers front-facing camera with fallback, and cleans up tracks on Stop/Retry/unmount.
  - Honest reporting distinguishes `NOT_CONFIGURED` (InsightFace/ArcFace & liveness models absent) from explicit `SIMULATED_MOCK` development testing.
  - Unverified attempts keep all customer details hidden and display only an in-memory `"Unverified verification attempt"` preview.
- **Real-Time WebSocket Notifications Fix (`/ws/notifications`)**:
  - Root cause of 404 on `wss://<static-frontend>/ws/notifications`: (1) the Node server previously ran plain HTTP Express without a `WebSocketServer` mounted at `/ws/notifications`, and (2) static frontend hosts (e.g. Vercel) do not natively terminate persistent FastAPI WebSockets.
  - Fixed by attaching `WebSocketServer` (`ws`) directly to `http.createServer(app)` in `server.ts` at `/ws/notifications`, adding matching FastAPI `@app.websocket("/ws/notifications")` in `backend/app/api/v1/notifications.py`, and resolving the WS URL dynamically via `VITE_WS_URL` → `VITE_API_BASE_URL` → same-origin with exponential backoff and authenticated polling fallback.
- **npm Build Alignment**:
  - Upgraded `esbuild` to `^0.28.2` to align with `vite` `^8.3.0`, and added `Dockerfile` and `backend/Dockerfile`.

## Environment Variables

See `.env.example`:

- `VITE_API_BASE_URL` — Optional hosted backend base URL (e.g. `https://api.example.com`) when frontend is hosted separately (e.g. Vercel).
- `VITE_WS_URL` — Optional explicit WebSocket URL (e.g. `wss://api.example.com/ws/notifications`).
- `FACE_MATCHING_MODEL_CONFIGURED` — Set `true` only when real InsightFace/ArcFace inference is wired server-side.
- `LIVENESS_MODEL_CONFIGURED` — Set `true` only when an anti-spoofing liveness SDK/model is wired server-side.

## Running & Verifying Locally

```bash
npm install
npm run dev     # Express + /ws/notifications WebSocket + Vite frontend on port 3000
npm test        # Vitest unit, tenant isolation, Home Branch & WS URL tests
npm run lint    # TypeScript type-check (tsc --noEmit)
npm run build   # Production build
```

## Reference Python/FastAPI/PostgreSQL Stack (`backend/`)

- `backend/migrations/versions/001_v2_core_schema.py`
- `backend/migrations/versions/002_v2_1_multi_bank_onboarding.py`
- `backend/migrations/versions/003_v2_8_home_branch_notifications.py`
- `backend/app/models/multi_bank.py`
- `backend/app/schemas/multi_bank.py`
- `backend/app/api/v1/banks.py`
- `backend/app/api/v1/applications.py`
- `backend/app/api/v1/verification.py`
- `backend/app/api/v1/notifications.py`
- `backend/app/main.py`
- `backend/Dockerfile` & root `Dockerfile`

## Simulated vs Implemented Notice

- **Implemented**: React/TypeScript V2.8 light-theme UI, Express `/api/v1/*` + `/ws/notifications` WebSocket server, Firestore persistence + hardened `firestore.rules`, live camera preview lifecycle, Home Branch approval workflow & immutable timelines, tenant isolation, SHA-256 document metadata checks, reference FastAPI/Alembic backend, and Vitest tests.
- **Simulated**: Face matching, liveness detection, additional biometric verification (`SIMULATED_MOCK` dev mode only), Home Branch customer identity lookup, and synthetic balances.
- **Not Configured / Disabled**: Real InsightFace/ArcFace matching, production anti-spoofing models, and live core-banking integrations (`DISABLED`).
