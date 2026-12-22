# SecureCross V2.1 — Security Rules Specification

## Data Invariants
1. **Default Deny**: No read or write succeeds unless matched by an explicit rule.
2. **Tenant Isolation**: A `bank_applications/{applicationId}` document, its `documents`, and its `audit_events` may only be read by its `applicantUid`, an `Active` member in `bank_memberships/{applicationId}_{uid}`, or a verified Platform Administrator.
3. **No Self-Approval**: Applicants may only create applications in `Draft` or `Submitted` status and may never transition to `Under Review`, `Additional Information Required`, `Approved`, `Rejected`, or `Suspended`.
4. **Separation of Listing & Integration**: During onboarding, `liveIntegrationStatus` must remain `DISABLED`. Directory approval creates a record in `directory_banks` with `liveIntegrationStatus: "DISABLED"`.
5. **No Raw Biometrics or Secrets**: Document metadata records store only `fileName`, `mimeType`, `sizeBytes`, and lowercase hex `sha256Checksum`.
6. **Immutable Audit Logs**: Neither applicants nor admins can update or delete `audit_events` or `bank_applications/{applicationId}/audit_events`.
7. **Admin Spoofing Prevention**: Platform admin checks require `request.auth.token.email_verified == true` or existence in `/admins/{uid}`.

## Adversarial "Dirty Dozen" Payloads Tested
1. Unauthenticated read of `/bank_applications/app-1` -> DENIED
2. Bank A applicant reading Bank B's `/bank_applications/bank-b-app` -> DENIED
3. Bank A applicant listing `/bank_applications` without `applicantUid == uid` filter -> DENIED
4. Bank A applicant submitting self-approved payload (`status: "Approved"`) -> DENIED
5. Bank A applicant updating `liveIntegrationStatus` to `"AUTHORIZED_SANDBOX"` -> DENIED
6. Bank A applicant modifying `decisionTimestamp` or `lastReviewedByUid` -> DENIED
7. Unverified email spoofing `akhilteljeeru@gmail.com` (`email_verified: false`) -> DENIED
8. Shadow field injection (`isVerified: true`) on `bank_applications` create -> DENIED
9. Oversized ID injection (>128 chars) on `docId` or `applicationId` -> DENIED
10. Modifying or deleting an immutable `audit_events` record -> DENIED
11. Uploading non-hex or short `sha256Checksum` on `documents` -> DENIED
12. Revoked bank member reading `/bank_applications/{appId}/documents/{docId}` -> DENIED
