import fs from 'node:fs';
import path from 'node:path';
import { DEMO_DIRECTORY_BANKS } from '../src/lib/syntheticData.ts';
import {
  ADMIN_ALLOWED_TRANSITIONS,
  APPLICANT_ALLOWED_TRANSITIONS,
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
  type WithdrawalApplication,
  type WithdrawalApplicationStatus,
  type WithdrawalTransaction,
  generateSafeId,
} from '../src/types/domain.ts';
import type { UserRole } from '../src/lib/rbac.ts';

interface DataStoreState {
  directoryBanks: DirectoryBank[];
  directoryBranches: DirectoryBranch[];
  bankApplications: BankApplication[];
  bankDocuments: BankDocumentMeta[];
  bankAuditEvents: BankAuditEvent[];
  bankMemberships: BankMembership[];
  transactions: WithdrawalTransaction[];
  securityAuditEvents: SecurityAuditEvent[];
  withdrawalApplications: WithdrawalApplication[];
  withdrawalTimelines: ApplicationTimelineEvent[];
  notifications: AppNotification[];
}

const DEFAULT_DATA_PATH = path.resolve(process.cwd(), '.data', 'securecross-data.json');

export interface ActorContext {
  uid: string;
  email: string;
  role: UserRole;
  homeBranchId: string | null;
  bankId: string | null;
}

export class DataStore {
  private readonly filePath: string;
  private readonly persist: boolean;
  private state: DataStoreState;

  constructor(options?: { filePath?: string; persist?: boolean }) {
    this.filePath = options?.filePath || DEFAULT_DATA_PATH;
    this.persist = options?.persist ?? true;
    this.state = this.load();
  }

  private emptyState(): DataStoreState {
    return {
      directoryBanks: [],
      directoryBranches: [],
      bankApplications: [],
      bankDocuments: [],
      bankAuditEvents: [],
      bankMemberships: [],
      transactions: [],
      securityAuditEvents: [],
      withdrawalApplications: [],
      withdrawalTimelines: [],
      notifications: [],
    };
  }

  private load(): DataStoreState {
    if (!this.persist) return this.emptyState();
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<DataStoreState>;
        return {
          directoryBanks: Array.isArray(parsed.directoryBanks) ? parsed.directoryBanks : [],
          directoryBranches: Array.isArray(parsed.directoryBranches) ? parsed.directoryBranches : [],
          bankApplications: Array.isArray(parsed.bankApplications) ? parsed.bankApplications : [],
          bankDocuments: Array.isArray(parsed.bankDocuments) ? parsed.bankDocuments : [],
          bankAuditEvents: Array.isArray(parsed.bankAuditEvents) ? parsed.bankAuditEvents : [],
          bankMemberships: Array.isArray(parsed.bankMemberships) ? parsed.bankMemberships : [],
          transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
          securityAuditEvents: Array.isArray(parsed.securityAuditEvents) ? parsed.securityAuditEvents : [],
          withdrawalApplications: Array.isArray(parsed.withdrawalApplications) ? parsed.withdrawalApplications : [],
          withdrawalTimelines: Array.isArray(parsed.withdrawalTimelines) ? parsed.withdrawalTimelines : [],
          notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
        };
      }
    } catch {
      // Fallback cleanly to empty store
    }
    return this.emptyState();
  }

  private save(): void {
    if (!this.persist) return;
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  private canReadBankApplication(actor: ActorContext, app: BankApplication): boolean {
    if (actor.role === 'super_admin') return true;
    if (app.applicantUid === actor.uid) return true;
    if (!app.approvedBankId) return false;
    return this.state.bankMemberships.some(
      (m) => m.bankId === app.approvedBankId && m.userUid === actor.uid && m.status === 'Active'
    );
  }

  private isBankAdminOrSuper(actor: ActorContext, bankId: string): boolean {
    if (actor.role === 'super_admin') return true;
    return this.state.bankMemberships.some(
      (m) => m.bankId === bankId && m.userUid === actor.uid && m.status === 'Active' && m.role === 'bank_admin'
    );
  }

  // ─── Directory Banks & Branches ────────────────────────────────────────────
  listDirectoryBanks(includeSuspended: boolean): DirectoryBank[] {
    return this.state.directoryBanks.filter(
      (b) => includeSuspended || b.listingStatus === 'Approved'
    );
  }

  listBankBranches(bankId: string): DirectoryBranch[] {
    return this.state.directoryBranches.filter(
      (br) => br.bankId === bankId && br.status === 'Active'
    );
  }

  seedDemoDirectoryBanks(): number {
    for (const item of DEMO_DIRECTORY_BANKS) {
      const idx = this.state.directoryBanks.findIndex((b) => b.bankId === item.bank.bankId);
      if (idx >= 0) {
        this.state.directoryBanks[idx] = item.bank;
      } else {
        this.state.directoryBanks.push(item.bank);
      }
      for (const br of item.branches) {
        const bIdx = this.state.directoryBranches.findIndex((x) => x.branchId === br.branchId);
        if (bIdx >= 0) {
          this.state.directoryBranches[bIdx] = br;
        } else {
          this.state.directoryBranches.push(br);
        }
      }
    }
    this.save();
    return DEMO_DIRECTORY_BANKS.length;
  }

  addAuthorizedBranch(
    actor: ActorContext,
    bankId: string,
    payload: Omit<DirectoryBranch, 'branchId' | 'bankId' | 'status' | 'createdAt' | 'updatedAt'>
  ): DirectoryBranch {
    if (!this.isBankAdminOrSuper(actor, bankId)) {
      const err = new Error('Only a Super Admin or active Bank Administrator may add branches.');
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }
    const now = new Date().toISOString();
    const branch: DirectoryBranch = {
      branchId: generateSafeId('dbranch'),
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
    this.state.directoryBranches.push(branch);
    this.save();
    return branch;
  }

  updateDirectoryBankStatus(
    bankId: string,
    listingStatus: 'Approved' | 'Suspended',
    liveIntegrationStatus: LiveIntegrationStatus
  ): void {
    const bank = this.state.directoryBanks.find((b) => b.bankId === bankId);
    if (!bank) {
      const err = new Error('Directory bank not found.');
      (err as Error & { statusCode?: number }).statusCode = 404;
      throw err;
    }
    bank.listingStatus = listingStatus;
    bank.liveIntegrationStatus = liveIntegrationStatus;
    bank.updatedAt = new Date().toISOString();
    this.save();
  }

  // ─── Bank Onboarding Applications ──────────────────────────────────────────
  listMyBankApplications(uid: string): BankApplication[] {
    return this.state.bankApplications
      .filter((a) => a.applicantUid === uid)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  listAllBankApplications(): BankApplication[] {
    return [...this.state.bankApplications].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  createBankApplication(
    actor: ActorContext,
    input: BankApplicationInput,
    initialStatus: 'Draft' | 'Submitted'
  ): BankApplication {
    const applicationId = generateSafeId('app');
    const now = new Date().toISOString();
    const record: BankApplication = {
      applicationId,
      applicantUid: actor.uid,
      applicantEmail: actor.email,
      status: initialStatus,
      ...input,
      liveIntegrationStatus: 'DISABLED',
      createdAt: now,
      updatedAt: now,
    };
    this.state.bankApplications.push(record);
    this.state.bankAuditEvents.push({
      eventId: generateSafeId('baev'),
      applicationId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      eventType: initialStatus === 'Submitted' ? 'APPLICATION_SUBMITTED' : 'APPLICATION_DRAFT_CREATED',
      toStatus: initialStatus,
      outcome: 'SUCCESS',
      summary: `${input.legalName} application saved as ${initialStatus}. Live banking integration remains DISABLED.`,
      createdAt: now,
    });
    this.save();
    return record;
  }

  updateApplicantBankApplication(
    actor: ActorContext,
    applicationId: string,
    input: BankApplicationInput,
    targetStatus: 'Draft' | 'Submitted'
  ): BankApplication {
    const app = this.state.bankApplications.find((a) => a.applicationId === applicationId);
    if (!app) {
      const err = new Error('Bank application not found.');
      (err as Error & { statusCode?: number }).statusCode = 404;
      throw err;
    }
    if (app.applicantUid !== actor.uid && actor.role !== 'super_admin') {
      const err = new Error('You may only modify your own bank application.');
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }
    const allowed = APPLICANT_ALLOWED_TRANSITIONS[app.status] || [];
    if (!allowed.includes(targetStatus)) {
      const err = new Error(`Cannot transition application from "${app.status}" to "${targetStatus}".`);
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }
    const previousStatus = app.status;
    const now = new Date().toISOString();
    Object.assign(app, input, { status: targetStatus, updatedAt: now });
    this.state.bankAuditEvents.push({
      eventId: generateSafeId('baev'),
      applicationId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      eventType: targetStatus === 'Submitted' ? 'APPLICATION_SUBMITTED' : 'APPLICATION_UPDATED',
      fromStatus: previousStatus,
      toStatus: targetStatus,
      outcome: 'SUCCESS',
      summary: `Applicant updated ${input.legalName} application (${previousStatus} -> ${targetStatus}).`,
      createdAt: now,
    });
    this.save();
    return app;
  }

  adminReviewBankApplication(
    admin: ActorContext,
    applicationId: string,
    targetStatus: BankApplicationStatus,
    reviewNotes: string
  ): { approvedBankId?: string; application: BankApplication } {
    if (admin.role !== 'super_admin') {
      const err = new Error('Platform administrator credentials are required.');
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }
    const app = this.state.bankApplications.find((a) => a.applicationId === applicationId);
    if (!app) {
      const err = new Error('Bank application not found.');
      (err as Error & { statusCode?: number }).statusCode = 404;
      throw err;
    }
    const allowed = ADMIN_ALLOWED_TRANSITIONS[app.status] || [];
    if (!allowed.includes(targetStatus)) {
      const err = new Error(`Cannot transition application from "${app.status}" to "${targetStatus}".`);
      (err as Error & { statusCode?: number }).statusCode = 409;
      throw err;
    }
    const fromStatus = app.status;
    const now = new Date().toISOString();
    let approvedBankId = app.approvedBankId;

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
        liveIntegrationStatus: 'DISABLED',
        approvedByUid: admin.uid,
        approvedByEmail: admin.email,
        approvedAt: now,
        updatedAt: now,
      };
      const initialBranch: DirectoryBranch = {
        branchId: generateSafeId('dbranch'),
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
      this.state.directoryBanks.push(directoryBank);
      this.state.directoryBranches.push(initialBranch);
      this.state.bankMemberships.push(membership);
      app.approvedBankId = approvedBankId;
      app.liveIntegrationStatus = 'DISABLED';
    } else if (app.approvedBankId && (targetStatus === 'Suspended' || targetStatus === 'Approved')) {
      const bank = this.state.directoryBanks.find((b) => b.bankId === app.approvedBankId);
      if (bank) {
        bank.listingStatus = targetStatus === 'Suspended' ? 'Suspended' : 'Approved';
        bank.updatedAt = now;
      }
    }

    app.status = targetStatus;
    app.reviewNotes =
      reviewNotes.trim() ||
      (targetStatus === 'Approved'
        ? 'Approved for public directory listing (live banking integration remains DISABLED).'
        : '');
    app.lastReviewedByUid = admin.uid;
    app.lastReviewedByEmail = admin.email;
    app.decisionTimestamp = now;
    app.updatedAt = now;

    this.state.bankAuditEvents.push({
      eventId: generateSafeId('baev'),
      applicationId: app.applicationId,
      actorUid: admin.uid,
      actorEmail: admin.email,
      eventType: `ADMIN_STATUS_${targetStatus.toUpperCase().replace(/\s+/g, '_')}`,
      fromStatus,
      toStatus: targetStatus,
      outcome: 'SUCCESS',
      summary: `Admin ${admin.email} transitioned ${app.legalName} from ${fromStatus} to ${targetStatus}. ${reviewNotes.trim()}`.slice(0, 480),
      createdAt: now,
    });
    this.save();
    return { approvedBankId, application: app };
  }

  // ─── Bank Documents & Audit Events ─────────────────────────────────────────
  listApplicationDocuments(actor: ActorContext, applicationId: string): BankDocumentMeta[] {
    const app = this.state.bankApplications.find((a) => a.applicationId === applicationId);
    if (!app || !this.canReadBankApplication(actor, app)) {
      const err = new Error('Access denied to application documents.');
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }
    return this.state.bankDocuments
      .filter((d) => d.applicationId === applicationId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  addApplicationDocumentMeta(
    actor: ActorContext,
    applicationId: string,
    meta: Omit<BankDocumentMeta, 'docId' | 'applicationId' | 'uploadedByUid' | 'verificationStatus' | 'createdAt' | 'updatedAt'>
  ): BankDocumentMeta {
    const app = this.state.bankApplications.find((a) => a.applicationId === applicationId);
    if (!app || !this.canReadBankApplication(actor, app)) {
      const err = new Error('Access denied to attach documents to this application.');
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }
    const now = new Date().toISOString();
    const record: BankDocumentMeta = {
      docId: generateSafeId('doc'),
      applicationId,
      uploadedByUid: actor.uid,
      ...meta,
      verificationStatus: 'Pending',
      createdAt: now,
      updatedAt: now,
    };
    this.state.bankDocuments.push(record);
    this.state.bankAuditEvents.push({
      eventId: generateSafeId('baev'),
      applicationId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      eventType: 'DOCUMENT_METADATA_ATTACHED',
      outcome: 'INFO',
      summary: `Attached metadata for ${meta.documentType}: ${meta.fileName} (SHA-256 ${meta.sha256Checksum.slice(0, 12)}...).`,
      createdAt: now,
    });
    this.save();
    return record;
  }

  verifyApplicationDocument(
    admin: ActorContext,
    applicationId: string,
    docId: string,
    verificationStatus: DocumentVerificationStatus,
    verifierNotes: string
  ): BankDocumentMeta {
    if (admin.role !== 'super_admin') {
      const err = new Error('Platform admin required to verify documents.');
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }
    const doc = this.state.bankDocuments.find(
      (d) => d.applicationId === applicationId && d.docId === docId
    );
    if (!doc) {
      const err = new Error('Document metadata record not found.');
      (err as Error & { statusCode?: number }).statusCode = 404;
      throw err;
    }
    const now = new Date().toISOString();
    doc.verificationStatus = verificationStatus;
    doc.verifierNotes = verifierNotes.trim();
    doc.verifiedByUid = admin.uid;
    doc.updatedAt = now;
    this.state.bankAuditEvents.push({
      eventId: generateSafeId('baev'),
      applicationId,
      actorUid: admin.uid,
      actorEmail: admin.email,
      eventType: 'DOCUMENT_VERIFICATION_UPDATED',
      outcome: 'SUCCESS',
      summary: `Document ${docId} marked ${verificationStatus}. ${verifierNotes.trim()}`.slice(0, 480),
      createdAt: now,
    });
    this.save();
    return doc;
  }

  listBankAuditEvents(actor: ActorContext, applicationId: string): BankAuditEvent[] {
    const app = this.state.bankApplications.find((a) => a.applicationId === applicationId);
    if (!app || !this.canReadBankApplication(actor, app)) {
      const err = new Error('Access denied to bank application audit events.');
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }
    return this.state.bankAuditEvents
      .filter((e) => e.applicationId === applicationId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // ─── Bank Memberships ──────────────────────────────────────────────────────
  listMyMemberships(uid: string): BankMembership[] {
    return this.state.bankMemberships.filter((m) => m.userUid === uid);
  }

  listAllMemberships(): BankMembership[] {
    return [...this.state.bankMemberships];
  }

  upsertBankMembership(
    actor: ActorContext,
    bankId: string,
    userUid: string,
    userEmail: string,
    role: BankMemberRole,
    status: 'Active' | 'Revoked'
  ): BankMembership {
    if (!this.isBankAdminOrSuper(actor, bankId)) {
      const err = new Error('Only a Super Admin or active Bank Administrator may manage memberships.');
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }
    const cleanUid = userUid.trim();
    const membershipId = `${bankId}_${cleanUid}`;
    const now = new Date().toISOString();
    const existing = this.state.bankMemberships.find((m) => m.membershipId === membershipId);
    if (existing) {
      existing.role = role;
      existing.status = status;
      existing.updatedAt = now;
      this.save();
      return existing;
    }
    const record: BankMembership = {
      membershipId,
      bankId,
      userUid: cleanUid,
      userEmail: userEmail.trim(),
      role,
      status,
      assignedByUid: actor.uid,
      createdAt: now,
      updatedAt: now,
    };
    this.state.bankMemberships.push(record);
    this.save();
    return record;
  }

  // ─── Transactions & Security Audit Events ──────────────────────────────────
  listTransactions(actor: ActorContext): WithdrawalTransaction[] {
    const isAdmin = actor.role === 'super_admin';
    return this.state.transactions
      .filter((t) => isAdmin || t.ownerUid === actor.uid)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  createTransaction(actor: ActorContext, tx: WithdrawalTransaction): WithdrawalTransaction {
    const now = new Date().toISOString();
    const record: WithdrawalTransaction = {
      ...tx,
      ownerUid: actor.uid,
      operatorEmail: actor.email,
      createdAt: tx.createdAt || now,
      updatedAt: now,
    };
    this.state.transactions.push(record);
    this.save();
    return record;
  }

  updateTransaction(
    actor: ActorContext,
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
  ): WithdrawalTransaction {
    const tx = this.state.transactions.find((t) => t.transactionId === transactionId);
    if (!tx) {
      const err = new Error('Transaction not found.');
      (err as Error & { statusCode?: number }).statusCode = 404;
      throw err;
    }
    if (tx.ownerUid !== actor.uid && actor.role !== 'super_admin') {
      const err = new Error('Access denied to update this transaction.');
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }
    Object.assign(tx, updates, { updatedAt: new Date().toISOString() });
    this.save();
    return tx;
  }

  listSecurityAuditEvents(actor: ActorContext): SecurityAuditEvent[] {
    const isAdmin = actor.role === 'super_admin';
    return this.state.securityAuditEvents
      .filter((e) => isAdmin || e.ownerUid === actor.uid)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  appendSecurityAuditEvent(
    actor: ActorContext,
    event: Omit<SecurityAuditEvent, 'eventId' | 'ownerUid' | 'actorEmail' | 'createdAt'>
  ): SecurityAuditEvent {
    const record: SecurityAuditEvent = {
      eventId: generateSafeId('sev'),
      ownerUid: actor.uid,
      actorEmail: actor.email,
      ...event,
      createdAt: new Date().toISOString(),
    };
    this.state.securityAuditEvents.push(record);
    this.save();
    return record;
  }

  // ─── Withdrawal Applications & Timeline ────────────────────────────────────
  listWithdrawalApplications(actor: ActorContext): WithdrawalApplication[] {
    let items: WithdrawalApplication[];
    if (actor.role === 'super_admin') {
      items = this.state.withdrawalApplications;
    } else if (actor.role === 'home_branch_officer') {
      items = actor.homeBranchId
        ? this.state.withdrawalApplications.filter((a) => a.homeBranchId === actor.homeBranchId)
        : [];
    } else if (actor.role === 'non_home_branch_officer') {
      items = this.state.withdrawalApplications.filter((a) => a.submitterUid === actor.uid);
    } else {
      items = [];
    }
    return [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getWithdrawalApplication(applicationId: string): WithdrawalApplication | null {
    return this.state.withdrawalApplications.find((a) => a.applicationId === applicationId) || null;
  }

  saveWithdrawalApplication(record: WithdrawalApplication): WithdrawalApplication {
    const idx = this.state.withdrawalApplications.findIndex(
      (a) => a.applicationId === record.applicationId
    );
    if (idx >= 0) {
      this.state.withdrawalApplications[idx] = record;
    } else {
      this.state.withdrawalApplications.push(record);
    }
    this.save();
    return record;
  }

  listApplicationTimeline(actor: ActorContext, applicationId: string): ApplicationTimelineEvent[] {
    const app = this.getWithdrawalApplication(applicationId);
    if (app) {
      const allowed =
        actor.role === 'super_admin' ||
        app.submitterUid === actor.uid ||
        (actor.role === 'home_branch_officer' && actor.homeBranchId === app.homeBranchId);
      if (!allowed) {
        const err = new Error('Access denied to withdrawal application timeline.');
        (err as Error & { statusCode?: number }).statusCode = 403;
        throw err;
      }
    }
    return this.state.withdrawalTimelines
      .filter((e) => e.applicationId === applicationId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  appendApplicationTimeline(
    actor: ActorContext,
    applicationId: string,
    event: Omit<ApplicationTimelineEvent, 'eventId' | 'applicationId' | 'actorEmail' | 'createdAt'>
  ): ApplicationTimelineEvent {
    const record: ApplicationTimelineEvent = {
      eventId: generateSafeId('wtev'),
      applicationId,
      actorEmail: actor.email,
      ...event,
      createdAt: new Date().toISOString(),
    };
    this.state.withdrawalTimelines.push(record);
    this.save();
    return record;
  }

  finalizeWithdrawalApplication(
    actor: ActorContext,
    applicationId: string,
    status: Extract<WithdrawalApplicationStatus, 'Withdrawal Authorized' | 'Withdrawal Rejected'>,
    tokenJti?: string,
    reason?: string
  ): WithdrawalApplication {
    const app = this.getWithdrawalApplication(applicationId);
    if (!app) {
      const err = new Error('Withdrawal application not found.');
      (err as Error & { statusCode?: number }).statusCode = 404;
      throw err;
    }
    if (app.submitterUid !== actor.uid && actor.role !== 'super_admin') {
      const err = new Error('Access denied to finalize this withdrawal application.');
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }
    const now = new Date().toISOString();
    app.status = status;
    if (tokenJti) app.tokenJti = tokenJti;
    app.finalTransactionStatus = status === 'Withdrawal Authorized' ? 'REDEEMED' : 'REJECTED';
    app.updatedAt = now;
    this.appendApplicationTimeline(actor, applicationId, {
      eventType: status === 'Withdrawal Authorized' ? 'WITHDRAWAL_AUTHORIZED' : 'WITHDRAWAL_REJECTED',
      status,
      description:
        reason ||
        (status === 'Withdrawal Authorized'
          ? `Final transaction-security checks passed and single-use token ${tokenJti || ''} redeemed (simulated).`
          : 'Final transaction-security authorization denied.'),
    });
    this.save();
    return app;
  }

  // ─── Notifications ─────────────────────────────────────────────────────────
  listNotifications(actor: ActorContext): AppNotification[] {
    let items: AppNotification[];
    if (actor.role === 'super_admin') {
      items = this.state.notifications;
    } else if (actor.role === 'home_branch_officer' && actor.homeBranchId) {
      items = this.state.notifications.filter(
        (n) => n.targetBranchId === actor.homeBranchId && n.targetRole === 'home_branch'
      );
    } else {
      items = this.state.notifications.filter((n) => n.recipientUid === actor.uid);
    }
    return [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  createNotification(
    input: Omit<AppNotification, 'notificationId' | 'read' | 'createdAt'>
  ): AppNotification {
    const record: AppNotification = {
      notificationId: generateSafeId('notif'),
      ...input,
      read: false,
      createdAt: new Date().toISOString(),
    };
    this.state.notifications.push(record);
    this.save();
    return record;
  }

  markNotificationRead(actor: ActorContext, notificationId: string): void {
    const notif = this.state.notifications.find((n) => n.notificationId === notificationId);
    if (!notif) return;
    const allowed =
      actor.role === 'super_admin' ||
      notif.recipientUid === actor.uid ||
      (actor.role === 'home_branch_officer' &&
        notif.targetRole === 'home_branch' &&
        notif.targetBranchId === actor.homeBranchId);
    if (!allowed) {
      const err = new Error('Access denied to update this notification.');
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }
    notif.read = true;
    this.save();
  }

  resetDevelopmentData(): { deletedBanks: number; deletedApps: number } {
    const deletedBanks = this.state.directoryBanks.length;
    const deletedApps = this.state.bankApplications.length;
    this.state.directoryBanks = [];
    this.state.directoryBranches = [];
    this.state.bankApplications = [];
    this.state.bankDocuments = [];
    this.state.bankAuditEvents = [];
    this.save();
    return { deletedBanks, deletedApps };
  }
}

export const dataStore = new DataStore();
