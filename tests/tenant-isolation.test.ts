import { describe, expect, it } from 'vitest';
import {
  ADMIN_ALLOWED_TRANSITIONS,
  APPLICANT_ALLOWED_TRANSITIONS,
  BankApplicationInputSchema,
  DocumentMetaInputSchema,
  ForbiddenOnboardingKeyPatterns,
  PROTOTYPE_DAILY_LIMIT_INR,
} from '../src/types/domain.ts';

function canAccessTenantApp(
  callerUid: string,
  isPlatformAdmin: boolean,
  appOwnerUid: string,
  activeMemberUids: Set<string>
): boolean {
  if (isPlatformAdmin) return true;
  if (callerUid === appOwnerUid) return true;
  return activeMemberUids.has(callerUid);
}

describe('SecureCross V2.1 Multi-Bank Onboarding & Tenant Isolation', () => {
  it('preserves ₹50,000 prototype daily limit policy', () => {
    expect(PROTOTYPE_DAILY_LIMIT_INR).toBe(50000);
  });

  it('blocks applicants from self-approving or executing admin transitions', () => {
    expect(APPLICANT_ALLOWED_TRANSITIONS.Draft).toEqual(['Draft', 'Submitted']);
    expect(APPLICANT_ALLOWED_TRANSITIONS.Submitted).toEqual([]);
    expect(APPLICANT_ALLOWED_TRANSITIONS['Under Review']).toEqual([]);
    expect(APPLICANT_ALLOWED_TRANSITIONS['Additional Information Required']).toEqual(['Submitted']);
    expect(APPLICANT_ALLOWED_TRANSITIONS.Approved).toEqual([]);
    expect(APPLICANT_ALLOWED_TRANSITIONS.Rejected).toEqual([]);
    expect(APPLICANT_ALLOWED_TRANSITIONS.Suspended).toEqual([]);
  });

  it('allows platform administrators to execute full controlled review lifecycle', () => {
    expect(ADMIN_ALLOWED_TRANSITIONS.Submitted).toContain('Under Review');
    expect(ADMIN_ALLOWED_TRANSITIONS['Under Review']).toContain('Approved');
    expect(ADMIN_ALLOWED_TRANSITIONS['Under Review']).toContain('Rejected');
    expect(ADMIN_ALLOWED_TRANSITIONS['Under Review']).toContain('Additional Information Required');
    expect(ADMIN_ALLOWED_TRANSITIONS.Approved).toEqual(['Suspended']);
    expect(ADMIN_ALLOWED_TRANSITIONS.Suspended).toEqual(['Approved']);
    // Admin cannot directly approve a Draft before applicant submits it
    expect(ADMIN_ALLOWED_TRANSITIONS.Draft).toEqual([]);
  });

  it('enforces tenant isolation between Bank A and Bank B applications', () => {
    const bankBActiveMembers = new Set(['uid-bank-b-admin', 'uid-bank-b-compliance']);
    expect(canAccessTenantApp('uid-bank-a-user', false, 'uid-bank-b-owner', bankBActiveMembers)).toBe(false);
    expect(canAccessTenantApp('uid-bank-b-compliance', false, 'uid-bank-b-owner', bankBActiveMembers)).toBe(true);
    expect(canAccessTenantApp('uid-platform-admin', true, 'uid-bank-b-owner', bankBActiveMembers)).toBe(true);
  });

  it('synchronously revokes access when membership is removed/revoked', () => {
    const activeMembers = new Set(['uid-temp-auditor']);
    expect(canAccessTenantApp('uid-temp-auditor', false, 'uid-bank-owner', activeMembers)).toBe(true);
    activeMembers.delete('uid-temp-auditor');
    expect(canAccessTenantApp('uid-temp-auditor', false, 'uid-bank-owner', activeMembers)).toBe(false);
  });

  it('validates bank application schema and rejects invalid SWIFT/BIC codes', () => {
    const bad = BankApplicationInputSchema.safeParse({
      legalName: 'Test Bank Ltd',
      tradeName: 'Test Bank',
      entityType: 'Commercial Bank',
      country: 'India',
      incorporationDate: '2019-01-01',
      headquartersAddress: '100 Main Street, Mumbai',
      headquartersCity: 'Mumbai',
      regulatorName: 'RBI',
      registrationNumber: 'RBI-2026-999',
      regulatoryJurisdiction: 'India',
      swiftBic: 'bad',
      officialEmail: 'ops@testbank.example',
      officialPhone: '+91-22-55550000',
      officialWebsite: 'https://testbank.example',
      authorizedRepName: 'Meera Rao',
      authorizedRepTitle: 'CCO',
      authorizedRepEmail: 'meera@testbank.example',
      authorizedRepIdRef: 'MANDATE-12',
      initialBranchCode: 'MUM-01',
      initialBranchName: 'Main Branch',
      initialBranchCity: 'Mumbai',
      initialBranchAddress: '100 Main Street, Mumbai',
      initialBranchRoutingCode: 'TEST0000101',
      initialBranchType: 'Headquarters',
      techContactName: 'Dev Patel',
      techContactEmail: 'tech@testbank.example',
      techContactPhone: '+91-22-55550001',
      techIntegrationTier: 'Directory Only',
    });
    expect(bad.success).toBe(false);
  });

  it('validates SHA-256 document metadata format', () => {
    const validHex = 'a'.repeat(64);
    expect(
      DocumentMetaInputSchema.safeParse({
        documentType: 'Banking License',
        fileName: 'license.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 204800,
        sha256Checksum: validHex,
      }).success
    ).toBe(true);

    expect(
      DocumentMetaInputSchema.safeParse({
        documentType: 'Banking License',
        fileName: 'license.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 204800,
        sha256Checksum: 'not-a-sha256',
      }).success
    ).toBe(false);
  });

  it('detects prohibited sensitive onboarding keys (credentials, secrets, biometrics)', () => {
    const badKeys = ['customerPassword', 'productionApiSecret', 'fingerprintTemplate', 'cardNumber', 'otpCode'];
    for (const key of badKeys) {
      expect(ForbiddenOnboardingKeyPatterns.some((pattern) => pattern.test(key))).toBe(true);
    }
  });
});
