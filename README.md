# SecureCross V2.1 — Cross-Branch Identity Verification & Multi-Bank Directory

SecureCross is an academic banking-security prototype demonstrating cardless cash withdrawal authorization at a non-home branch, extended in **V2.1** with a multi-bank onboarding module, approved public bank directory, controlled platform-administrator review, tenant-scoped memberships, and immutable bank-specific audit history.

## What Changed in V2.1

- Removed the **Docs & ERD** navigation item from the application UI.
- Removed the **five-step secure workflow panel** from the Dashboard and replaced the space with real operational metrics, recent withdrawal activity, approved bank directory snapshot, branch decision chart, and governance control summary.
- Added **Banks Directory** with:
  - Public directory displaying **only Approved** banks and their active authorized branches.
  - Restricted bank onboarding application form (`Draft` -> `Submitted` -> `Under Review` -> `Additional Information Required` -> `Approved` / `Rejected` / `Suspended`).
  - Secure document metadata storage with SHA-256 verification (no raw files, secrets, customer credentials, or biometric data).
  - Controlled platform-administrator review interface recording approving administrator and decision timestamp (auto-approval is strictly blocked).
  - Strict separation between **directory listing approval** and **live banking integration authorization** (all real banking integrations remain `DISABLED`).
  - Bank-specific user memberships (`bank_admin`, `branch_operator`, `compliance_auditor`, `integration_lead`) and bank-specific immutable audit logs.
- Preserved the exact **SecureCross 5-step withdrawal workflow**, ₹50,000 configurable prototype daily limit, Transaction History, Security Audit, and Security Lab.

## Running the Live Prototype

```bash
npm install
npm run dev     # Starts Express (/api/v1/*) + Vite frontend on port 3000
npm test        # Runs Vitest unit & tenant isolation tests
npm run lint    # Type-checks TypeScript
npm run build   # Builds production bundle
```

## Locked V2.0/V2.1 Reference Stack (`backend/` + `compose.yaml`)

The workspace also includes the PostgreSQL 16 + FastAPI + SQLAlchemy + Alembic reference implementation:

- `backend/migrations/versions/001_v2_core_schema.py` — V2.0 core schema
- `backend/migrations/versions/002_v2_1_multi_bank_onboarding.py` — V2.1 multi-bank onboarding, directory, branches, document metadata, memberships, and bank audit events
- `backend/app/models/multi_bank.py` — SQLAlchemy ORM models
- `backend/app/schemas/multi_bank.py` — Pydantic v2 schemas and transition maps (`extra="forbid"`)
- `backend/app/api/v1/banks.py` — FastAPI V2.1 router with tenant access guards
- `backend/tests/test_multi_bank_isolation.py` — Pytest tenant isolation and lifecycle tests

```bash
docker compose up --build
```

## Simulated vs Implemented Notice

- **Implemented**: React/TypeScript UI, Express `/api/v1/*` validation/signing/replay-prevention APIs, Firestore persistence with hardened `firestore.rules`, bank application lifecycle enforcement, SHA-256 document metadata checks, tenant isolation, PostgreSQL Alembic migrations, FastAPI schemas/routes, and automated tests.
- **Simulated**: Face matching, liveness detection, additional biometric adapter (`SIMULATED_MOCK`), home-branch identity service, and synthetic customer balances.
- **Disabled**: All real core-banking integrations and production payment rails remain `DISABLED` until formally authorized and configured.
