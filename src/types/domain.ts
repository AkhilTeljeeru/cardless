import { z } from 'zod';
import type { UserRole } from '../lib/rbac.ts';

export type { UserRole };

export const PROTOTYPE_DAILY_LIMIT_INR = 50000;

export interface StaffRoleProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  bankId?: string;
  homeBranchId?: string;
  homeBranchName?: string;
  status: 'Active' | 'Revoked';
  assignedByUid: string;
  createdAt: string;
  updatedAt: string;
}

export type BankApplicationStatus =
  | 'Draft'
  | 'Submitted'
  | 'Under Review'
  | 'Additional Information Required'
  | 'Approved'
  | 'Rejected'
  | 'Suspended';

export const BANK_APPLICATION_STATUSES: BankApplicationStatus[] = [
  'Draft',
  'Submitted',
  'Under Review',
  'Additional Information Required',
  'Approved',
  'Rejected',
  'Suspended',
];

export const ADMIN_ALLOWED_TRANSITIONS: Record<BankApplicationStatus, BankApplicationStatus[]> = {
  Draft: [],
  Submitted: ['Under Review', 'Additional Information Required', 'Rejected'],
  'Under Review': ['Additional Information Required', 'Approved', 'Rejected'],
  'Additional Information Required': ['Under Review', 'Rejected'],
  Approved: ['Suspended'],
  Rejected: ['Under Review'],
  Suspended: ['Approved'],
};

export const APPLICANT_ALLOWED_TRANSITIONS: Record<BankApplicationStatus, BankApplicationStatus[]> = {
  Draft: ['Draft', 'Submitted'],
  Submitted: [],
  'Under Review': [],
  'Additional Information Required': ['Submitted'],
  Approved: [],
  Rejected: [],
  Suspended: [],
};

export type LiveIntegrationStatus = 'DISABLED' | 'PENDING_AUTHORIZATION' | 'AUTHORIZED_SANDBOX';
export type BranchType = 'Headquarters' | 'Full-Service' | 'Regional Hub' | 'Cross-Branch Node';
export type TechIntegrationTier = 'Directory Only' | 'Sandbox Planned' | 'mTLS Planned';
export type DocumentType =
  | 'Banking License'
  | 'Certificate of Incorporation'
  | 'Board Resolution'
  | 'Authorized Rep Mandate'
  | 'Regulatory Good Standing'
  | 'Technical Architecture Attestation';
export type DocumentVerificationStatus = 'Pending' | 'Verified' | 'Rejected' | 'Additional Info Needed';
export type BankMemberRole = 'bank_admin' | 'branch_operator' | 'compliance_auditor' | 'integration_lead';
export type WithdrawalStatus =
  | 'PENDING_VERIFICATION'
  | 'VERIFIED'
  | 'HOME_BRANCH_CHECKED'
  | 'AUTHORIZED'
  | 'REDEEMED'
  | 'REJECTED';

export const ForbiddenOnboardingKeyPatterns = [
  /password/i,
  /secret/i,
  /api[_-]?key/i,
  /private[_-]?key/i,
  /biometric/i,
  /fingerprint/i,
  /face[_-]?template/i,
  /customer[_-]?pin/i,
  /otp/i,
  /cvv/i,
  /card[_-]?number/i,
];

export const BankApplicationInputSchema = z.object({
  legalName: z.string().trim().min(2).max(160),
  tradeName: z.string().trim().min(2).max(120),
  entityType: z.string().trim().min(2).max(80),
  country: z.string().trim().min(2).max(80),
  incorporationDate: z.string().trim().min(8).max(20),
  headquartersAddress: z.string().trim().min(5).max(240),
  headquartersCity: z.string().trim().min(2).max(100),
  regulatorName: z.string().trim().min(2).max(140),
  registrationNumber: z.string().trim().min(3).max(80),
  regulatoryJurisdiction: z.string().trim().min(2).max(100),
  swiftBic: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{8,11}$/, 'SWIFT/BIC must be 8 to 11 uppercase alphanumeric characters'),
  officialEmail: z.string().trim().email().max(160),
  officialPhone: z.string().trim().min(6).max(32),
  officialWebsite: z
    .string()
    .trim()
    .min(8)
    .max(240)
    .refine(
      (v) => v.startsWith('https://') || v.startsWith('http://'),
      'Website must start with https:// or http://'
    ),
  authorizedRepName: z.string().trim().min(2).max(120),
  authorizedRepTitle: z.string().trim().min(2).max(100),
  authorizedRepEmail: z.string().trim().email().max(160),
  authorizedRepIdRef: z.string().trim().min(3).max(64),
  initialBranchCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{2,32}$/, 'Branch code must be 2-32 uppercase letters, digits, _ or -'),
  initialBranchName: z.string().trim().min(2).max(120),
  initialBranchCity: z.string().trim().min(2).max(80),
  initialBranchAddress: z.string().trim().min(5).max(240),
  initialBranchRoutingCode: z.string().trim().min(4).max(24),
  initialBranchType: z.enum(['Headquarters', 'Full-Service', 'Regional Hub', 'Cross-Branch Node']),
  techContactName: z.string().trim().min(2).max(120),
  techContactEmail: z.string().trim().email().max(160),
  techContactPhone: z.string().trim().min(6).max(32),
  techIntegrationTier: z.enum(['Directory Only', 'Sandbox Planned', 'mTLS Planned']),
});

export type BankApplicationInput = z.infer<typeof BankApplicationInputSchema>;

export interface BankApplication extends BankApplicationInput {
  applicationId: string;
  applicantUid: string;
  applicantEmail: string;
  status: BankApplicationStatus;
  liveIntegrationStatus: LiveIntegrationStatus;
  reviewNotes?: string;
  lastReviewedByUid?: string;
  lastReviewedByEmail?: string;
  decisionTimestamp?: string;
  approvedBankId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DirectoryBank {
  bankId: string;
  applicationId: string;
  legalName: string;
  tradeName: string;
  entityType: string;
  country: string;
  headquartersCity: string;
  regulatorName: string;
  registrationNumber: string;
  swiftBic: string;
  officialWebsite: string;
  officialContactEmail: string;
  listingStatus: 'Approved' | 'Suspended';
  liveIntegrationStatus: LiveIntegrationStatus;
  approvedByUid: string;
  approvedByEmail: string;
  approvedAt: string;
  updatedAt: string;
}

export interface DirectoryBranch {
  branchId: string;
  bankId: string;
  branchCode: string;
  branchName: string;
  city: string;
  address: string;
  routingCode: string;
  branchType: BranchType;
  status: 'Active' | 'Suspended';
  createdAt: string;
  updatedAt: string;
}

export const DocumentMetaInputSchema = z.object({
  documentType: z.enum([
    'Banking License',
    'Certificate of Incorporation',
    'Board Resolution',
    'Authorized Rep Mandate',
    'Regulatory Good Standing',
    'Technical Architecture Attestation',
  ]),
  fileName: z.string().trim().min(3).max(160),
  mimeType: z.enum(['application/pdf', 'image/png', 'image/jpeg']),
  sizeBytes: z.number().int().positive().max(20971520),
  sha256Checksum: z.string().trim().toLowerCase().regex(/^[a-f0-9]{64}$/, 'Must be a 64-character hex SHA-256 checksum'),
});

export interface BankDocumentMeta {
  docId: string;
  applicationId: string;
  uploadedByUid: string;
  documentType: DocumentType;
  fileName: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg';
  sizeBytes: number;
  sha256Checksum: string;
  verificationStatus: DocumentVerificationStatus;
  verifierNotes?: string;
  verifiedByUid?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BankMembership {
  membershipId: string;
  bankId: string;
  userUid: string;
  userEmail: string;
  role: BankMemberRole;
  status: 'Active' | 'Revoked';
  assignedByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface BankAuditEvent {
  eventId: string;
  applicationId: string;
  actorUid: string;
  actorEmail: string;
  eventType: string;
  fromStatus?: string;
  toStatus?: string;
  outcome: 'SUCCESS' | 'DENIED' | 'INFO';
  summary: string;
  createdAt: string;
}

export interface CoreBranch {
  id: string;
  branchCode: string;
  name: string;
  city: string;
  routingCode: string;
  bankName: string;
  isHomeEligible: boolean;
}

export interface SyntheticCustomer {
  id: string;
  customerRef: string;
  fullName: string;
  homeBranchId: string;
  accountStatus: 'ACTIVE' | 'FROZEN' | 'DORMANT';
  availableBalance: number;
  dailyLimit: number;
  priorDailyUsage: number;
  riskFlag: 'LOW' | 'ELEVATED';
}

export interface WithdrawalTransaction {
  transactionId: string;
  transactionRef: string;
  ownerUid: string;
  operatorEmail: string;
  customerId: string;
  customerRef: string;
  customerName: string;
  homeBranchId: string;
  branchId: string;
  branchName: string;
  amount: number;
  status: WithdrawalStatus;
  verificationMode: 'SIMULATED_MOCK';
  faceResult: 'PENDING' | 'PASS' | 'FAIL';
  livenessResult: 'PENDING' | 'PASS' | 'FAIL';
  biometricResult: 'PENDING' | 'PASS' | 'FAIL';
  homeBranchResult: 'PENDING' | 'VERIFIED' | 'UNAVAILABLE' | 'INELIGIBLE';
  tokenJti?: string;
  rejectionReason?: string;
  remainingDailyAllowance?: number;
  createdAt: string;
  updatedAt: string;
}

export interface SecurityAuditEvent {
  eventId: string;
  ownerUid: string;
  actorEmail: string;
  eventType: string;
  transactionRef?: string;
  branchId?: string;
  outcome: 'SUCCESS' | 'REJECTED' | 'BLOCKED' | 'INFO';
  reasonCode: string;
  correlationId?: string;
  detail: string;
  createdAt: string;
}

export interface SecurityLabCheckResult {
  testId: string;
  category: 'Withdrawal' | 'Authorization' | 'Verification' | 'Tenant Isolation' | 'Onboarding';
  title: string;
  expected: string;
  actual: string;
  passed: boolean;
  evidence: string;
  executedAt: string;
}

export type WithdrawalApplicationStatus =
  | 'Identity Verification Pending'
  | 'Home-Branch Validation Pending'
  | 'Home-Branch Validation Failed'
  | 'Pending Home-Branch Approval'
  | 'Home-Branch Approved'
  | 'Home-Branch Rejected'
  | 'Final Transaction Authorization Pending'
  | 'Withdrawal Authorized'
  | 'Withdrawal Rejected'
  | 'Expired'
  | 'Cancelled';

export const WITHDRAWAL_APP_ALLOWED_TRANSITIONS: Record<WithdrawalApplicationStatus, WithdrawalApplicationStatus[]> = {
  'Identity Verification Pending': ['Home-Branch Validation Pending', 'Withdrawal Rejected', 'Cancelled', 'Expired'],
  'Home-Branch Validation Pending': ['Pending Home-Branch Approval', 'Home-Branch Validation Failed', 'Expired'],
  'Home-Branch Validation Failed': ['Withdrawal Rejected'],
  'Pending Home-Branch Approval': ['Home-Branch Approved', 'Home-Branch Rejected', 'Expired', 'Cancelled'],
  'Home-Branch Approved': ['Final Transaction Authorization Pending', 'Withdrawal Authorized', 'Withdrawal Rejected'],
  'Home-Branch Rejected': [],
  'Final Transaction Authorization Pending': ['Withdrawal Authorized', 'Withdrawal Rejected', 'Expired'],
  'Withdrawal Authorized': [],
  'Withdrawal Rejected': [],
  Expired: [],
  Cancelled: [],
};

export interface WithdrawalApplication {
  applicationId: string;
  transactionRef: string;
  submitterUid: string;
  submitterEmail: string;
  requestingBankId: string;
  requestingBankName: string;
  requestingBranchId: string;
  requestingBranchCode: string;
  requestingBranchName: string;
  homeBankName: string;
  homeBranchId: string;
  homeBranchCode: string;
  homeBranchName: string;
  customerId: string;
  customerRef: string;
  customerName: string;
  maskedAccountNumber: string;
  accountType: string;
  accountStatus: string;
  requestedAmount: number;
  dailyLimitPolicy: number;
  faceResult: 'PASS' | 'FAIL' | 'NOT_CONFIGURED';
  livenessResult: 'PASS' | 'FAIL' | 'NOT_CONFIGURED';
  biometricResult: 'PASS' | 'FAIL' | 'NOT_CONFIGURED';
  verificationMode: 'SIMULATED_MOCK' | 'HARDWARE_REQUIRED';
  homeBranchValidation: 'VERIFIED' | 'FAILED';
  riskStatus: 'LOW' | 'ELEVATED';
  status: WithdrawalApplicationStatus;
  decisionByUid?: string;
  decisionByEmail?: string;
  decisionTimestamp?: string;
  decisionReason?: string;
  tokenJti?: string;
  finalTransactionStatus?: 'PENDING' | 'AUTHORIZED' | 'REDEEMED' | 'REJECTED';
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationTimelineEvent {
  eventId: string;
  applicationId: string;
  eventType: string;
  status: WithdrawalApplicationStatus;
  actorEmail: string;
  description: string;
  createdAt: string;
}

export interface AppNotification {
  notificationId: string;
  recipientUid: string;
  targetBranchId: string;
  targetRole: 'home_branch' | 'non_home_branch' | 'platform_admin';
  applicationId?: string;
  title: string;
  message: string;
  severity: 'info' | 'success' | 'warning' | 'error';
  read: boolean;
  createdAt: string;
}

export function maskAccountNumber(accountNumber: string): string {
  const digits = accountNumber.replace(/\D/g, '');
  if (digits.length < 4) return 'XXXX-XXXX';
  return `XXXX-XXXX-${digits.slice(-4)}`;
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(amount);
}

export function generateSafeId(prefix: string): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  return `${prefix}-${rand}`;
}

export function isAllowedHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
