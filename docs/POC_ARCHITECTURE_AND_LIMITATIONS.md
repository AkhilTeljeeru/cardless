# SecureCross — Cardless Cash Withdrawal POC Architecture & Limitations

## 1. Product Identity & Scope
**SecureCross** is a Proof of Concept (POC) for **customer-initiated cardless cash withdrawal at participating non-home bank branches** using a secure, single-use digital authorization token/QR code.

SecureCross **complements** existing channels (debit cards, ATMs, UPI, conventional branch withdrawal slips). It does **not** replace core banking systems, ATMs, or debit cards, and it explicitly excludes **face recognition / biometric verification** in this workflow.

---

## 2. End-to-End Architecture

```
Customer App (Stages 1–5)
  ├── Select bank, synthetic account, participating non-home branch, amount
  ├── 9-Rule Server Eligibility Check + Configurable Fee/Tax Breakdown
  ├── Explicit Customer Confirmation
  └── CSPRNG Single-Use Token + Local QR Code (no PII, no OTP, no account number)
               │
               ▼
Teller Verification Desk (Stages 6–11)
  ├── Stage 6:  Token / QR Lookup (constant-time SHA-256 hash & HMAC check, branch/expiry/replay guards)
  ├── Stage 7A: Photo ID Inspection & Account-Holder Confirmation
  ├── Stage 7B: Mock OTP Challenge (scrypt-hashed, expiry, max attempts lockout, cooldown)
  ├── Stage 8:  Simulated Branch Cash Availability Check
  ├── Stage 9:  Atomic Authorization & Simulated Core Debit (in-flight lock + idempotency key + 503 outage toggle)
  ├── Stage 10: Separate Cash Payment Confirmation (or Exception - Reconciliation Required)
  └── Stage 11: Printable / Downloadable Digital Receipt (SIMULATED POC RECEIPT)
               │
               ▼
Transactions, Exception Reconciliation, Audit Logs & Bank Policy Admin
  ├── 10 lifecycle statuses + timeline + receipt viewer
  ├── Reconciliation actions: REVERSE_DEBIT / CONFIRM_LATE_PAYOUT
  ├── Append-only redacted audit trail (zero raw tokens or 6-digit OTPs)
  └── Per-bank configurable policy engine (limits, fees, taxes, token/OTP TTL, eligible account types)
```

---

## 3. Mock Adapters vs. Production Boundaries

| Subsystem | Current POC Adapter | Label | Production Requirement |
| --- | --- | --- | --- |
| Customer & Account Lookup | Synthetic local store (`.data/securecross-cardless-poc.json`) | `SIMULATED_MOCK` | Bank Core Banking System (CBS) / API gateway |
| OTP Delivery & Verification | In-app demo hint + `scrypt`-hashed server verifier | `SIMULATED_MOCK` | Bank-approved SMS/push gateway & HSM |
| Photo ID Verification | Teller manual inspection checklist | `SIMULATED_MOCK` | Bank KYC / teller authorization workflow |
| Token Signing Key | `SECURECROSS_TOKEN_SIGNING_KEY` or ephemeral dev key | `SIMULATED_MOCK` | HSM / KMS-backed rotating signing keys |
| Branch Cash Inventory | Editable branch drawer balance | `SIMULATED_BRANCH_CASH` | Branch cash management / vault ledger |
| Account Debit & Reversal | Atomic local record + separate payout confirmation | `SIMULATED_MOCK` | Two-phase commit / ISO 20022 core ledger |
| Receipts | Printable & downloadable `.txt` receipt | `SIMULATED POC RECEIPT` | Bank-branded signed PDF/email/SMS receipt |
| Authentication / RBAC | Removed from UI per explicit user direction | POC Demo Only | Enterprise SSO, MFA, maker-checker RBAC |

**No live bank, RBI, SBI, NPCI, UIDAI, SMS, or payment network integrations are claimed or connected.**

---

## 4. Security Safeguards Implemented
- Raw withdrawal tokens are returned **once** at creation, kept in React memory only (never `localStorage`), and stored on the server strictly as SHA-256 hashes with HMAC-SHA256 bindings verified in constant time (`crypto.timingSafeEqual`).
- QR payloads contain only `{ v, ref, tok }` — zero account numbers, customer names, balances, or OTPs.
- Mock OTP codes are generated with `crypto.randomInt`, stored exclusively as salted `scrypt` hashes, rate-limited with expiry, resend cooldown, max resends, and lockout after max failed attempts, and burned upon success.
- Audit logs pass through redaction to prevent raw token secrets or 6-digit OTPs from appearing in history.
- Atomic authorization uses an in-flight concurrency lock and idempotency keys to prevent double-debits and replay attacks.
- Post-debit cash handover interruptions transition cleanly to `Exception - Reconciliation Required` without issuing a second debit; supervisors resolve via `REVERSE_DEBIT` or `CONFIRM_LATE_PAYOUT`.

---

## 5. Known POC Limitations & Validation Assumptions
1. **No production authentication UI** — per user request, visible Sign In buttons and Google/Firebase auth are excluded from this demo interface; backend auth routes remain intact.
2. **Local JSON persistence** — `.data/securecross-cardless-poc.json` is suitable for single-node POC demonstrations, not high-concurrency production banking.
3. **Sample policy values** — the ₹25,000 per-transaction limit inside opt-in Demo Fixtures is a sample configuration only, not a universal regulatory or bank limit.
4. **Customer demand & bank adoption assumptions to validate**:
   - Frequency of cardless non-home branch cash requests among active customers.
   - Willingness of banks to support cross-branch cash settlement and fee-sharing.
   - Teller counter handling time vs. existing cheque/slip withdrawal procedures.
   - Regulatory/audit sign-off on photo ID + OTP verification thresholds.
   - Liquidity forecasting accuracy for participating visiting branches.
   - Customer comfort with single-use mobile QR/reference tokens vs. physical cards.
   - Exception reconciliation SLAs for interrupted cash handovers.

---

## 6. Quick Demo Walkthrough
1. **Fresh Start**: The workspace begins completely empty (0 banks, 0 branches, 0 accounts, 0 requests).
2. **Load Opt-In Fixtures**: Click **Load Fixtures** in the top bar (creates `Demo Bank`, `MUM-HOME`, `PNQ-VIS1` ₹1,50,000 cash, `BLR-LOW` ₹1,500 cash, and 5 synthetic accounts).
3. **Customer App**: Select `DEMO-CUST-OK` and `PNQ-VIS1`, enter `₹5,000`, review the 9-rule eligibility check and fee/tax breakdown, check confirmation, and generate the single-use QR token.
4. **Present at Teller Desk**: Click **Present Token at Teller Desk**, validate the QR token, confirm Photo ID & holder, send & verify the Mock OTP shown in the demo banner, confirm simulated branch cash, authorize debit, confirm cash payment, and print/download the digital receipt.
5. **Failure & Reconciliation Demos**: Try `DEMO-CUST-LOWBAL`, `DEMO-CUST-FROZEN`, `DEMO-CUST-KYC`, `DEMO-CUST-LIMIT`, `BLR-LOW`, the **503 Bank Auth Outage** toggle, or the **Cash Handover Failure** toggle followed by reconciliation in **Transactions**.
6. **Reset**: Click **Reset** → **Confirm Reset** to return to a clean empty workspace.
