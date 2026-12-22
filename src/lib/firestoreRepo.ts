import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';
import { DEMO_DIRECTORY_BANKS } from './syntheticData.ts';
import {
  PLATFORM_ADMIN_EMAIL,
  generateSafeId,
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
  type WithdrawalTransaction,
} from '../types/domain.ts';

export function isCurrentUserPlatformAdmin(email?: string | null, emailVerified?: boolean | null): boolean {
  return Boolean(emailVerified && email && email.toLowerCase() === PLATFORM_ADMIN_EMAIL.toLowerCase());
}

// ─── Approved Directory Reads & Seeding ──────────────────────────────────────
export async function fetchApprovedDirectoryBanks(includeSuspended = false): Promise<DirectoryBank[]> {
  const path = 'directory_banks';
  try {
    const q = includeSuspended
      ? query(collection(db, path), limit(50))
      : query(collection(db, path), where('listingStatus', '==', 'Approved'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DirectoryBank);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchBankBranches(bankId: string): Promise<DirectoryBranch[]> {
  const path = `directory_banks/${bankId}/branches`;
  try {
    const q = query(collection(db, path), where('status', '==', 'Active'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DirectoryBranch);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function seedDemoDirectoryBanks(): Promise<number> {
  const user = auth.currentUser;
  if (!user || !isCurrentUserPlatformAdmin(user.email, user.emailVerified)) {
    throw new Error('Only a verified platform administrator can seed directory records.');
  }
  const batch = writeBatch(db);
  for (const item of DEMO_DIRECTORY_BANKS) {
    batch.set(doc(db, 'directory_banks', item.bank.bankId), item.bank);
    for (const br of item.branches) {
      batch.set(doc(db, `directory_banks/${item.bank.bankId}/branches`, br.branchId), br);
    }
  }
  try {
    await batch.commit();
    return DEMO_DIRECTORY_BANKS.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'directory_banks');
  }
}

export async function addAuthorizedBranch(
  bankId: string,
  payload: Omit<DirectoryBranch, 'branchId' | 'bankId' | 'status' | 'createdAt' | 'updatedAt'>
): Promise<DirectoryBranch> {
  const branchId = generateSafeId('dbranch');
  const now = new Date().toISOString();
  const branch: DirectoryBranch = {
    branchId,
    bankId,
    branchCode: payload.branchCode.trim().toUpperCase(),
    branchName: payload.branchName.trim(),
    city: payload.city.trim(),
    address: payload.address.trim(),
    routingCode: payload.routingCode.trim().toUpperCase(),
    branchType: payload.branchType,
    status: 'Active',
    createdAt: now,
    updatedAt: now,
  };
  const path = `directory_banks/${bankId}/branches`;
  try {
    await setDoc(doc(db, path, branchId), branch);
    return branch;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateDirectoryBankIntegrationStatus(
  bankId: string,
  listingStatus: 'Approved' | 'Suspended',
  liveIntegrationStatus: LiveIntegrationStatus
): Promise<void> {
  const path = `directory_banks/${bankId}`;
  try {
    await updateDoc(doc(db, 'directory_banks', bankId), {
      listingStatus,
      liveIntegrationStatus,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ─── Bank Onboarding Applications (Tenant-Isolated) ──────────────────────────
export async function fetchMyBankApplications(uid: string): Promise<BankApplication[]> {
  const path = 'bank_applications';
  try {
    const q = query(collection(db, path), where('applicantUid', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as BankApplication)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllBankApplicationsForAdmin(): Promise<BankApplication[]> {
  const path = 'bank_applications';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as BankApplication)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createBankApplication(
  input: BankApplicationInput,
  initialStatus: 'Draft' | 'Submitted'
): Promise<BankApplication> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Please sign in with Google to submit a bank application.');
  }
  const applicationId = generateSafeId('app');
  const now = new Date().toISOString();
  const appDoc: BankApplication = {
    applicationId,
    applicantUid: user.uid,
    applicantEmail: user.email,
    status: initialStatus,
    ...input,
    liveIntegrationStatus: 'DISABLED',
    createdAt: now,
    updatedAt: now,
  };
  const path = `bank_applications/${applicationId}`;
  try {
    await setDoc(doc(db, 'bank_applications', applicationId), appDoc);
    await appendBankAuditEvent(applicationId, {
      eventType: initialStatus === 'Submitted' ? 'APPLICATION_SUBMITTED' : 'APPLICATION_DRAFT_CREATED',
      toStatus: initialStatus,
      outcome: 'SUCCESS',
      summary: `${input.legalName} application saved as ${initialStatus}. Live banking integration remains DISABLED.`,
    });
    return appDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateApplicantBankApplication(
  applicationId: string,
  input: BankApplicationInput,
  targetStatus: 'Draft' | 'Submitted',
  previousStatus: BankApplicationStatus
): Promise<void> {
  const path = `bank_applications/${applicationId}`;
  try {
    await updateDoc(doc(db, 'bank_applications', applicationId), {
      ...input,
      status: targetStatus,
      updatedAt: new Date().toISOString(),
    });
    await appendBankAuditEvent(applicationId, {
      eventType: targetStatus === 'Submitted' ? 'APPLICATION_SUBMITTED' : 'APPLICATION_UPDATED',
      fromStatus: previousStatus,
      toStatus: targetStatus,
      outcome: 'SUCCESS',
      summary: `Applicant updated ${input.legalName} application (${previousStatus} -> ${targetStatus}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminReviewBankApplication(
  app: BankApplication,
  targetStatus: BankApplicationStatus,
  reviewNotes: string
): Promise<{ approvedBankId?: string }> {
  const admin = auth.currentUser;
  if (!admin || !admin.email || !isCurrentUserPlatformAdmin(admin.email, admin.emailVerified)) {
    throw new Error('Platform administrator credentials are required.');
  }
  const now = new Date().toISOString();
  const path = `bank_applications/${app.applicationId}`;
  let approvedBankId = app.approvedBankId;

  try {
    if (targetStatus === 'Approved' && !approvedBankId) {
      approvedBankId = generateSafeId('bank');
      const directoryBank: DirectoryBank = {
        bankId: approvedBankId,
        applicationId: app.applicationId,
        legalName: app.legalName,
        tradeName: app.tradeName,
        entityType: app.entityType,
        country: app.country,
        headquartersCity: app.headquartersCity,
        regulatorName: app.regulatorName,
        registrationNumber: app.registrationNumber,
        swiftBic: app.swiftBic,
        officialWebsite: app.officialWebsite,
        officialContactEmail: app.officialEmail,
        listingStatus: 'Approved',
        // Directory listing approval is strictly separated from real banking integration authorization.
        liveIntegrationStatus: 'DISABLED',
        approvedByUid: admin.uid,
        approvedByEmail: admin.email,
        approvedAt: now,
        updatedAt: now,
      };
      const initialBranchId = generateSafeId('dbranch');
      const branch: DirectoryBranch = {
        branchId: initialBranchId,
        bankId: approvedBankId,
        branchCode: app.initialBranchCode,
        branchName: app.initialBranchName,
        city: app.initialBranchCity,
        address: app.initialBranchAddress,
        routingCode: app.initialBranchRoutingCode,
        branchType: app.initialBranchType,
        status: 'Active',
        createdAt: now,
        updatedAt: now,
      };
      const membershipId = `${approvedBankId}_${app.applicantUid}`;
      const membership: BankMembership = {
        membershipId,
        bankId: approvedBankId,
        userUid: app.applicantUid,
        userEmail: app.applicantEmail,
        role: 'bank_admin',
        status: 'Active',
        assignedByUid: admin.uid,
        createdAt: now,
        updatedAt: now,
      };

      const batch = writeBatch(db);
      batch.set(doc(db, 'directory_banks', approvedBankId), directoryBank);
      batch.set(doc(db, `directory_banks/${approvedBankId}/branches`, initialBranchId), branch);
      batch.set(doc(db, 'bank_memberships', membershipId), membership);
      batch.update(doc(db, 'bank_applications', app.applicationId), {
        status: 'Approved',
        reviewNotes: reviewNotes.trim() || 'Approved for public directory listing (live banking integration remains DISABLED).',
        lastReviewedByUid: admin.uid,
        lastReviewedByEmail: admin.email,
        decisionTimestamp: now,
        approvedBankId,
        liveIntegrationStatus: 'DISABLED',
        updatedAt: now,
      });
      await batch.commit();
    } else {
      const updates: Record<string, unknown> = {
        status: targetStatus,
        reviewNotes: reviewNotes.trim(),
        lastReviewedByUid: admin.uid,
        lastReviewedByEmail: admin.email,
        decisionTimestamp: now,
        updatedAt: now,
      };
      await updateDoc(doc(db, 'bank_applications', app.applicationId), updates);
      if (app.approvedBankId && (targetStatus === 'Suspended' || targetStatus === 'Approved')) {
        await updateDoc(doc(db, 'directory_banks', app.approvedBankId), {
          listingStatus: targetStatus === 'Suspended' ? 'Suspended' : 'Approved',
          updatedAt: now,
        });
      }
    }

    await appendBankAuditEvent(app.applicationId, {
      eventType: `ADMIN_STATUS_${targetStatus.toUpperCase().replace(/\s+/g, '_')}`,
      fromStatus: app.status,
      toStatus: targetStatus,
      outcome: 'SUCCESS',
      summary: `Admin ${admin.email} transitioned ${app.legalName} from ${app.status} to ${targetStatus}. ${reviewNotes.trim()}`.slice(0, 480),
    });

    return { approvedBankId };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ─── Document Metadata Subcollection ─────────────────────────────────────────
export async function fetchApplicationDocuments(applicationId: string): Promise<BankDocumentMeta[]> {
  const path = `bank_applications/${applicationId}/documents`;
  try {
    const q = query(collection(db, path), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as BankDocumentMeta)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addApplicationDocumentMeta(
  applicationId: string,
  meta: Omit<BankDocumentMeta, 'docId' | 'applicationId' | 'uploadedByUid' | 'verificationStatus' | 'createdAt' | 'updatedAt'>
): Promise<BankDocumentMeta> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in required.');
  const docId = generateSafeId('doc');
  const now = new Date().toISOString();
  const record: BankDocumentMeta = {
    docId,
    applicationId,
    uploadedByUid: user.uid,
    ...meta,
    verificationStatus: 'Pending',
    createdAt: now,
    updatedAt: now,
  };
  const path = `bank_applications/${applicationId}/documents`;
  try {
    await setDoc(doc(db, path, docId), record);
    await appendBankAuditEvent(applicationId, {
      eventType: 'DOCUMENT_METADATA_ATTACHED',
      outcome: 'INFO',
      summary: `Attached metadata for ${meta.documentType}: ${meta.fileName} (SHA-256 ${meta.sha256Checksum.slice(0, 12)}...).`,
    });
    return record;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function verifyApplicationDocument(
  applicationId: string,
  docId: string,
  verificationStatus: DocumentVerificationStatus,
  verifierNotes: string
): Promise<void> {
  const admin = auth.currentUser;
  if (!admin || !isCurrentUserPlatformAdmin(admin.email, admin.emailVerified)) {
    throw new Error('Platform admin required to verify documents.');
  }
  const path = `bank_applications/${applicationId}/documents/${docId}`;
  try {
    await updateDoc(doc(db, `bank_applications/${applicationId}/documents`, docId), {
      verificationStatus,
      verifierNotes: verifierNotes.trim(),
      verifiedByUid: admin.uid,
      updatedAt: new Date().toISOString(),
    });
    await appendBankAuditEvent(applicationId, {
      eventType: 'DOCUMENT_VERIFICATION_UPDATED',
      outcome: 'SUCCESS',
      summary: `Document ${docId} marked ${verificationStatus}. ${verifierNotes.trim()}`.slice(0, 480),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ─── Bank Audit Events Subcollection ─────────────────────────────────────────
export async function fetchBankAuditEvents(applicationId: string): Promise<BankAuditEvent[]> {
  const path = `bank_applications/${applicationId}/audit_events`;
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as BankAuditEvent)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function appendBankAuditEvent(
  applicationId: string,
  event: Omit<BankAuditEvent, 'eventId' | 'applicationId' | 'actorUid' | 'actorEmail' | 'createdAt'>
): Promise<BankAuditEvent> {
  const user = auth.currentUser;
  if (!user || !user.email) throw new Error('Sign in required.');
  const eventId = generateSafeId('baev');
  const record: BankAuditEvent = {
    eventId,
    applicationId,
    actorUid: user.uid,
    actorEmail: user.email,
    ...event,
    createdAt: new Date().toISOString(),
  };
  const path = `bank_applications/${applicationId}/audit_events`;
  try {
    await setDoc(doc(db, path, eventId), record);
    return record;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ─── Bank Memberships (Tenant RBAC) ──────────────────────────────────────────
export async function fetchMyMemberships(uid: string): Promise<BankMembership[]> {
  const path = 'bank_memberships';
  try {
    const q = query(collection(db, path), where('userUid', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as BankMembership);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllMembershipsForAdmin(): Promise<BankMembership[]> {
  const path = 'bank_memberships';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as BankMembership);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertBankMembership(
  bankId: string,
  userUid: string,
  userEmail: string,
  role: BankMemberRole,
  status: 'Active' | 'Revoked'
): Promise<BankMembership> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Sign in required.');
  const membershipId = `${bankId}_${userUid}`;
  const path = `bank_memberships/${membershipId}`;
  const now = new Date().toISOString();
  try {
    const existingSnap = await getDoc(doc(db, 'bank_memberships', membershipId));
    if (existingSnap.exists()) {
      await updateDoc(doc(db, 'bank_memberships', membershipId), {
        role,
        status,
        updatedAt: now,
      });
      return { ...(existingSnap.data() as BankMembership), role, status, updatedAt: now };
    }
    const record: BankMembership = {
      membershipId,
      bankId,
      userUid: userUid.trim(),
      userEmail: userEmail.trim(),
      role,
      status,
      assignedByUid: actor.uid,
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(doc(db, 'bank_memberships', membershipId), record);
    return record;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ─── Core Withdrawals & Security Audit Events ────────────────────────────────
export async function fetchTransactions(uid: string, isAdmin: boolean): Promise<WithdrawalTransaction[]> {
  const path = 'transactions';
  try {
    const q = isAdmin
      ? query(collection(db, path), limit(100))
      : query(collection(db, path), where('ownerUid', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as WithdrawalTransaction)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createWithdrawalTransaction(tx: WithdrawalTransaction): Promise<void> {
  const path = `transactions/${tx.transactionId}`;
  try {
    await setDoc(doc(db, 'transactions', tx.transactionId), tx);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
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
  const path = `transactions/${transactionId}`;
  try {
    await updateDoc(doc(db, 'transactions', transactionId), {
      ...updates,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchSecurityAuditEvents(uid: string, isAdmin: boolean): Promise<SecurityAuditEvent[]> {
  const path = 'audit_events';
  try {
    const q = isAdmin
      ? query(collection(db, path), limit(150))
      : query(collection(db, path), where('ownerUid', '==', uid), limit(150));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as SecurityAuditEvent)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function appendSecurityAuditEvent(
  event: Omit<SecurityAuditEvent, 'eventId' | 'ownerUid' | 'actorEmail' | 'createdAt'>
): Promise<SecurityAuditEvent> {
  const user = auth.currentUser;
  if (!user || !user.email) throw new Error('Sign in required.');
  const eventId = generateSafeId('sev');
  const record: SecurityAuditEvent = {
    eventId,
    ownerUid: user.uid,
    actorEmail: user.email,
    ...event,
    createdAt: new Date().toISOString(),
  };
  const path = `audit_events/${eventId}`;
  try {
    await setDoc(doc(db, 'audit_events', eventId), record);
    return record;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
