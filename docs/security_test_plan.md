# SecureCross V2.1 — Security Test Plan

| Test ID | Category | Scenario | Expected Outcome |
| --- | --- | --- | --- |
| SEC-11 | Withdrawal | Concurrent ₹30,000 + ₹30,000 vs ₹50,000 daily limit | 1 approved, 1 rejected (`LIMIT_EXCEEDED`) |
| SEC-12 | Authorization | Expired authorization token | Rejected (`TOKEN_EXPIRED`) |
| SEC-13 | Authorization | Tampered authorization payload | Rejected (`INVALID_SIGNATURE`) |
| SEC-14 | Authorization | Token bound to different branch | Rejected (`BRANCH_BINDING_MISMATCH`) |
| SEC-16 | Authorization | Replay of redeemed token JTI | Blocked (`TOKEN_REPLAY_DETECTED`) |
| MB-01 | Onboarding | Applicant attempts self-approval | Blocked (`SELF_APPROVAL_BLOCKED`) |
| MB-02 | Onboarding | Registration includes secrets/PINs/biometrics | Rejected (`PROHIBITED_SENSITIVE_FIELD`) |
| MB-03 | Onboarding | Directory approval keeps live integration disabled | `liveIntegrationStatus === "DISABLED"` |
| TI-01 | Tenant Isolation | Bank A reads Bank B restricted application | Denied (`PERMISSION_DENIED`) |
| TI-02 | Tenant Isolation | Revoked bank member accesses documents/audit | Denied synchronously |
