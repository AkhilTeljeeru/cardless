# SecureCross V2.1 — Requirements

## Core Withdrawal Requirements (Preserved from V2.0)
- Exact 5-step sequence: (1) Non-home branch request, (2) Combined live face, liveness & additional biometric verification (`SIMULATED_MOCK`), (3) Real-time home-branch identity check, (4) Transaction-security checks, (5) Authorized simulated withdrawal.
- Configurable prototype daily withdrawal limit: **₹50,000 per customer per day**.
- Short-lived signed authorization tokens bound to transaction ID, customer, branch, and amount with single-use replay prevention.
- Synthetic customer records only; no real money movement or physical cash dispensing.

## V2.1 Multi-Bank Onboarding & Directory Requirements
1. Remove `Docs & ERD` navigation item and remove the five-step workflow panel from the Dashboard.
2. Provide `Banks Directory` navigation item with approved banks and active authorized branches.
3. Support bank application capturing legal identity, regulatory registration, official contact, authorized representative details, initial branch registration, and technical integration contact.
4. Store secure document **metadata only** (file name, MIME type, size bytes, SHA-256 checksum, verification status).
5. Enforce lifecycle states: `Draft`, `Submitted`, `Under Review`, `Additional Information Required`, `Approved`, `Rejected`, `Suspended`.
6. Never auto-approve bank applications; require controlled platform-administrator review recording approver identity and decision timestamp.
7. Separate directory listing approval from live banking integration authorization (`DISABLED` until formally authorized).
8. Prohibit collecting customer banking credentials, production API secrets, or biometric data during bank registration.
9. Enforce tenant-scoped memberships (`bank_admin`, `branch_operator`, `compliance_auditor`, `integration_lead`), RBAC, and server-side/database-rule tenant isolation.
10. Record immutable bank-specific audit events and review history.
