import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface BankWithdrawalPolicy {
  perTransactionLimit: number;
  dailyLimit: number;
  manualReviewThreshold: number;
  maxDailyCount: number;
  allowCrossBranch: boolean;
  currency: 'INR';
  policyLabel: string;
  updatedAt: string;
}

export interface PocBank {
  bankId: string;
  legalName: string;
  tradeName: string;
  swiftBic: string;
  regulatoryRef: string;
  country: string;
  status: 'Active' | 'Suspended';
  liveIntegrationStatus: 'DISABLED';
  withdrawalPolicy: BankWithdrawalPolicy;
  createdAt: string;
  updatedAt: string;
}

export type PocBranchType = 'Home' | 'Visiting' | 'Both';

export interface PocBranch {
  branchId: string;
  bankId: string;
  branchCode: string;
  branchName: string;
  city: string;
  routingCode: string;
  branchType: PocBranchType;
  status: 'Active' | 'Suspended';
  createdAt: string;
  updatedAt: string;
}

export interface PocTestCustomer {
  customerId: string;
  customerRef: string;
  fullName: string;
  bankId: string;
  homeBranchId: string;
  maskedAccountNumber: string;
  accountType: 'Savings' | 'Current';
  accountStatus: 'ACTIVE' | 'FROZEN' | 'DORMANT';
  availableBalance: number;
  priorDailyUsage: number;
  priorDailyCount: number;
  riskFlag: 'LOW' | 'ELEVATED';
  isSynthetic: true;
  createdAt: string;
}

export type PocWithdrawalStatus =
  | 'Pending verification'
  | 'Identity verification failed'
  | 'Awaiting home-branch validation'
  | 'Awaiting approval'
  | 'Approved'
  | 'Rejected'
  | 'Cancelled'
  | 'Completed';

export type VerificationStepState =
  | 'Not started'
  | 'In progress'
  | 'Verified'
  | 'Failed'
  | 'Requires manual review';

export interface RiskCheckItem {
  checkKey: string;
  label: string;
  status: 'PASS' | 'FAIL' | 'REVIEW';
  detail: string;
  configuredLimit?: number;
}

export interface PocTimelineEntry {
  eventId: string;
  stage: string;
  status: PocWithdrawalStatus;
  actor: string;
  summary: string;
  timestamp: string;
}

export interface PocWithdrawalRequest {
  requestId: string;
  transactionRef: string;
  bankId: string;
  bankName: string;
  visitingBranchId: string;
  visitingBranchCode: string;
  visitingBranchName: string;
  homeBranchId?: string;
  homeBranchCode?: string;
  homeBranchName?: string;
  customerRefInput: string;
  customerId?: string;
  customerNameMasked?: string;
  maskedAccountNumber?: string;
  accountType?: string;
  accountStatus?: string;
  amount: number;
  status: PocWithdrawalStatus;
  // Stage 2: Combined Identity Verification (Face + Liveness + Mock Biometric)
  identityStatus: VerificationStepState;
  faceResult: 'PENDING' | 'PASS' | 'FAIL';
  livenessResult: 'PENDING' | 'PASS' | 'FAIL';
  biometricAdapterMode: 'SIMULATED_MOCK';
  biometricResult: 'PENDING' | 'PASS' | 'FAIL';
  verificationNotes?: string;
  verifiedAt?: string;
  // Stage 3: Home-Branch Validation (Simulated Adapter)
  homeBranchValidationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'UNAVAILABLE';
  homeBranchValidationMessage?: string;
  homeBranchValidatedAt?: string;
  // Stage 4: Transaction Risk Checks
  riskChecks: RiskCheckItem[];
  riskOverall: 'PENDING' | 'PASS' | 'REVIEW' | 'FAIL';
  appliedPolicySnapshot: {
    perTransactionLimit: number;
    dailyLimit: number;
    manualReviewThreshold: number;
    maxDailyCount: number;
    policyLabel: string;
  };
  // Stage 5: Home-Branch Approval Decision
  submittedToHomeBranch: boolean;
  submittedAt?: string;
  decisionByRef?: string;
  decisionReason?: string;
  decisionTimestamp?: string;
  // Stage 6: Simulated Completion
  completedAt?: string;
  completedByRef?: string;
  disbursementMode: 'SIMULATED_ONLY';
  disbursementNote?: string;
  failureReason?: string;
  timeline: PocTimelineEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface PocAuditEvent {
  eventId: string;
  eventType: string;
  actorRef: string;
  transactionRef?: string;
  bankId?: string;
  branchId?: string;
  outcome: 'SUCCESS' | 'REJECTED' | 'BLOCKED' | 'INFO';
  detail: string;
  createdAt: string;
}

export interface PocTestScenarioResult {
  testNumber: number;
  testId: string;
  title: string;
  expected: string;
  actual: string;
  passed: boolean;
  errorMessage: string | null;
  detail: string;
  executedAt: string;
}

export interface PocTestRunRecord {
  runId: string;
  executedAt: string;
  passedCount: number;
  totalCount: number;
  results: PocTestScenarioResult[];
}

interface PocPersistedState {
  banks: PocBank[];
  branches: PocBranch[];
  testCustomers: PocTestCustomer[];
  withdrawalRequests: PocWithdrawalRequest[];
  auditEvents: PocAuditEvent[];
  testRuns: PocTestRunRecord[];
}

export class PocError extends Error {
  statusCode: number;
  code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

const DEFAULT_DATA_FILE = path.resolve(process.cwd(), '.data', 'securecross-poc.json');

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
}

function emptyState(): PocPersistedState {
  return {
    banks: [],
    branches: [],
    testCustomers: [],
    withdrawalRequests: [],
    auditEvents: [],
    testRuns: [],
  };
}

function maskName(fullName: string): string {
  const clean = fullName.replace(/\s*\(Synthetic\)\s*/gi, '').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Verified Customer';
  return parts
    .map((p) => (p.length <= 2 ? `${p[0]}*` : `${p.slice(0, 2)}${'*'.repeat(Math.min(p.length - 2, 4))}`))
    .join(' ');
}

function isValidNumber(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}

export class PocStore {
  private readonly persist: boolean;
  private readonly filePath: string;
  private state: PocPersistedState;

  constructor(options?: { persist?: boolean; filePath?: string }) {
    this.persist = options?.persist ?? true;
    this.filePath = options?.filePath ?? DEFAULT_DATA_FILE;
    this.state = emptyState();
    if (this.persist) {
      this.loadFromDisk();
    }
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PocPersistedState>;
      this.state = {
        banks: Array.isArray(parsed.banks) ? parsed.banks : [],
        branches: Array.isArray(parsed.branches) ? parsed.branches : [],
        testCustomers: Array.isArray(parsed.testCustomers) ? parsed.testCustomers : [],
        withdrawalRequests: Array.isArray(parsed.withdrawalRequests) ? parsed.withdrawalRequests : [],
        auditEvents: Array.isArray(parsed.auditEvents) ? parsed.auditEvents : [],
        testRuns: Array.isArray(parsed.testRuns) ? parsed.testRuns : [],
      };
    } catch {
      this.state = emptyState();
    }
  }

  private saveToDisk(): void {
    if (!this.persist) return;
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  private logAudit(entry: Omit<PocAuditEvent, 'eventId' | 'createdAt'>): PocAuditEvent {
    const evt: PocAuditEvent = {
      eventId: makeId('aud'),
      createdAt: new Date().toISOString(),
      ...entry,
    };
    this.state.auditEvents.unshift(evt);
    if (this.state.auditEvents.length > 500) {
      this.state.auditEvents = this.state.auditEvents.slice(0, 500);
    }
    return evt;
  }

  // ─── Overview / Real Stats ──────────────────────────────────────────────────
  getOverview() {
    const reqs = this.state.withdrawalRequests;
    const total = reqs.length;
    const pending = reqs.filter(
      (r) =>
        r.status === 'Pending verification' ||
        r.status === 'Awaiting home-branch validation' ||
        r.status === 'Awaiting approval'
    ).length;
    const awaitingApproval = reqs.filter((r) => r.status === 'Awaiting approval').length;
    const approved = reqs.filter((r) => r.status === 'Approved').length;
    const completed = reqs.filter((r) => r.status === 'Completed').length;
    const rejected = reqs.filter((r) => r.status === 'Rejected').length;
    const cancelled = reqs.filter((r) => r.status === 'Cancelled').length;
    const verificationFailures = reqs.filter(
      (r) => r.status === 'Identity verification failed'
    ).length;

    return {
      stats: {
        totalRequests: total,
        pendingRequests: pending,
        awaitingApproval,
        approvedRequests: approved,
        completedRequests: completed,
        rejectedRequests: rejected,
        cancelledRequests: cancelled,
        verificationFailures,
        bankCount: this.state.banks.length,
        branchCount: this.state.branches.length,
        activeBranchCount: this.state.branches.filter((b) => b.status === 'Active').length,
        testCustomerCount: this.state.testCustomers.length,
      },
      banks: [...this.state.banks],
      branches: [...this.state.branches],
      recentActivity: this.state.auditEvents.slice(0, 12),
      recentRequests: reqs.slice(0, 8),
      latestTestRun: this.state.testRuns[0] || null,
      prototypeMode: true,
      disclaimer:
        'Simulated POC Prototype — Authentication, biometric SDKs, and live core-banking APIs are pending bank integration.',
    };
  }

  // ─── Banks & Configurable Withdrawal Policies ──────────────────────────────
  listBanks(): PocBank[] {
    return [...this.state.banks];
  }

  createBank(input: {
    legalName: string;
    tradeName: string;
    swiftBic: string;
    regulatoryRef?: string;
    country?: string;
    perTransactionLimit?: number;
    dailyLimit?: number;
    manualReviewThreshold?: number;
    maxDailyCount?: number;
    allowCrossBranch?: boolean;
    policyLabel?: string;
  }): PocBank {
    const legalName = String(input.legalName || '').trim();
    const tradeName = String(input.tradeName || '').trim() || legalName;
    const swiftBic = String(input.swiftBic || '').trim().toUpperCase();
    if (legalName.length < 2) {
      throw new PocError(422, 'INVALID_BANK_NAME', 'Legal bank name must be at least 2 characters.');
    }
    if (!/^[A-Z0-9]{8,11}$/.test(swiftBic)) {
      throw new PocError(422, 'INVALID_SWIFT', 'SWIFT/BIC must be 8 to 11 uppercase alphanumeric characters.');
    }
    if (this.state.banks.some((b) => b.swiftBic === swiftBic)) {
      throw new PocError(409, 'DUPLICATE_SWIFT', `A bank with SWIFT/BIC ${swiftBic} is already registered.`);
    }

    const perTxn = isValidNumber(input.perTransactionLimit) ? input.perTransactionLimit : 20000;
    const daily = isValidNumber(input.dailyLimit) ? input.dailyLimit : 40000;
    const reviewThreshold = isValidNumber(input.manualReviewThreshold)
      ? input.manualReviewThreshold
      : Math.min(perTxn, 15000);
    const maxCount = isValidNumber(input.maxDailyCount) ? Math.floor(input.maxDailyCount) : 3;

    if (perTxn <= 0 || daily <= 0 || perTxn > daily) {
      throw new PocError(
        422,
        'INVALID_POLICY_LIMITS',
        'Per-transaction limit must be greater than 0 and less than or equal to the daily limit.'
      );
    }
    if (maxCount < 1 || maxCount > 50) {
      throw new PocError(422, 'INVALID_DAILY_COUNT', 'Max daily transaction count must be between 1 and 50.');
    }

    const now = new Date().toISOString();
    const bank: PocBank = {
      bankId: makeId('bank'),
      legalName,
      tradeName,
      swiftBic,
      regulatoryRef: String(input.regulatoryRef || 'UNSPECIFIED-POC').trim(),
      country: String(input.country || 'India').trim(),
      status: 'Active',
      liveIntegrationStatus: 'DISABLED',
      withdrawalPolicy: {
        perTransactionLimit: perTxn,
        dailyLimit: daily,
        manualReviewThreshold: Math.max(0, Math.min(reviewThreshold, daily)),
        maxDailyCount: maxCount,
        allowCrossBranch: input.allowCrossBranch !== false,
        currency: 'INR',
        policyLabel: String(input.policyLabel || `${tradeName} Configured POC Policy`).trim(),
        updatedAt: now,
      },
      createdAt: now,
      updatedAt: now,
    };

    this.state.banks.push(bank);
    this.logAudit({
      eventType: 'BANK_REGISTERED',
      actorRef: 'POC Operator',
      bankId: bank.bankId,
      outcome: 'SUCCESS',
      detail: `Registered participating bank "${bank.tradeName}" (${bank.swiftBic}) with bank-configured limits: ₹${perTxn.toLocaleString('en-IN')}/txn, ₹${daily.toLocaleString('en-IN')}/day.`,
    });
    this.saveToDisk();
    return bank;
  }

  updateBankStatus(bankId: string, status: 'Active' | 'Suspended'): PocBank {
    const bank = this.state.banks.find((b) => b.bankId === bankId);
    if (!bank) throw new PocError(404, 'BANK_NOT_FOUND', 'Bank not found.');
    if (status !== 'Active' && status !== 'Suspended') {
      throw new PocError(422, 'INVALID_STATUS', 'Status must be Active or Suspended.');
    }
    bank.status = status;
    bank.updatedAt = new Date().toISOString();
    this.logAudit({
      eventType: 'BANK_STATUS_UPDATED',
      actorRef: 'POC Operator',
      bankId: bank.bankId,
      outcome: 'INFO',
      detail: `Updated bank "${bank.tradeName}" status to ${status}.`,
    });
    this.saveToDisk();
    return bank;
  }

  updateBankPolicy(
    bankId: string,
    input: {
      perTransactionLimit: number;
      dailyLimit: number;
      manualReviewThreshold: number;
      maxDailyCount: number;
      allowCrossBranch: boolean;
      policyLabel?: string;
    }
  ): PocBank {
    const bank = this.state.banks.find((b) => b.bankId === bankId);
    if (!bank) throw new PocError(404, 'BANK_NOT_FOUND', 'Bank not found.');
    const perTxn = Number(input.perTransactionLimit);
    const daily = Number(input.dailyLimit);
    const reviewThreshold = Number(input.manualReviewThreshold);
    const maxCount = Math.floor(Number(input.maxDailyCount));

    if (!Number.isFinite(perTxn) || !Number.isFinite(daily) || perTxn <= 0 || daily <= 0) {
      throw new PocError(422, 'INVALID_POLICY_LIMITS', 'Limits must be positive numbers.');
    }
    if (perTxn > daily) {
      throw new PocError(
        422,
        'INVALID_POLICY_LIMITS',
        'Per-transaction limit cannot exceed the bank daily limit.'
      );
    }
    if (!Number.isFinite(reviewThreshold) || reviewThreshold < 0) {
      throw new PocError(422, 'INVALID_REVIEW_THRESHOLD', 'Manual review threshold must be 0 or greater.');
    }
    if (!Number.isFinite(maxCount) || maxCount < 1 || maxCount > 50) {
      throw new PocError(422, 'INVALID_DAILY_COUNT', 'Max daily transaction count must be between 1 and 50.');
    }

    const now = new Date().toISOString();
    bank.withdrawalPolicy = {
      perTransactionLimit: perTxn,
      dailyLimit: daily,
      manualReviewThreshold: reviewThreshold,
      maxDailyCount: maxCount,
      allowCrossBranch: Boolean(input.allowCrossBranch),
      currency: 'INR',
      policyLabel: String(input.policyLabel || bank.withdrawalPolicy.policyLabel).trim(),
      updatedAt: now,
    };
    bank.updatedAt = now;

    this.logAudit({
      eventType: 'BANK_POLICY_UPDATED',
      actorRef: 'POC Operator',
      bankId: bank.bankId,
      outcome: 'SUCCESS',
      detail: `Updated withdrawal policy for "${bank.tradeName}": per-txn ₹${perTxn.toLocaleString('en-IN')}, daily ₹${daily.toLocaleString('en-IN')}, manual review above ₹${reviewThreshold.toLocaleString('en-IN')}, max ${maxCount}/day, cross-branch ${bank.withdrawalPolicy.allowCrossBranch ? 'enabled' : 'disabled'}.`,
    });
    this.saveToDisk();
    return bank;
  }

  // ─── Branches ───────────────────────────────────────────────────────────────
  listBranches(bankId?: string): PocBranch[] {
    if (!bankId) return [...this.state.branches];
    return this.state.branches.filter((b) => b.bankId === bankId);
  }

  createBranch(input: {
    bankId: string;
    branchCode: string;
    branchName: string;
    city: string;
    routingCode: string;
    branchType: PocBranchType;
  }): PocBranch {
    const bank = this.state.banks.find((b) => b.bankId === input.bankId);
    if (!bank) {
      throw new PocError(404, 'BANK_NOT_FOUND', 'Select a registered bank before adding a branch.');
    }
    const branchCode = String(input.branchCode || '').trim().toUpperCase();
    const branchName = String(input.branchName || '').trim();
    const city = String(input.city || '').trim();
    const routingCode = String(input.routingCode || '').trim().toUpperCase();
    const branchType = input.branchType;

    if (!/^[A-Z0-9_-]{2,24}$/.test(branchCode)) {
      throw new PocError(422, 'INVALID_BRANCH_CODE', 'Branch code must be 2–24 uppercase letters, digits, _ or -.');
    }
    if (branchName.length < 2 || city.length < 2 || routingCode.length < 4) {
      throw new PocError(422, 'INVALID_BRANCH_FIELDS', 'Branch name, city, and routing code are required.');
    }
    if (!['Home', 'Visiting', 'Both'].includes(branchType)) {
      throw new PocError(422, 'INVALID_BRANCH_TYPE', 'Branch type must be Home, Visiting, or Both.');
    }
    if (this.state.branches.some((b) => b.bankId === bank.bankId && b.branchCode === branchCode)) {
      throw new PocError(409, 'DUPLICATE_BRANCH_CODE', `Branch code ${branchCode} already exists for ${bank.tradeName}.`);
    }

    const now = new Date().toISOString();
    const branch: PocBranch = {
      branchId: makeId('br'),
      bankId: bank.bankId,
      branchCode,
      branchName,
      city,
      routingCode,
      branchType,
      status: 'Active',
      createdAt: now,
      updatedAt: now,
    };
    this.state.branches.push(branch);
    this.logAudit({
      eventType: 'BRANCH_REGISTERED',
      actorRef: 'POC Operator',
      bankId: bank.bankId,
      branchId: branch.branchId,
      outcome: 'SUCCESS',
      detail: `Added ${branchType} branch "${branchName}" (${branchCode}) in ${city} under ${bank.tradeName}.`,
    });
    this.saveToDisk();
    return branch;
  }

  updateBranch(
    branchId: string,
    updates: { branchType?: PocBranchType; status?: 'Active' | 'Suspended' }
  ): PocBranch {
    const branch = this.state.branches.find((b) => b.branchId === branchId);
    if (!branch) throw new PocError(404, 'BRANCH_NOT_FOUND', 'Branch not found.');
    if (updates.branchType) {
      if (!['Home', 'Visiting', 'Both'].includes(updates.branchType)) {
        throw new PocError(422, 'INVALID_BRANCH_TYPE', 'Invalid branch type.');
      }
      branch.branchType = updates.branchType;
    }
    if (updates.status) {
      if (updates.status !== 'Active' && updates.status !== 'Suspended') {
        throw new PocError(422, 'INVALID_STATUS', 'Invalid branch status.');
      }
      branch.status = updates.status;
    }
    branch.updatedAt = new Date().toISOString();
    this.logAudit({
      eventType: 'BRANCH_UPDATED',
      actorRef: 'POC Operator',
      bankId: branch.bankId,
      branchId: branch.branchId,
      outcome: 'INFO',
      detail: `Updated branch ${branch.branchCode}: type=${branch.branchType}, status=${branch.status}.`,
    });
    this.saveToDisk();
    return branch;
  }

  // ─── Opt-In Synthetic Test Customers (Empty by default!) ───────────────────
  listTestCustomers(): PocTestCustomer[] {
    return [...this.state.testCustomers];
  }

  createTestCustomer(input: {
    customerRef: string;
    fullName: string;
    bankId: string;
    homeBranchId: string;
    accountLast4?: string;
    accountType?: 'Savings' | 'Current';
    accountStatus?: 'ACTIVE' | 'FROZEN' | 'DORMANT';
    availableBalance?: number;
    priorDailyUsage?: number;
    riskFlag?: 'LOW' | 'ELEVATED';
  }): PocTestCustomer {
    const bank = this.state.banks.find((b) => b.bankId === input.bankId);
    if (!bank) throw new PocError(404, 'BANK_NOT_FOUND', 'Select a registered bank.');
    const branch = this.state.branches.find(
      (b) => b.branchId === input.homeBranchId && b.bankId === bank.bankId
    );
    if (!branch) throw new PocError(404, 'BRANCH_NOT_FOUND', 'Select a valid home branch for this bank.');
    if (branch.branchType === 'Visiting') {
      throw new PocError(
        422,
        'BRANCH_NOT_HOME_ELIGIBLE',
        'A Visiting-only branch cannot be assigned as a customer home branch.'
      );
    }

    const customerRef = String(input.customerRef || '').trim().toUpperCase();
    const fullName = String(input.fullName || '').trim();
    if (!/^[A-Z0-9_-]{4,32}$/.test(customerRef)) {
      throw new PocError(422, 'INVALID_CUSTOMER_REF', 'Customer reference must be 4–32 uppercase alphanumeric chars, _ or -.');
    }
    if (fullName.length < 2) {
      throw new PocError(422, 'INVALID_CUSTOMER_NAME', 'Customer label/name is required.');
    }
    if (this.state.testCustomers.some((c) => c.customerRef === customerRef)) {
      throw new PocError(409, 'DUPLICATE_CUSTOMER_REF', `Test customer reference ${customerRef} already exists.`);
    }

    const last4 = String(input.accountLast4 || '0001').replace(/\D/g, '').slice(-4).padStart(4, '0');
    const customer: PocTestCustomer = {
      customerId: makeId('tcust'),
      customerRef,
      fullName: fullName.includes('(Synthetic)') ? fullName : `${fullName} (Synthetic)`,
      bankId: bank.bankId,
      homeBranchId: branch.branchId,
      maskedAccountNumber: `XXXX-XXXX-${last4}`,
      accountType: input.accountType === 'Current' ? 'Current' : 'Savings',
      accountStatus:
        input.accountStatus === 'FROZEN' || input.accountStatus === 'DORMANT'
          ? input.accountStatus
          : 'ACTIVE',
      availableBalance: Math.max(0, Number(input.availableBalance ?? 100000)),
      priorDailyUsage: Math.max(0, Number(input.priorDailyUsage ?? 0)),
      priorDailyCount: 0,
      riskFlag: input.riskFlag === 'ELEVATED' ? 'ELEVATED' : 'LOW',
      isSynthetic: true,
      createdAt: new Date().toISOString(),
    };
    this.state.testCustomers.push(customer);
    this.logAudit({
      eventType: 'SYNTHETIC_CUSTOMER_ADDED',
      actorRef: 'POC Operator',
      bankId: bank.bankId,
      branchId: branch.branchId,
      outcome: 'INFO',
      detail: `Added synthetic test customer record ${customer.customerRef} (${customer.maskedAccountNumber}) at ${branch.branchCode}.`,
    });
    this.saveToDisk();
    return customer;
  }

  /**
   * Explicitly loads clearly-labelled synthetic test customers for an existing bank
   * that has at least one Home-eligible branch. NEVER runs automatically.
   */
  loadSyntheticFixtures(bankId: string): { created: PocTestCustomer[]; skipped: number } {
    const bank = this.state.banks.find((b) => b.bankId === bankId);
    if (!bank) throw new PocError(404, 'BANK_NOT_FOUND', 'Register a bank first before loading test records.');
    const homeEligible = this.state.branches.filter(
      (b) => b.bankId === bank.bankId && b.branchType !== 'Visiting' && b.status === 'Active'
    );
    if (homeEligible.length === 0) {
      throw new PocError(
        422,
        'HOME_BRANCH_REQUIRED',
        'Add at least one active Home or Both-type branch before loading synthetic test customers.'
      );
    }

    const prefix = bank.swiftBic.slice(0, 4);
    const primary = homeEligible[0];
    const secondary = homeEligible[1] || homeEligible[0];
    const templates = [
      {
        customerRef: `SYN-${prefix}-1001`,
        fullName: 'Synthetic Customer A',
        homeBranchId: primary.branchId,
        accountLast4: '1042',
        accountStatus: 'ACTIVE' as const,
        availableBalance: 120000,
        priorDailyUsage: 0,
        riskFlag: 'LOW' as const,
      },
      {
        customerRef: `SYN-${prefix}-1002`,
        fullName: 'Synthetic Customer B (High Prior Usage)',
        homeBranchId: secondary.branchId,
        accountLast4: '2089',
        accountStatus: 'ACTIVE' as const,
        availableBalance: 90000,
        priorDailyUsage: Math.max(0, bank.withdrawalPolicy.dailyLimit - 5000),
        riskFlag: 'LOW' as const,
      },
      {
        customerRef: `SYN-${prefix}-1003`,
        fullName: 'Synthetic Customer C (Frozen Account)',
        homeBranchId: primary.branchId,
        accountLast4: '3391',
        accountStatus: 'FROZEN' as const,
        availableBalance: 150000,
        priorDailyUsage: 0,
        riskFlag: 'ELEVATED' as const,
      },
    ];

    const created: PocTestCustomer[] = [];
    let skipped = 0;
    for (const tpl of templates) {
      if (this.state.testCustomers.some((c) => c.customerRef === tpl.customerRef)) {
        skipped += 1;
        continue;
      }
      created.push(
        this.createTestCustomer({
          ...tpl,
          bankId: bank.bankId,
        })
      );
    }
    return { created, skipped };
  }

  deleteTestCustomer(customerId: string): void {
    const idx = this.state.testCustomers.findIndex((c) => c.customerId === customerId);
    if (idx === -1) throw new PocError(404, 'CUSTOMER_NOT_FOUND', 'Test customer record not found.');
    const [removed] = this.state.testCustomers.splice(idx, 1);
    this.logAudit({
      eventType: 'SYNTHETIC_CUSTOMER_REMOVED',
      actorRef: 'POC Operator',
      bankId: removed.bankId,
      branchId: removed.homeBranchId,
      outcome: 'INFO',
      detail: `Removed synthetic test customer ${removed.customerRef}.`,
    });
    this.saveToDisk();
  }

  // ─── 6-Stage Cross-Branch Withdrawal Workflow ──────────────────────────────
  listWithdrawalRequests(): PocWithdrawalRequest[] {
    return [...this.state.withdrawalRequests];
  }

  getWithdrawalRequest(requestId: string): PocWithdrawalRequest | null {
    return this.state.withdrawalRequests.find((r) => r.requestId === requestId) || null;
  }

  /**
   * Stage 1: Visiting branch initiation
   */
  initiateWithdrawal(input: {
    bankId: string;
    visitingBranchId: string;
    customerRef: string;
    amount: number;
    transactionRef?: string;
    actorRef?: string;
  }): PocWithdrawalRequest {
    const bank = this.state.banks.find((b) => b.bankId === input.bankId);
    if (!bank) {
      throw new PocError(404, 'BANK_NOT_FOUND', 'Select a registered participating bank.');
    }
    if (bank.status !== 'Active') {
      throw new PocError(403, 'BANK_SUSPENDED', `Bank "${bank.tradeName}" is currently suspended.`);
    }

    const visitingBranch = this.state.branches.find(
      (b) => b.branchId === input.visitingBranchId && b.bankId === bank.bankId
    );
    if (!visitingBranch) {
      throw new PocError(404, 'BRANCH_NOT_FOUND', 'Select an active visiting branch belonging to this bank.');
    }
    if (visitingBranch.status !== 'Active') {
      throw new PocError(403, 'BRANCH_SUSPENDED', `Visiting branch "${visitingBranch.branchName}" is suspended.`);
    }
    if (visitingBranch.branchType === 'Home') {
      throw new PocError(
        422,
        'BRANCH_NOT_VISITING_ELIGIBLE',
        'This branch is configured as Home-only and cannot initiate cross-branch visiting requests.'
      );
    }

    const customerRefInput = String(input.customerRef || '').trim().toUpperCase();
    if (customerRefInput.length < 3 || customerRefInput.length > 48) {
      throw new PocError(422, 'INVALID_CUSTOMER_REF', 'Enter a valid customer reference ID (3–48 characters).');
    }

    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new PocError(422, 'INVALID_AMOUNT', 'Withdrawal amount must be greater than ₹0.');
    }

    const txRef = String(input.transactionRef || `SCX-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`)
      .trim()
      .toUpperCase();

    // Duplicate transaction reference / replay protection
    const duplicate = this.state.withdrawalRequests.find((r) => r.transactionRef === txRef);
    if (duplicate) {
      this.logAudit({
        eventType: 'DUPLICATE_REQUEST_BLOCKED',
        actorRef: input.actorRef || 'Visiting Branch Operator',
        transactionRef: txRef,
        bankId: bank.bankId,
        branchId: visitingBranch.branchId,
        outcome: 'BLOCKED',
        detail: `Duplicate withdrawal request blocked for transaction reference ${txRef} (existing request ${duplicate.requestId}, status "${duplicate.status}").`,
      });
      this.saveToDisk();
      throw new PocError(
        409,
        'DUPLICATE_TRANSACTION_REF',
        `Duplicate request detected: transaction reference ${txRef} has already been submitted.`
      );
    }

    const now = new Date().toISOString();
    const record: PocWithdrawalRequest = {
      requestId: makeId('wreq'),
      transactionRef: txRef,
      bankId: bank.bankId,
      bankName: bank.tradeName,
      visitingBranchId: visitingBranch.branchId,
      visitingBranchCode: visitingBranch.branchCode,
      visitingBranchName: visitingBranch.branchName,
      customerRefInput,
      amount,
      status: 'Pending verification',
      identityStatus: 'Not started',
      faceResult: 'PENDING',
      livenessResult: 'PENDING',
      biometricAdapterMode: 'SIMULATED_MOCK',
      biometricResult: 'PENDING',
      homeBranchValidationStatus: 'PENDING',
      riskChecks: [],
      riskOverall: 'PENDING',
      appliedPolicySnapshot: {
        perTransactionLimit: bank.withdrawalPolicy.perTransactionLimit,
        dailyLimit: bank.withdrawalPolicy.dailyLimit,
        manualReviewThreshold: bank.withdrawalPolicy.manualReviewThreshold,
        maxDailyCount: bank.withdrawalPolicy.maxDailyCount,
        policyLabel: bank.withdrawalPolicy.policyLabel,
      },
      submittedToHomeBranch: false,
      disbursementMode: 'SIMULATED_ONLY',
      timeline: [
        {
          eventId: makeId('tl'),
          stage: 'Stage 1 · Initiation',
          status: 'Pending verification',
          actor: input.actorRef || 'Visiting Branch Operator',
          summary: `Initiated withdrawal request ${txRef} for ₹${amount.toLocaleString('en-IN')} at ${visitingBranch.branchName} (${visitingBranch.branchCode}). Customer reference: ${customerRefInput}.`,
          timestamp: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    this.state.withdrawalRequests.unshift(record);
    this.logAudit({
      eventType: 'WITHDRAWAL_INITIATED',
      actorRef: input.actorRef || 'Visiting Branch Operator',
      transactionRef: record.transactionRef,
      bankId: bank.bankId,
      branchId: visitingBranch.branchId,
      outcome: 'INFO',
      detail: `Initiated request ${record.transactionRef} for ₹${amount.toLocaleString('en-IN')} at visiting branch ${visitingBranch.branchCode}.`,
    });
    this.saveToDisk();
    return record;
  }

  /**
   * Stage 2: Combined Identity Verification (Face + Liveness + Mock Biometric Adapter)
   */
  verifyIdentity(
    requestId: string,
    input: {
      scenario?: 'PASS' | 'FACE_FAIL' | 'LIVENESS_FAIL' | 'BIOMETRIC_FAIL' | 'MANUAL_REVIEW';
      frameCaptured?: boolean;
      actorRef?: string;
    }
  ): PocWithdrawalRequest {
    const req = this.state.withdrawalRequests.find((r) => r.requestId === requestId);
    if (!req) throw new PocError(404, 'REQUEST_NOT_FOUND', 'Withdrawal request not found.');
    if (req.status !== 'Pending verification') {
      throw new PocError(
        409,
        'INVALID_STAGE',
        `Identity verification can only run while status is "Pending verification" (current: "${req.status}").`
      );
    }

    const scenario = input.scenario || 'PASS';
    const now = new Date().toISOString();
    req.biometricAdapterMode = 'SIMULATED_MOCK';
    req.verifiedAt = now;

    if (scenario === 'PASS') {
      req.faceResult = 'PASS';
      req.livenessResult = 'PASS';
      req.biometricResult = 'PASS';
      req.identityStatus = 'Verified';
      req.status = 'Awaiting home-branch validation';
      req.verificationNotes = input.frameCaptured
        ? 'Camera frame captured locally. Face, liveness, and biometric adapter returned simulated PASS (not real biometric matching).'
        : 'Simulated mock verification returned PASS (no real biometric inference performed).';
      req.timeline.push({
        eventId: makeId('tl'),
        stage: 'Stage 2 · Identity Verification',
        status: req.status,
        actor: input.actorRef || 'SIMULATED_MOCK Adapter',
        summary: 'Combined Face + Liveness + Mock Biometric verification marked Verified (SIMULATED_MOCK). Ready for home-branch validation.',
        timestamp: now,
      });
      this.logAudit({
        eventType: 'IDENTITY_VERIFICATION_PASSED',
        actorRef: 'SIMULATED_MOCK Adapter',
        transactionRef: req.transactionRef,
        bankId: req.bankId,
        branchId: req.visitingBranchId,
        outcome: 'SUCCESS',
        detail: `Simulated combined identity verification passed for ${req.transactionRef}.`,
      });
    } else if (scenario === 'MANUAL_REVIEW') {
      req.faceResult = 'PASS';
      req.livenessResult = 'PASS';
      req.biometricResult = 'PENDING';
      req.identityStatus = 'Requires manual review';
      req.status = 'Identity verification failed';
      req.failureReason = 'Identity verification flagged for manual officer review (SIMULATED_MOCK). Progression blocked.';
      req.verificationNotes = req.failureReason;
      req.timeline.push({
        eventId: makeId('tl'),
        stage: 'Stage 2 · Identity Verification',
        status: req.status,
        actor: input.actorRef || 'SIMULATED_MOCK Adapter',
        summary: req.failureReason,
        timestamp: now,
      });
      this.logAudit({
        eventType: 'IDENTITY_VERIFICATION_REVIEW_REQUIRED',
        actorRef: 'SIMULATED_MOCK Adapter',
        transactionRef: req.transactionRef,
        bankId: req.bankId,
        branchId: req.visitingBranchId,
        outcome: 'BLOCKED',
        detail: `Identity verification requires manual review for ${req.transactionRef}. Automatic progression blocked.`,
      });
    } else {
      req.faceResult = scenario === 'FACE_FAIL' ? 'FAIL' : 'PASS';
      req.livenessResult = scenario === 'LIVENESS_FAIL' ? 'FAIL' : 'PASS';
      req.biometricResult = scenario === 'BIOMETRIC_FAIL' ? 'FAIL' : 'PASS';
      req.identityStatus = 'Failed';
      req.status = 'Identity verification failed';
      const label =
        scenario === 'FACE_FAIL'
          ? 'Face verification failed'
          : scenario === 'LIVENESS_FAIL'
          ? 'Liveness detection failed'
          : 'Simulated biometric adapter check failed';
      req.failureReason = `${label}. Withdrawal workflow blocked at Stage 2.`;
      req.verificationNotes = `${req.failureReason} (SIMULATED_MOCK)`;
      req.timeline.push({
        eventId: makeId('tl'),
        stage: 'Stage 2 · Identity Verification',
        status: req.status,
        actor: input.actorRef || 'SIMULATED_MOCK Adapter',
        summary: req.failureReason,
        timestamp: now,
      });
      this.logAudit({
        eventType: 'IDENTITY_VERIFICATION_FAILED',
        actorRef: 'SIMULATED_MOCK Adapter',
        transactionRef: req.transactionRef,
        bankId: req.bankId,
        branchId: req.visitingBranchId,
        outcome: 'REJECTED',
        detail: `${label} for ${req.transactionRef}. Progression blocked.`,
      });
    }

    req.updatedAt = now;
    this.saveToDisk();
    return req;
  }

  /**
   * Stage 3: Home-Branch Validation (Simulated Adapter — fail closed on outage or unknown customer)
   */
  validateHomeBranch(
    requestId: string,
    input?: { simulateOutage?: boolean; actorRef?: string }
  ): PocWithdrawalRequest {
    const req = this.state.withdrawalRequests.find((r) => r.requestId === requestId);
    if (!req) throw new PocError(404, 'REQUEST_NOT_FOUND', 'Withdrawal request not found.');
    if (req.status !== 'Awaiting home-branch validation') {
      throw new PocError(
        409,
        'INVALID_STAGE',
        `Home-branch validation requires Stage 2 to pass first (current status: "${req.status}").`
      );
    }

    const now = new Date().toISOString();
    req.homeBranchValidatedAt = now;

    if (input?.simulateOutage) {
      req.homeBranchValidationStatus = 'UNAVAILABLE';
      req.homeBranchValidationMessage =
        'Home-branch validation service unavailable (simulated outage). Failing closed — request is NOT auto-approved.';
      req.status = 'Rejected';
      req.failureReason = req.homeBranchValidationMessage;
      req.timeline.push({
        eventId: makeId('tl'),
        stage: 'Stage 3 · Home-Branch Validation',
        status: req.status,
        actor: 'Simulated Core Banking Adapter',
        summary: req.homeBranchValidationMessage,
        timestamp: now,
      });
      this.logAudit({
        eventType: 'HOME_BRANCH_OUTAGE_FAIL_CLOSED',
        actorRef: 'Simulated Core Banking Adapter',
        transactionRef: req.transactionRef,
        bankId: req.bankId,
        branchId: req.visitingBranchId,
        outcome: 'BLOCKED',
        detail: `Home-branch adapter unavailable for ${req.transactionRef}. Failed closed without approval.`,
      });
      req.updatedAt = now;
      this.saveToDisk();
      return req;
    }

    const customer = this.state.testCustomers.find(
      (c) => c.bankId === req.bankId && c.customerRef === req.customerRefInput
    );

    if (!customer) {
      req.homeBranchValidationStatus = 'REJECTED';
      req.homeBranchValidationMessage = `Unknown customer reference "${req.customerRefInput}". No matching customer record exists at this bank's home branch.`;
      req.status = 'Rejected';
      req.failureReason = req.homeBranchValidationMessage;
      req.timeline.push({
        eventId: makeId('tl'),
        stage: 'Stage 3 · Home-Branch Validation',
        status: req.status,
        actor: 'Simulated Core Banking Adapter',
        summary: req.homeBranchValidationMessage,
        timestamp: now,
      });
      this.logAudit({
        eventType: 'UNKNOWN_CUSTOMER_REJECTED',
        actorRef: 'Simulated Core Banking Adapter',
        transactionRef: req.transactionRef,
        bankId: req.bankId,
        branchId: req.visitingBranchId,
        outcome: 'REJECTED',
        detail: `Unknown customer "${req.customerRefInput}" rejected during Stage 3 home-branch validation.`,
      });
      req.updatedAt = now;
      this.saveToDisk();
      return req;
    }

    const homeBranch = this.state.branches.find((b) => b.branchId === customer.homeBranchId);
    req.customerId = customer.customerId;
    req.customerNameMasked = maskName(customer.fullName);
    req.maskedAccountNumber = customer.maskedAccountNumber;
    req.accountType = customer.accountType;
    req.accountStatus = customer.accountStatus;
    req.homeBranchId = customer.homeBranchId;
    req.homeBranchCode = homeBranch?.branchCode || 'HOME';
    req.homeBranchName = homeBranch?.branchName || 'Registered Home Branch';

    if (customer.homeBranchId === req.visitingBranchId) {
      req.homeBranchValidationStatus = 'REJECTED';
      req.homeBranchValidationMessage =
        'Visiting branch is the customer’s registered home branch. Use standard branch withdrawal instead of SecureCross.';
      req.status = 'Rejected';
      req.failureReason = req.homeBranchValidationMessage;
      req.timeline.push({
        eventId: makeId('tl'),
        stage: 'Stage 3 · Home-Branch Validation',
        status: req.status,
        actor: 'Simulated Core Banking Adapter',
        summary: req.homeBranchValidationMessage,
        timestamp: now,
      });
      this.logAudit({
        eventType: 'SAME_BRANCH_REJECTED',
        actorRef: 'Simulated Core Banking Adapter',
        transactionRef: req.transactionRef,
        bankId: req.bankId,
        branchId: req.visitingBranchId,
        outcome: 'REJECTED',
        detail: `Rejected ${req.transactionRef}: visiting branch matches home branch (${req.homeBranchCode}).`,
      });
      req.updatedAt = now;
      this.saveToDisk();
      return req;
    }

    if (customer.accountStatus !== 'ACTIVE') {
      req.homeBranchValidationStatus = 'REJECTED';
      req.homeBranchValidationMessage = `Home-branch account status is ${customer.accountStatus}. Account is ineligible for cross-branch withdrawal.`;
      req.status = 'Rejected';
      req.failureReason = req.homeBranchValidationMessage;
      req.timeline.push({
        eventId: makeId('tl'),
        stage: 'Stage 3 · Home-Branch Validation',
        status: req.status,
        actor: 'Simulated Core Banking Adapter',
        summary: req.homeBranchValidationMessage,
        timestamp: now,
      });
      this.logAudit({
        eventType: 'INELIGIBLE_ACCOUNT_REJECTED',
        actorRef: 'Simulated Core Banking Adapter',
        transactionRef: req.transactionRef,
        bankId: req.bankId,
        branchId: customer.homeBranchId,
        outcome: 'REJECTED',
        detail: `Account ${customer.maskedAccountNumber} is ${customer.accountStatus}. Request ${req.transactionRef} rejected.`,
      });
      req.updatedAt = now;
      this.saveToDisk();
      return req;
    }

    req.homeBranchValidationStatus = 'VERIFIED';
    req.homeBranchValidationMessage = `Simulated home-branch validation succeeded for ${customer.maskedAccountNumber} at ${req.homeBranchName} (${req.homeBranchCode}). Proceed to Stage 4 risk checks.`;
    req.timeline.push({
      eventId: makeId('tl'),
      stage: 'Stage 3 · Home-Branch Validation',
      status: req.status,
      actor: 'Simulated Core Banking Adapter',
      summary: req.homeBranchValidationMessage,
      timestamp: now,
    });
    this.logAudit({
      eventType: 'HOME_BRANCH_VALIDATED',
      actorRef: 'Simulated Core Banking Adapter',
      transactionRef: req.transactionRef,
      bankId: req.bankId,
      branchId: customer.homeBranchId,
      outcome: 'SUCCESS',
      detail: `Simulated home-branch validation passed for ${customer.maskedAccountNumber} (${req.homeBranchCode}).`,
    });
    req.updatedAt = now;
    this.saveToDisk();
    return req;
  }

  /**
   * Stage 4: Transaction Risk Checks & Submit to Home Branch Approval Queue (Stage 5)
   */
  runRiskChecksAndSubmit(requestId: string): PocWithdrawalRequest {
    const req = this.state.withdrawalRequests.find((r) => r.requestId === requestId);
    if (!req) throw new PocError(404, 'REQUEST_NOT_FOUND', 'Withdrawal request not found.');
    if (req.homeBranchValidationStatus !== 'VERIFIED' || !req.customerId) {
      throw new PocError(
        409,
        'HOME_BRANCH_VALIDATION_REQUIRED',
        'Complete Stage 3 home-branch validation successfully before running risk checks.'
      );
    }
    if (req.status !== 'Awaiting home-branch validation') {
      throw new PocError(409, 'INVALID_STAGE', `Risk checks cannot run in status "${req.status}".`);
    }

    const bank = this.state.banks.find((b) => b.bankId === req.bankId);
    const customer = this.state.testCustomers.find((c) => c.customerId === req.customerId);
    const visitingBranch = this.state.branches.find((b) => b.branchId === req.visitingBranchId);
    const homeBranch = this.state.branches.find((b) => b.branchId === req.homeBranchId);

    if (!bank || !customer || !visitingBranch || !homeBranch) {
      throw new PocError(409, 'REFERENCE_MISSING', 'Associated bank, branch, or customer record is no longer available.');
    }

    const policy = bank.withdrawalPolicy;
    req.appliedPolicySnapshot = {
      perTransactionLimit: policy.perTransactionLimit,
      dailyLimit: policy.dailyLimit,
      manualReviewThreshold: policy.manualReviewThreshold,
      maxDailyCount: policy.maxDailyCount,
      policyLabel: policy.policyLabel,
    };

    // Real cumulative usage from approved/completed requests today for this customer
    const priorApprovedTotal = this.state.withdrawalRequests
      .filter(
        (other) =>
          other.requestId !== req.requestId &&
          other.customerId === customer.customerId &&
          (other.status === 'Approved' || other.status === 'Completed' || other.status === 'Awaiting approval')
      )
      .reduce((sum, other) => sum + other.amount, 0);
    const priorApprovedCount = this.state.withdrawalRequests.filter(
      (other) =>
        other.requestId !== req.requestId &&
        other.customerId === customer.customerId &&
        (other.status === 'Approved' || other.status === 'Completed' || other.status === 'Awaiting approval')
    ).length;

    const totalDailyUsage = customer.priorDailyUsage + priorApprovedTotal + req.amount;
    const totalDailyCount = customer.priorDailyCount + priorApprovedCount + 1;
    const duplicateRefCount = this.state.withdrawalRequests.filter(
      (r) => r.transactionRef === req.transactionRef
    ).length;

    const checks: RiskCheckItem[] = [
      {
        checkKey: 'cross_branch_policy',
        label: 'Cross-Branch Channel Policy',
        status: policy.allowCrossBranch ? 'PASS' : 'FAIL',
        detail: policy.allowCrossBranch
          ? `${bank.tradeName} permits cross-branch withdrawals.`
          : `${bank.tradeName} has disabled cross-branch withdrawals in bank policy.`,
      },
      {
        checkKey: 'branch_status',
        label: 'Branch Operational Status',
        status: visitingBranch.status === 'Active' && homeBranch.status === 'Active' ? 'PASS' : 'FAIL',
        detail: `Visiting: ${visitingBranch.status} · Home: ${homeBranch.status}`,
      },
      {
        checkKey: 'account_status',
        label: 'Account Eligibility',
        status: customer.accountStatus === 'ACTIVE' ? 'PASS' : 'FAIL',
        detail: `Account status is ${customer.accountStatus}.`,
      },
      {
        checkKey: 'available_balance',
        label: 'Available Balance Check',
        status: req.amount <= customer.availableBalance ? 'PASS' : 'FAIL',
        detail: `Requested ₹${req.amount.toLocaleString('en-IN')} vs available ₹${customer.availableBalance.toLocaleString('en-IN')} (simulated).`,
      },
      {
        checkKey: 'per_txn_limit',
        label: 'Bank Per-Transaction Limit',
        status: req.amount <= policy.perTransactionLimit ? 'PASS' : 'FAIL',
        detail: `Requested ₹${req.amount.toLocaleString('en-IN')} vs configured bank cap ₹${policy.perTransactionLimit.toLocaleString('en-IN')}.`,
        configuredLimit: policy.perTransactionLimit,
      },
      {
        checkKey: 'daily_limit',
        label: 'Bank Daily Withdrawal Limit',
        status: totalDailyUsage <= policy.dailyLimit ? 'PASS' : 'FAIL',
        detail: `Projected daily total ₹${totalDailyUsage.toLocaleString('en-IN')} vs configured daily cap ₹${policy.dailyLimit.toLocaleString('en-IN')}.`,
        configuredLimit: policy.dailyLimit,
      },
      {
        checkKey: 'daily_count',
        label: 'Daily Transaction Count Limit',
        status: totalDailyCount <= policy.maxDailyCount ? 'PASS' : 'FAIL',
        detail: `Projected count ${totalDailyCount} vs max ${policy.maxDailyCount} per day.`,
        configuredLimit: policy.maxDailyCount,
      },
      {
        checkKey: 'duplicate_check',
        label: 'Duplicate Request / Replay Check',
        status: duplicateRefCount === 1 ? 'PASS' : 'FAIL',
        detail:
          duplicateRefCount === 1
            ? `Unique transaction reference ${req.transactionRef}.`
            : `Duplicate transaction reference detected (${duplicateRefCount} occurrences).`,
      },
      {
        checkKey: 'risk_indicator',
        label: 'Customer Risk & Review Threshold',
        status:
          customer.riskFlag === 'ELEVATED' || req.amount > policy.manualReviewThreshold
            ? 'REVIEW'
            : 'PASS',
        detail:
          customer.riskFlag === 'ELEVATED'
            ? 'Elevated customer risk indicator — requires careful home-branch officer review.'
            : req.amount > policy.manualReviewThreshold
            ? `Amount exceeds review threshold of ₹${policy.manualReviewThreshold.toLocaleString('en-IN')}.`
            : 'No elevated risk flags triggered.',
        configuredLimit: policy.manualReviewThreshold,
      },
    ];

    req.riskChecks = checks;
    const anyFail = checks.some((c) => c.status === 'FAIL');
    const anyReview = checks.some((c) => c.status === 'REVIEW');
    const now = new Date().toISOString();

    if (anyFail) {
      const reasons = checks.filter((c) => c.status === 'FAIL').map((c) => c.label).join('; ');
      req.riskOverall = 'FAIL';
      req.status = 'Rejected';
      req.failureReason = `Blocked by transaction risk checks: ${reasons}.`;
      req.timeline.push({
        eventId: makeId('tl'),
        stage: 'Stage 4 · Risk Checks',
        status: req.status,
        actor: 'Transaction Risk Engine',
        summary: req.failureReason,
        timestamp: now,
      });
      this.logAudit({
        eventType: 'RISK_CHECK_FAILED',
        actorRef: 'Transaction Risk Engine',
        transactionRef: req.transactionRef,
        bankId: req.bankId,
        branchId: req.visitingBranchId,
        outcome: 'REJECTED',
        detail: `${req.transactionRef} rejected: ${reasons}.`,
      });
    } else {
      req.riskOverall = anyReview ? 'REVIEW' : 'PASS';
      req.status = 'Awaiting approval';
      req.submittedToHomeBranch = true;
      req.submittedAt = now;
      req.timeline.push({
        eventId: makeId('tl'),
        stage: 'Stage 4 · Risk Checks & Submission',
        status: req.status,
        actor: 'Transaction Risk Engine',
        summary: `Risk checks completed (${req.riskOverall}). Request submitted to Home Branch (${req.homeBranchCode}) approval queue.`,
        timestamp: now,
      });
      this.logAudit({
        eventType: 'SUBMITTED_TO_HOME_BRANCH',
        actorRef: 'Visiting Branch Operator',
        transactionRef: req.transactionRef,
        bankId: req.bankId,
        branchId: req.homeBranchId,
        outcome: 'SUCCESS',
        detail: `${req.transactionRef} passed risk checks (${req.riskOverall}) and was routed to Home Branch ${req.homeBranchCode} for approval.`,
      });
    }

    req.updatedAt = now;
    this.saveToDisk();
    return req;
  }

  /**
   * Stage 5: Home-Branch Approval or Rejection (appears ONLY after submission)
   */
  decideRequest(
    requestId: string,
    input: {
      decision: 'APPROVE' | 'REJECT';
      reviewerRef: string;
      reason?: string;
    }
  ): PocWithdrawalRequest {
    const req = this.state.withdrawalRequests.find((r) => r.requestId === requestId);
    if (!req) throw new PocError(404, 'REQUEST_NOT_FOUND', 'Withdrawal request not found.');
    if (!req.submittedToHomeBranch || req.status !== 'Awaiting approval') {
      throw new PocError(
        409,
        'INVALID_DECISION_STATE',
        `Only submitted requests in "Awaiting approval" status can be decided (current: "${req.status}").`
      );
    }

    const reviewerRef = String(input.reviewerRef || '').trim() || 'Home Branch Officer (POC)';
    const reason = String(input.reason || '').trim();
    if (input.decision === 'REJECT' && reason.length < 5) {
      throw new PocError(
        422,
        'REJECTION_REASON_REQUIRED',
        'A rejection reason (minimum 5 characters) is mandatory when rejecting a withdrawal request.'
      );
    }

    const now = new Date().toISOString();
    req.decisionByRef = reviewerRef;
    req.decisionTimestamp = now;
    req.decisionReason =
      reason || (input.decision === 'APPROVE' ? 'Approved after simulated home-branch review.' : '');

    if (input.decision === 'APPROVE') {
      req.status = 'Approved';
      req.timeline.push({
        eventId: makeId('tl'),
        stage: 'Stage 5 · Home-Branch Decision',
        status: 'Approved',
        actor: reviewerRef,
        summary: `Approved by ${reviewerRef}. Note: This is a simulated approval — cash disbursement must still be confirmed at Stage 6.`,
        timestamp: now,
      });
      this.logAudit({
        eventType: 'HOME_BRANCH_APPROVED',
        actorRef: reviewerRef,
        transactionRef: req.transactionRef,
        bankId: req.bankId,
        branchId: req.homeBranchId,
        outcome: 'SUCCESS',
        detail: `${req.transactionRef} approved by ${reviewerRef} (simulated approval).`,
      });
    } else {
      req.status = 'Rejected';
      req.failureReason = req.decisionReason;
      req.timeline.push({
        eventId: makeId('tl'),
        stage: 'Stage 5 · Home-Branch Decision',
        status: 'Rejected',
        actor: reviewerRef,
        summary: `Rejected by ${reviewerRef}. Reason: ${req.decisionReason}`,
        timestamp: now,
      });
      this.logAudit({
        eventType: 'HOME_BRANCH_REJECTED',
        actorRef: reviewerRef,
        transactionRef: req.transactionRef,
        bankId: req.bankId,
        branchId: req.homeBranchId,
        outcome: 'REJECTED',
        detail: `${req.transactionRef} rejected by ${reviewerRef}. Reason: ${req.decisionReason}`,
      });
    }

    req.updatedAt = now;
    this.saveToDisk();
    return req;
  }

  /**
   * Stage 6: Mark Simulated Cash Disbursement Complete (clearly distinguished from Approval)
   */
  completeRequest(requestId: string, input?: { actorRef?: string; note?: string }): PocWithdrawalRequest {
    const req = this.state.withdrawalRequests.find((r) => r.requestId === requestId);
    if (!req) throw new PocError(404, 'REQUEST_NOT_FOUND', 'Withdrawal request not found.');
    if (req.status !== 'Approved') {
      throw new PocError(
        409,
        'APPROVAL_REQUIRED',
        `Only "Approved" requests can be marked Completed (current: "${req.status}").`
      );
    }

    const now = new Date().toISOString();
    req.status = 'Completed';
    req.completedAt = now;
    req.completedByRef = String(input?.actorRef || 'Visiting Branch Operator').trim();
    req.disbursementNote =
      String(input?.note || '').trim() ||
      'SIMULATED COMPLETION ONLY — No real currency was moved or physically dispensed.';
    req.timeline.push({
      eventId: makeId('tl'),
      stage: 'Stage 6 · Simulated Completion',
      status: 'Completed',
      actor: req.completedByRef,
      summary: req.disbursementNote,
      timestamp: now,
    });
    this.logAudit({
      eventType: 'WITHDRAWAL_COMPLETED_SIMULATED',
      actorRef: req.completedByRef,
      transactionRef: req.transactionRef,
      bankId: req.bankId,
      branchId: req.visitingBranchId,
      outcome: 'SUCCESS',
      detail: `${req.transactionRef} marked Completed (SIMULATED — no live cash payout).`,
    });
    req.updatedAt = now;
    this.saveToDisk();
    return req;
  }

  cancelRequest(requestId: string, input?: { actorRef?: string; reason?: string }): PocWithdrawalRequest {
    const req = this.state.withdrawalRequests.find((r) => r.requestId === requestId);
    if (!req) throw new PocError(404, 'REQUEST_NOT_FOUND', 'Withdrawal request not found.');
    if (req.status === 'Completed' || req.status === 'Rejected' || req.status === 'Cancelled') {
      throw new PocError(409, 'CANNOT_CANCEL', `Request in status "${req.status}" cannot be cancelled.`);
    }

    const now = new Date().toISOString();
    req.status = 'Cancelled';
    req.failureReason = String(input?.reason || 'Cancelled by visiting branch operator.').trim();
    req.timeline.push({
      eventId: makeId('tl'),
      stage: 'Cancelled',
      status: 'Cancelled',
      actor: String(input?.actorRef || 'Visiting Branch Operator').trim(),
      summary: req.failureReason,
      timestamp: now,
    });
    this.logAudit({
      eventType: 'WITHDRAWAL_CANCELLED',
      actorRef: String(input?.actorRef || 'Visiting Branch Operator').trim(),
      transactionRef: req.transactionRef,
      bankId: req.bankId,
      branchId: req.visitingBranchId,
      outcome: 'INFO',
      detail: `${req.transactionRef} cancelled. ${req.failureReason}`,
    });
    req.updatedAt = now;
    this.saveToDisk();
    return req;
  }

  listAuditEvents(): PocAuditEvent[] {
    return [...this.state.auditEvents];
  }

  listTestRuns(): PocTestRunRecord[] {
    return [...this.state.testRuns];
  }

  /**
   * Executes the 7 required structured POC test scenarios inside an isolated in-memory
   * sandbox store (never pollutes the operator's active prototype data!) and persists
   * the actual test run outcomes, error messages, and timestamps.
   */
  runPocTestSuite(): PocTestRunRecord {
    const executedAt = new Date().toISOString();
    const results: PocTestScenarioResult[] = [];

    const setupSandbox = () => {
      const sb = new PocStore({ persist: false });
      const bank = sb.createBank({
        legalName: 'Sandbox Verification Bank',
        tradeName: 'Sandbox Bank',
        swiftBic: 'SNBXINBBXXX',
        perTransactionLimit: 15000,
        dailyLimit: 25000,
        manualReviewThreshold: 12000,
        maxDailyCount: 3,
      });
      const home = sb.createBranch({
        bankId: bank.bankId,
        branchCode: 'HOME-01',
        branchName: 'Home Branch (Sandbox)',
        city: 'Mumbai',
        routingCode: 'SNBX0000101',
        branchType: 'Home',
      });
      const visiting = sb.createBranch({
        bankId: bank.bankId,
        branchCode: 'VIS-02',
        branchName: 'Visiting Branch (Sandbox)',
        city: 'Bengaluru',
        routingCode: 'SNBX0000202',
        branchType: 'Visiting',
      });
      const customer = sb.createTestCustomer({
        customerRef: 'CUST-TEST-01',
        fullName: 'Test Customer',
        bankId: bank.bankId,
        homeBranchId: home.branchId,
        accountLast4: '4321',
        accountStatus: 'ACTIVE',
        availableBalance: 80000,
        priorDailyUsage: 0,
      });
      return { sb, bank, home, visiting, customer };
    };

    // Test 1: Successful withdrawal request end-to-end
    {
      const { sb, bank, visiting, customer } = setupSandbox();
      let errMsg: string | null = null;
      let actual = '';
      let passed = false;
      try {
        let req = sb.initiateWithdrawal({
          bankId: bank.bankId,
          visitingBranchId: visiting.branchId,
          customerRef: customer.customerRef,
          amount: 10000,
          transactionRef: 'POC-T1-OK',
        });
        req = sb.verifyIdentity(req.requestId, { scenario: 'PASS' });
        req = sb.validateHomeBranch(req.requestId);
        req = sb.runRiskChecksAndSubmit(req.requestId);
        req = sb.decideRequest(req.requestId, { decision: 'APPROVE', reviewerRef: 'HB-Officer-Test' });
        req = sb.completeRequest(req.requestId);
        actual = req.status;
        passed = req.status === 'Completed' && req.timeline.length === 6;
      } catch (e) {
        errMsg = e instanceof Error ? e.message : String(e);
        actual = 'ERROR';
      }
      results.push({
        testNumber: 1,
        testId: 'POC-01',
        title: 'Successful withdrawal request (Stages 1–6)',
        expected: 'Completed (6 timeline stages)',
        actual,
        passed,
        errorMessage: errMsg,
        detail: 'Full simulated cross-branch request completed with configured bank policy checks and approval separation.',
        executedAt,
      });
    }

    // Test 2: Unknown customer rejected
    {
      const { sb, bank, visiting } = setupSandbox();
      let req = sb.initiateWithdrawal({
        bankId: bank.bankId,
        visitingBranchId: visiting.branchId,
        customerRef: 'UNKNOWN-9999',
        amount: 5000,
        transactionRef: 'POC-T2-UNK',
      });
      req = sb.verifyIdentity(req.requestId, { scenario: 'PASS' });
      req = sb.validateHomeBranch(req.requestId);
      const passed =
        req.status === 'Rejected' &&
        req.homeBranchValidationStatus === 'REJECTED' &&
        !req.submittedToHomeBranch;
      results.push({
        testNumber: 2,
        testId: 'POC-02',
        title: 'Unknown customer rejected with warning',
        expected: 'Rejected (not submitted to approval queue)',
        actual: req.status,
        passed,
        errorMessage: req.failureReason || null,
        detail: 'Home-branch validation rejected unknown customer reference before risk checks or approval submission.',
        executedAt,
      });
    }

    // Test 3: Failed identity verification blocks progression
    {
      const { sb, bank, visiting, customer } = setupSandbox();
      let req = sb.initiateWithdrawal({
        bankId: bank.bankId,
        visitingBranchId: visiting.branchId,
        customerRef: customer.customerRef,
        amount: 5000,
        transactionRef: 'POC-T3-IDFAIL',
      });
      req = sb.verifyIdentity(req.requestId, { scenario: 'LIVENESS_FAIL' });
      let blockedErr = '';
      try {
        sb.validateHomeBranch(req.requestId);
      } catch (e) {
        blockedErr = e instanceof Error ? e.message : String(e);
      }
      const passed =
        req.status === 'Identity verification failed' &&
        req.livenessResult === 'FAIL' &&
        blockedErr.length > 0;
      results.push({
        testNumber: 3,
        testId: 'POC-03',
        title: 'Failed identity verification blocks progression',
        expected: 'Identity verification failed + Stage 3 blocked',
        actual: req.status,
        passed,
        errorMessage: blockedErr || req.failureReason || null,
        detail: 'Liveness check failure prevented Stage 3 home-branch validation from executing.',
        executedAt,
      });
    }

    // Test 4: Transaction limit failure (exceeds bank-configured ₹15,000 per-txn limit)
    {
      const { sb, bank, visiting, customer } = setupSandbox();
      let req = sb.initiateWithdrawal({
        bankId: bank.bankId,
        visitingBranchId: visiting.branchId,
        customerRef: customer.customerRef,
        amount: 18000,
        transactionRef: 'POC-T4-LIMIT',
      });
      req = sb.verifyIdentity(req.requestId, { scenario: 'PASS' });
      req = sb.validateHomeBranch(req.requestId);
      req = sb.runRiskChecksAndSubmit(req.requestId);
      const limitCheck = req.riskChecks.find((c) => c.checkKey === 'per_txn_limit');
      const passed =
        req.status === 'Rejected' &&
        limitCheck?.status === 'FAIL' &&
        limitCheck.configuredLimit === 15000;
      results.push({
        testNumber: 4,
        testId: 'POC-04',
        title: 'Transaction limit failure (bank-configured cap)',
        expected: 'Rejected (₹18,000 > ₹15,000 configured limit)',
        actual: req.status,
        passed,
        errorMessage: req.failureReason || null,
        detail: 'Enforced dynamic per-bank policy limit rather than a hardcoded universal figure.',
        executedAt,
      });
    }

    // Test 5: Home-branch rejection with mandatory reason
    {
      const { sb, bank, visiting, customer } = setupSandbox();
      let req = sb.initiateWithdrawal({
        bankId: bank.bankId,
        visitingBranchId: visiting.branchId,
        customerRef: customer.customerRef,
        amount: 8000,
        transactionRef: 'POC-T5-REJECT',
      });
      req = sb.verifyIdentity(req.requestId, { scenario: 'PASS' });
      req = sb.validateHomeBranch(req.requestId);
      req = sb.runRiskChecksAndSubmit(req.requestId);
      let blankReasonBlocked = false;
      try {
        sb.decideRequest(req.requestId, { decision: 'REJECT', reviewerRef: 'HB-Officer-Test', reason: '' });
      } catch {
        blankReasonBlocked = true;
      }
      req = sb.decideRequest(req.requestId, {
        decision: 'REJECT',
        reviewerRef: 'HB-Officer-Test',
        reason: 'Customer signature mismatch flagged by home branch.',
      });
      const passed =
        blankReasonBlocked &&
        req.status === 'Rejected' &&
        Boolean(req.decisionReason?.includes('signature mismatch'));
      results.push({
        testNumber: 5,
        testId: 'POC-05',
        title: 'Home-branch rejection requires reason & propagates status',
        expected: 'Blank reason blocked; Rejected with rationale',
        actual: `${req.status} (blank blocked: ${blankReasonBlocked})`,
        passed,
        errorMessage: req.decisionReason || null,
        detail: 'Home-branch rejection reason is mandatory and reflected back on the visiting-branch request record.',
        executedAt,
      });
    }

    // Test 6: Duplicate request / replay detection
    {
      const { sb, bank, visiting, customer } = setupSandbox();
      sb.initiateWithdrawal({
        bankId: bank.bankId,
        visitingBranchId: visiting.branchId,
        customerRef: customer.customerRef,
        amount: 4000,
        transactionRef: 'POC-T6-DUP',
      });
      let dupErr = '';
      try {
        sb.initiateWithdrawal({
          bankId: bank.bankId,
          visitingBranchId: visiting.branchId,
          customerRef: customer.customerRef,
          amount: 4000,
          transactionRef: 'POC-T6-DUP',
        });
      } catch (e) {
        dupErr = e instanceof Error ? e.message : String(e);
      }
      const passed = dupErr.toLowerCase().includes('duplicate');
      results.push({
        testNumber: 6,
        testId: 'POC-06',
        title: 'Duplicate request / transaction reference blocked',
        expected: '409 DUPLICATE_TRANSACTION_REF',
        actual: passed ? 'BLOCKED' : 'ALLOWED',
        passed,
        errorMessage: dupErr || null,
        detail: 'Second submission reusing the same transaction reference was blocked and recorded in the audit log.',
        executedAt,
      });
    }

    // Test 7: Integration failure (home-branch validation outage fails closed)
    {
      const { sb, bank, visiting, customer } = setupSandbox();
      let req = sb.initiateWithdrawal({
        bankId: bank.bankId,
        visitingBranchId: visiting.branchId,
        customerRef: customer.customerRef,
        amount: 5000,
        transactionRef: 'POC-T7-OUTAGE',
      });
      req = sb.verifyIdentity(req.requestId, { scenario: 'PASS' });
      req = sb.validateHomeBranch(req.requestId, { simulateOutage: true });
      const passed =
        req.homeBranchValidationStatus === 'UNAVAILABLE' &&
        req.status === 'Rejected' &&
        !req.submittedToHomeBranch;
      results.push({
        testNumber: 7,
        testId: 'POC-07',
        title: 'Integration outage fails closed (no auto-approval)',
        expected: 'UNAVAILABLE / Rejected (fail closed)',
        actual: `${req.homeBranchValidationStatus} / ${req.status}`,
        passed,
        errorMessage: req.homeBranchValidationMessage || null,
        detail: 'Simulated home-branch adapter unavailability prevented approval submission and logged an outage event.',
        executedAt,
      });
    }

    const record: PocTestRunRecord = {
      runId: makeId('run'),
      executedAt,
      passedCount: results.filter((r) => r.passed).length,
      totalCount: results.length,
      results,
    };

    this.state.testRuns.unshift(record);
    if (this.state.testRuns.length > 20) {
      this.state.testRuns = this.state.testRuns.slice(0, 20);
    }
    this.logAudit({
      eventType: 'POC_TEST_SUITE_EXECUTED',
      actorRef: 'POC Test Lab',
      outcome: record.passedCount === record.totalCount ? 'SUCCESS' : 'REJECTED',
      detail: `Executed 7-scenario POC test suite: ${record.passedCount}/${record.totalCount} passed (isolated sandbox).`,
    });
    this.saveToDisk();
    return record;
  }

  appendAuditEvent(entry: Omit<PocAuditEvent, 'eventId' | 'createdAt'>): PocAuditEvent {
    const evt = this.logAudit(entry);
    this.saveToDisk();
    return evt;
  }

  saveWithdrawalRecord(record: PocWithdrawalRequest): PocWithdrawalRequest {
    const idx = this.state.withdrawalRequests.findIndex((r) => r.requestId === record.requestId);
    if (idx === -1) {
      this.state.withdrawalRequests.unshift(record);
    } else {
      this.state.withdrawalRequests[idx] = record;
    }
    this.saveToDisk();
    return record;
  }

  getCustomerDailyStats(customerId: string): { usedToday: number; countToday: number } {
    const customer = this.state.testCustomers.find((c) => c.customerId === customerId);
    const active = this.state.withdrawalRequests.filter(
      (r) =>
        r.customerId === customerId &&
        (r.status === 'Approved' || r.status === 'Completed' || r.status === 'Awaiting approval')
    );
    return {
      usedToday: (customer?.priorDailyUsage || 0) + active.reduce((sum, r) => sum + r.amount, 0),
      countToday: (customer?.priorDailyCount || 0) + active.length,
    };
  }

  resetAll(): { cleared: true } {
    this.state = emptyState();
    this.saveToDisk();
    return { cleared: true };
  }
}

export const pocStore = new PocStore();
