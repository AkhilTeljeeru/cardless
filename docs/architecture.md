# SecureCross V2.1 — Architecture, Database & API Summary

## Architecture Layers
- **Frontend (`src/`)**: React 19 + TypeScript + Vite + Tailwind v4. Navigation: Dashboard, New Withdrawal, Transactions, Banks Directory, Security Audit, Security Lab.
- **Live Persistence (`firestore.rules` + `src/lib/firestoreRepo.ts`)**: Cloud Firestore with zero-trust rules enforcing tenant isolation, no self-approval, decoupled `liveIntegrationStatus: "DISABLED"`, and immutable audit logs.
- **Node.js API (`server.ts`)**: `/api/v1/*` routes providing HMAC-SHA256 authorization token issuance, binding/replay prevention, simulated biometric & home-branch adapters, onboarding schema validation, forbidden-field blocking, and Security Lab test runner.
- **Reference Relational Stack (`backend/` + `compose.yaml`)**: PostgreSQL 16, SQLAlchemy ORM, Alembic migrations (`001_v2_core_schema.py`, `002_v2_1_multi_bank_onboarding.py`), FastAPI routers, and Pytest tenant isolation suite.

## V2.1 Multi-Bank Entities
- `banks` / `directory_banks`: Publicly visible approved directory entries (`listing_status = 'Approved'`, `live_integration_status = 'DISABLED'`).
- `bank_branches` / `directory_banks/{bankId}/branches`: Authorized branches of approved banks.
- `bank_applications`: Restricted tenant-isolated onboarding records with lifecycle status and decision attribution.
- `bank_documents` / `bank_applications/{id}/documents`: Metadata-only verification records with SHA-256 checksums.
- `bank_memberships`: Tenant-scoped user roles (`bank_admin`, `branch_operator`, `compliance_auditor`, `integration_lead`).
- `bank_audit_events` / `bank_applications/{id}/audit_events`: Append-only review and lifecycle history.

## V2.1 API Endpoints
- `GET /api/v1/health` — Service health, daily limit policy, and integration state.
- `GET /api/v1/openapi.json` — OpenAPI 3.1 contract summary.
- `POST /api/v1/verification/mock-evaluate` — Simulated combined verification adapter.
- `POST /api/v1/home-branch/verify` — Simulated home-branch identity check (supports timeout simulation).
- `POST /api/v1/withdrawals/authorize` — Server-side transaction-security checks and signed token issuance.
- `POST /api/v1/withdrawals/redeem` — Single-use token verification, binding validation, and replay blocking.
- `POST /api/v1/banks/applications/validate` — Zod validation + denylist blocking secrets/credentials/biometrics.
- `POST /api/v1/banks/applications/transition` — Server-side lifecycle transition guard (blocks applicant self-approval).
- `POST /api/v1/banks/documents/validate` — SHA-256 document metadata validation.
- `POST /api/v1/security-lab/run` — Automated security & tenant isolation test runner.
- FastAPI reference routes under `backend/app/api/v1/banks.py`: `GET /directory`, `POST /applications`, `POST /applications/{id}/documents`, `POST /applications/{id}/review`.
