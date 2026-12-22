import { authenticatedFetch, type AuthUser } from './authClient.ts';
import { resolveApiBaseUrl } from './notifications.ts';
import { canDecideWithdrawalApplication, type RoleActor, type UserRole } from './rbac.ts';
import {
  WITHDRAWAL_APP_ALLOWED_TRANSITIONS,
  generateSafeId,
  type AppNotification,
  type ApplicationTimelineEvent,
  type BankApplication,
  type BankApplicationInput,
  type BankApplicationStatus,
  type BankAuditEvent,
  type BankDocumentMeta,
  type BankMemberRole,
  type BankMembership,
  type DirectoryBank,
  type DirectoryBranch,
  type DocumentVerificationStatus,
  type LiveIntegrationStatus,
  type SecurityAuditEvent,
  type StaffRoleProfile,
  type WithdrawalApplication,
  type WithdrawalApplicationStatus,
  type WithdrawalTransaction,
} from '../types/domain.ts';

async function unwrapJson<T>(resp: Response, fallbackError: string): Promise<T> {
  const data = (await resp.json().catch(() => ({}))) as T & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || fallbackError);
  }
  return data;
}

export function isCurrentUserPlatformAdmin(user?: AuthUser | null): boolean {
  return Boolean(user && user.status === 'Active' && user.role === 'super_admin');
}

export async function fetchAllStaffRoles(): Promise<StaffRoleProfile[]> {
  const resp = await authenticatedFetch('/api/v1/data/staff-roles', { method: 'GET' });
  const data = await unwrapJson<{ roles: StaffRoleProfile[] }>(resp, 'Unable to load operator role assignments.');
  return data.roles || [];
}

export async function upsertStaffRole(input: {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  bankId?: string;
  homeBranchId?: string;
  homeBranchName?: string;
  status: 'Active' | 'Revoked';
}): Promise<StaffRoleProfile> {
  const cleanUid = input.uid.trim();
  if (!cleanUid) {
    throw new Error('Select or enter a valid operator ID.');
  }
  if (input.role === 'home_branch_officer' && !input.homeBranchId?.trim()) {
    throw new Error('A Home Branch Officer must be assigned to a specific Home Branch.');
  }
  const resp = await authenticatedFetch(`/api/v1/data/staff-roles/${encodeURIComponent(cleanUid)}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
  const data = await unwrapJson<{ role: StaffRoleProfile }>(resp, 'Unable to update operator role.');
  return data.role;
}

export function resolveEffectiveUserRole(params: {
  user: AuthUser | null;
  memberships: BankMembership[];
}): { role: UserRole; homeBranchId: string | null; homeBranchName: string | null; bankId: string | null } {
  const { user, memberships } = params;
  if (!user || user.status !== 'Active') {
    return {
      role: 'non_home_branch_officer',
      homeBranchId: null,
      homeBranchName: null,
      bankId: null,
    };
  }
  if (user.role === 'super_admin' || user.role === 'home_branch_officer' || user.role === 'bank_admin') {
    return {
      role: user.role,
      homeBranchId: user.homeBranchId || null,
      homeBranchName: user.homeBranchName || null,
      bankId: user.bankId || null,
    };
  }
  const activeBankAdmin = memberships.find((m) => m.status === 'Active' && m.role === 'bank_admin');
  if (activeBankAdmin) {
    return {
      role: 'bank_admin',
      homeBranchId: null,
      homeBranchName: null,
      bankId: activeBankAdmin.bankId,
    };
  }
  return {
    role: 'non_home_branch_officer',
    homeBranchId: null,
    homeBranchName: null,
    bankId: null,
  };
}

// ─── Approved Directory Reads & Seeding ──────────────────────────────────────
export async function fetchApprovedDirectoryBanks(includeSuspended = false): Promise<DirectoryBank[]> {
  const base = resolveApiBaseUrl();
  const url = `/api/v1/data/directory/banks${includeSuspended ? '?includeSuspended=true' : ''}`;
  const resp = includeSuspended
    ? await authenticatedFetch(url, { method: 'GET' })
    : await fetch(`${base}${url}`, { method: 'GET' });
  const data = await unwrapJson<{ banks: DirectoryBank[] }>(resp, 'Unable to load banks directory.');
  return data.banks || [];
}

export async function fetchBankBranches(bankId: string): Promise<DirectoryBranch[]> {
  const base = resolveApiBaseUrl();
  const resp = await fetch(`${base}/api/v1/data/directory/banks/${encodeURIComponent(bankId)}/branches`, {
    method: 'GET',
  });
  const data = await unwrapJson<{ branches: DirectoryBranch[] }>(resp, 'Unable to load authorized branches.');
  return data.branches || [];
}

export async function fetchAllBankBranches(
  banks: DirectoryBank[]
): Promise<Array<DirectoryBranch & { bankName: string }>> {
  const results: Array<DirectoryBranch & { bankName: string }> = [];
  for (const bank of banks) {
    if (bank.listingStatus !== 'Approved') continue;
    const branches = await fetchBankBranches(bank.bankId);
    for (const br of branches) {
      results.push({ ...br, bankName: bank.tradeName || bank.legalName });
    }
  }
  return results;
}

export async function seedDemoDirectoryBanks(): Promise<number> {
  const resp = await authenticatedFetch('/api/v1/data/directory/banks/seed', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  const data = await unwrapJson<{ seeded: number }>(resp, 'Unable to seed demo directory banks.');
  return data.seeded;
}

export async function addAuthorizedBranch(
  bankId: string,
  payload: Omit<DirectoryBranch, 'branchId' | 'bankId' | 'status' | 'createdAt' | 'updatedAt'>
): Promise<DirectoryBranch> {
  const resp = await authenticatedFetch(`/api/v1/data/directory/banks/${encodeURIComponent(bankId)}/branches`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = await unwrapJson<{ branch: DirectoryBranch }>(resp, 'Unable to add branch.');
  return data.branch;
}

export async function updateDirectoryBankIntegrationStatus(
  bankId: string,
  listingStatus: 'Approved' | 'Suspended',
  liveIntegrationStatus: LiveIntegrationStatus
): Promise<void> {
  const resp = await authenticatedFetch(`/api/v1/data/directory/banks/${encodeURIComponent(bankId)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ listingStatus, liveIntegrationStatus }),
  });
  await unwrapJson<{ updated: boolean }>(resp, 'Unable to update directory bank status.');
}

// ─── Bank Onboarding Applications (Tenant-Isolated) ──────────────────────────
export async function fetchMyBankApplications(): Promise<BankApplication[]> {
  const resp = await authenticatedFetch('/api/v1/data/bank-applications?scope=mine', { method: 'GET' });
  const data = await unwrapJson<{ applications: BankApplication[] }>(resp, 'Unable to load bank applications.');
  return data.applications || [];
}

export async function fetchAllBankApplicationsForAdmin(): Promise<BankApplication[]> {
  const resp = await authenticatedFetch('/api/v1/data/bank-applications?scope=all', { method: 'GET' });
  const data = await unwrapJson<{ applications: BankApplication[] }>(resp, 'Unable to load applications.');
  return data.applications || [];
}

export async function createBankApplication(
  input: BankApplicationInput,
  initialStatus: 'Draft' | 'Submitted'
): Promise<BankApplication> {
  const resp = await authenticatedFetch('/api/v1/data/bank-applications', {
    method: 'POST',
    body: JSON.stringify({ input, initialStatus }),
  });
  const data = await unwrapJson<{ application: BankApplication }>(resp, 'Unable to save bank application.');
  return data.application;
}

export async function updateApplicantBankApplication(
  applicationId: string,
  input: BankApplicationInput,
  targetStatus: 'Draft' | 'Submitted',
  _previousStatus: BankApplicationStatus
): Promise<void> {
  const resp = await authenticatedFetch(`/api/v1/data/bank-applications/${encodeURIComponent(applicationId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ input, targetStatus }),
  });
  await unwrapJson<{ application: BankApplication }>(resp, 'Unable to update bank application.');
}

export async function adminReviewBankApplication(
  app: BankApplication,
  targetStatus: BankApplicationStatus,
  reviewNotes: string
): Promise<{ approvedBankId?: string }> {
  const resp = await authenticatedFetch(`/api/v1/data/bank-applications/${encodeURIComponent(app.applicationId)}/review`, {
    method: 'POST',
    body: JSON.stringify({ targetStatus, reviewNotes }),
  });
  return unwrapJson<{ approvedBankId?: string }>(resp, 'Unable to review bank application.');
}

// ─── Document Metadata & Bank Audit Events ───────────────────────────────────
export async function fetchApplicationDocuments(applicationId: string): Promise<BankDocumentMeta[]> {
  const resp = await authenticatedFetch(
    `/api/v1/data/bank-applications/${encodeURIComponent(applicationId)}/documents`,
    { method: 'GET' }
  );
  const data = await unwrapJson<{ documents: BankDocumentMeta[] }>(resp, 'Unable to load document metadata.');
  return data.documents || [];
}

export async function addApplicationDocumentMeta(
  applicationId: string,
  meta: Omit<BankDocumentMeta, 'docId' | 'applicationId' | 'uploadedByUid' | 'verificationStatus' | 'createdAt' | 'updatedAt'>
): Promise<BankDocumentMeta> {
  const resp = await authenticatedFetch(
    `/api/v1/data/bank-applications/${encodeURIComponent(applicationId)}/documents`,
    { method: 'POST', body: JSON.stringify(meta) }
  );
  const data = await unwrapJson<{ document: BankDocumentMeta }>(resp, 'Unable to attach document metadata.');
  return data.document;
}

export async function verifyApplicationDocument(
  applicationId: string,
  docId: string,
  verificationStatus: DocumentVerificationStatus,
  verifierNotes: string
): Promise<void> {
  const resp = await authenticatedFetch(
    `/api/v1/data/bank-applications/${encodeURIComponent(applicationId)}/documents/${encodeURIComponent(docId)}`,
    { method: 'PATCH', body: JSON.stringify({ verificationStatus, verifierNotes }) }
  );
  await unwrapJson<{ document: BankDocumentMeta }>(resp, 'Unable to update document verification.');
}

export async function fetchBankAuditEvents(applicationId: string): Promise<BankAuditEvent[]> {
  const resp = await authenticatedFetch(
    `/api/v1/data/bank-applications/${encodeURIComponent(applicationId)}/audit-events`,
    { method: 'GET' }
  );
  const data = await unwrapJson<{ events: BankAuditEvent[] }>(resp, 'Unable to load bank audit trail.');
  return data.events || [];
}

// ─── Bank Memberships (Tenant RBAC) ──────────────────────────────────────────
export async function fetchMyMemberships(): Promise<BankMembership[]> {
  const resp = await authenticatedFetch('/api/v1/data/memberships?scope=mine', { method: 'GET' });
  const data = await unwrapJson<{ memberships: BankMembership[] }>(resp, 'Unable to load memberships.');
  return data.memberships || [];
}

export async function fetchAllMembershipsForAdmin(): Promise<BankMembership[]> {
  const resp = await authenticatedFetch('/api/v1/data/memberships?scope=all', { method: 'GET' });
  const data = await unwrapJson<{ memberships: BankMembership[] }>(resp, 'Unable to load all memberships.');
  return data.memberships || [];
}

export async function upsertBankMembership(
  bankId: string,
  userUid: string,
  userEmail: string,
  role: BankMemberRole,
  status: 'Active' | 'Revoked'
): Promise<BankMembership> {
  const resp = await authenticatedFetch('/api/v1/data/memberships', {
    method: 'PUT',
    body: JSON.stringify({ bankId, userUid, userEmail, role, status }),
  });
  const data = await unwrapJson<{ membership: BankMembership }>(resp, 'Unable to update bank membership.');
  return data.membership;
}

// ─── Core Withdrawals & Security Audit Events ────────────────────────────────
export async function fetchTransactions(): Promise<WithdrawalTransaction[]> {
  const resp = await authenticatedFetch('/api/v1/data/transactions', { method: 'GET' });
  const data = await unwrapJson<{ transactions: WithdrawalTransaction[] }>(resp, 'Unable to load transactions.');
  return data.transactions || [];
}

export async function createWithdrawalTransaction(tx: WithdrawalTransaction): Promise<void> {
  const resp = await authenticatedFetch('/api/v1/data/transactions', {
    method: 'POST',
    body: JSON.stringify({ transaction: tx }),
  });
  await unwrapJson<{ transaction: WithdrawalTransaction }>(resp, 'Unable to record withdrawal transaction.');
}

export async function updateWithdrawalTransaction(
  transactionId: string,
  updates: Partial<
    Pick<
      WithdrawalTransaction,
      | 'status'
      | 'faceResult'
      | 'livenessResult'
      | 'biometricResult'
      | 'homeBranchResult'
      | 'tokenJti'
      | 'rejectionReason'
      | 'remainingDailyAllowance'
    >
  >
): Promise<void> {
  const resp = await authenticatedFetch(`/api/v1/data/transactions/${encodeURIComponent(transactionId)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  await unwrapJson<{ transaction: WithdrawalTransaction }>(resp, 'Unable to update withdrawal transaction.');
}

export async function fetchSecurityAuditEvents(): Promise<SecurityAuditEvent[]> {
  const resp = await authenticatedFetch('/api/v1/data/audit-events', { method: 'GET' });
  const data = await unwrapJson<{ events: SecurityAuditEvent[] }>(resp, 'Unable to load security audit events.');
  return data.events || [];
}

export async function appendSecurityAuditEvent(
  event: Omit<SecurityAuditEvent, 'eventId' | 'ownerUid' | 'actorEmail' | 'createdAt'>
): Promise<SecurityAuditEvent> {
  const resp = await authenticatedFetch('/api/v1/data/audit-events', {
    method: 'POST',
    body: JSON.stringify(event),
  });
  const data = await unwrapJson<{ event: SecurityAuditEvent }>(resp, 'Unable to append audit event.');
  return data.event;
}

// ─── Home Branch Withdrawal Applications & Timeline ──────────────────────────
export async function fetchWithdrawalApplications(): Promise<WithdrawalApplication[]> {
  const resp = await authenticatedFetch('/api/v1/data/withdrawal-applications', { method: 'GET' });
  const data = await unwrapJson<{ applications: WithdrawalApplication[] }>(resp, 'Unable to load withdrawal applications.');
  return data.applications || [];
}

export async function fetchApplicationTimeline(applicationId: string): Promise<ApplicationTimelineEvent[]> {
  const resp = await authenticatedFetch(
    `/api/v1/data/withdrawal-applications/${encodeURIComponent(applicationId)}/history`,
    { method: 'GET' }
  );
  const data = await unwrapJson<{ history: ApplicationTimelineEvent[] }>(resp, 'Unable to load application timeline.');
  return data.history || [];
}

export async function createWithdrawalApplication(
  input: Omit<
    WithdrawalApplication,
    | 'applicationId'
    | 'submitterUid'
    | 'submitterEmail'
    | 'status'
    | 'finalTransactionStatus'
    | 'createdAt'
    | 'updatedAt'
  >
): Promise<WithdrawalApplication> {
  if (input.requestingBranchId === input.homeBranchId) {
    throw new Error('Requesting visiting branch must differ from the customer home branch.');
  }

  const applicationId = generateSafeId('wapp');
  const resp = await authenticatedFetch('/api/v1/home-branch/applications/submit', {
    method: 'POST',
    body: JSON.stringify({
      applicationId,
      ...input,
    }),
  });
  const data = await unwrapJson<{ application: WithdrawalApplication }>(
    resp,
    'Backend rejected withdrawal application submission.'
  );
  return data.application;
}

export async function decideWithdrawalApplication(
  application: WithdrawalApplication,
  targetStatus: Extract<WithdrawalApplicationStatus, 'Home-Branch Approved' | 'Home-Branch Rejected'>,
  reason: string,
  actorContext: RoleActor
): Promise<WithdrawalApplication> {
  const permission = canDecideWithdrawalApplication(actorContext, application);
  if (!permission.allowed) {
    throw new Error(permission.message || 'Not authorized to decide this withdrawal application.');
  }

  const allowed = WITHDRAWAL_APP_ALLOWED_TRANSITIONS[application.status] || [];
  if (!allowed.includes(targetStatus)) {
    throw new Error(`Duplicate or invalid decision blocked: cannot move from ${application.status} to ${targetStatus}.`);
  }
  if (targetStatus === 'Home-Branch Rejected' && reason.trim().length < 5) {
    throw new Error('A mandatory rejection reason (minimum 5 characters) is required.');
  }

  const cleanReason =
    reason.trim() ||
    (targetStatus === 'Home-Branch Approved'
      ? 'Verified by Home Branch Officer. Approved for final authorization checks.'
      : '');

  const resp = await authenticatedFetch('/api/v1/home-branch/applications/review', {
    method: 'POST',
    body: JSON.stringify({
      applicationId: application.applicationId,
      currentStatus: application.status,
      targetStatus,
      homeBranchId: application.homeBranchId,
      submitterUid: application.submitterUid,
      decisionReason: cleanReason,
    }),
  });
  const data = await unwrapJson<{
    decisionByUid: string;
    decisionByEmail: string;
    decisionTimestamp: string;
    application?: WithdrawalApplication;
  }>(resp, 'Server denied decision on this withdrawal application.');

  if (data.application) return data.application;
  return {
    ...application,
    status: targetStatus,
    decisionByUid: data.decisionByUid,
    decisionByEmail: data.decisionByEmail,
    decisionTimestamp: data.decisionTimestamp,
    decisionReason: cleanReason,
    finalTransactionStatus: targetStatus === 'Home-Branch Rejected' ? 'REJECTED' : 'PENDING',
    updatedAt: data.decisionTimestamp,
  };
}

export async function finalizeWithdrawalApplication(
  applicationId: string,
  status: Extract<WithdrawalApplicationStatus, 'Withdrawal Authorized' | 'Withdrawal Rejected'>,
  tokenJti?: string,
  reason?: string
): Promise<void> {
  const resp = await authenticatedFetch(
    `/api/v1/data/withdrawal-applications/${encodeURIComponent(applicationId)}/finalize`,
    {
      method: 'POST',
      body: JSON.stringify({ status, tokenJti, reason }),
    }
  );
  await unwrapJson<{ application: WithdrawalApplication }>(resp, 'Unable to finalize withdrawal application.');
}

// ─── Notifications ───────────────────────────────────────────────────────────
export async function fetchNotifications(): Promise<AppNotification[]> {
  const resp = await authenticatedFetch('/api/v1/data/notifications', { method: 'GET' });
  const data = await unwrapJson<{ notifications: AppNotification[] }>(resp, 'Unable to load notifications.');
  return data.notifications || [];
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const resp = await authenticatedFetch(
    `/api/v1/data/notifications/${encodeURIComponent(notificationId)}/read`,
    { method: 'PATCH', body: JSON.stringify({}) }
  );
  await unwrapJson<{ read: boolean }>(resp, 'Unable to mark notification read.');
}

// ─── Admin-Only Development Reset Helper ─────────────────────────────────────
export async function resetDevelopmentData(): Promise<{ deletedBanks: number; deletedApps: number }> {
  const resp = await authenticatedFetch('/api/v1/data/admin/reset', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  return unwrapJson<{ deletedBanks: number; deletedApps: number }>(
    resp,
    'Unable to reset development data.'
  );
}
