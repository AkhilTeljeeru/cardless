import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * SecureCross Cardless Cash Withdrawal — POC Backend Engine
 * ---------------------------------------------------------
 * Customer-initiated cardless cash withdrawal at participating non-home branches.
 * Explicitly excludes face recognition / biometrics per locked product specification.
 *
 * All banking, OTP, ID inspection, token signing, cash inventory, and ledger
 * services are clearly labeled SIMULATED MOCK ADAPTERS designed around clean
 * interfaces for future bank-approved production integration.
 */

const TOKEN_SIGNING_SECRET =
  process.env['SECURECROSS_TOKEN_SIGNING_KEY'] &&
  process.env['SECURECROSS_TOKEN_SIGNING_KEY'].length >= 16
    ? process.env['SECURECROSS_TOKEN_SIGNING_KEY']
    : crypto.randomBytes(32).toString('hex');

export type AccountType = 'Savings' | 'Current' | 'Salary';
export type AccountStatus = 'ACTIVE' | 'FROZEN' | 'DORMANT' | 'CLOSED';
export type KycStatus = 'VERIFIED' | 'PENDING' | 'EXPIRED';
export type BranchRole = 'Home' | 'Visiting' | 'Both';

export type WithdrawalLifecycleStatus =
  | 'Created'
  | 'Awaiting branch verification'
  | 'Verified'
  | 'Authorized'
  | 'Completed'
  | 'Rejected'
  | 'Expired'
  | 'Cancelled'
  | 'Failed'
  | 'Exception - Reconciliation Required';

export interface BankPolicyConfig {
  perTransactionLimit: number;
  dailyLimit: number;
  maxDailyCount: number;
  eligibleAccountTypes: AccountType[];
  minimumWithdrawalAmount: number;
  amountIncrement: number;
  serviceChargeFlat: number;
  serviceChargePercent: number;
  taxPercent: number;
  tokenExpiryMinutes: number;
  otpExpiryMinutes: number;
  otpMaxAttempts: number;
  otpResendCooldownSeconds: number;
  otpMaxResends: number;
  allowCrossBranch: boolean;
  riskMaxAutoAmount: number;
  currency: 'INR';
  policyLabel: string;
  isSampleConfig: boolean;
  updatedAt: string;
}

export interface CardlessBank {
  bankId: string;
  legalName: string;
  tradeName: string;
  swiftBic: string;
  licenceRef: string;
  country: string;
  status: 'Active' | 'Suspended';
  isDemoData: boolean;
  liveIntegrationStatus: 'DISABLED';
  policy: BankPolicyConfig;
  createdAt: string;
  updatedAt: string;
}

export interface CardlessBranch {
  branchId: string;
  bankId: string;
  branchCode: string;
  branchName: string;
  city: string;
  routingCode: string;
  branchRole: BranchRole;
  status: 'Active' | 'Suspended';
  availableCashBalance: number;
  isDemoData: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SyntheticAccount {
  accountId: string;
  customerRef: string;
  customerDisplayName: string;
  bankId: string;
  homeBranchId: string;
  maskedAccountNumber: string;
  accountType: AccountType;
  accountStatus: AccountStatus;
  kycStatus: KycStatus;
  cardlessEnabled: boolean;
  availableBalance: number;
  priorDailyUsage: number;
  priorDailyCount: number;
  riskFlag: 'LOW' | 'ELEVATED';
  isSynthetic: true;
  createdAt: string;
  updatedAt: string;
}

export interface EligibilityCheckResult {
  ruleKey: string;
  label: string;
  status: 'PASS' | 'FAIL';
  detail: string;
}

export interface ChargeBreakdown {
  requestedAmount: number;
  serviceCharge: number;
  taxAmount: number;
  totalDebit: number;
  currency: 'INR';
  chargeBasis: string;
}

export interface TokenVerificationState {
  tokenValidated: boolean;
  validationMethod?: 'QR_CRYPTOGRAPHIC' | 'MANUAL_REFERENCE';
  validatedAt?: string;
  validatedByTeller?: string;
  validatedBranchId?: string;
  signatureVerified?: boolean;
}

export interface IdentityVerificationState {
  photoIdVerified: boolean;
  photoIdMethod?: string;
  collectorConfirmedAsHolder: boolean;
  photoIdCheckedAt?: string;
  photoIdCheckedBy?: string;
  photoIdOutcome: 'PENDING' | 'PASS' | 'FAIL';
  photoIdNote?: string;
  // OTP adapter state — NEVER stores plaintext OTP!
  otpSent: boolean;
  otpHash?: string;
  otpExpiresAt?: string;
  otpAttemptsUsed: number;
  otpMaxAttempts: number;
  otpResendCount: number;
  otpLastSentAt?: string;
  otpVerified: boolean;
  otpVerifiedAt?: string;
  otpOutcome: 'PENDING' | 'SENT' | 'VERIFIED' | 'FAILED' | 'LOCKED' | 'EXPIRED';
  adapterMode: 'SIMULATED_MOCK';
}

export interface CashConfirmationState {
  checked: boolean;
  sufficient: boolean;
  checkedBranchCashSnapshot?: number;
  checkedAt?: string;
  checkedBy?: string;
  note?: string;
  adapterMode: 'SIMULATED_BRANCH_CASH';
}

export interface LedgerDebitRecord {
  ledgerDebitId: string;
  accountId: string;
  amount: number;
  serviceCharge: number;
  taxAmount: number;
  totalDebit: number;
  debitedAt: string;
  status: 'POSTED' | 'REVERSED';
  reversedAt?: string;
  reversalRef?: string;
  reversalReason?: string;
}

export interface DigitalReceipt {
  receiptNumber: string;
  transactionRef: string;
  issuedAt: string;
  bankName: string;
  collectingBranchName: string;
  collectingBranchCode: string;
  customerDisplayName: string;
  maskedAccountNumber: string;
  accountType: AccountType;
  requestedAmount: number;
  serviceCharge: number;
  taxAmount: number;
  totalDebit: number;
  finalStatus: WithdrawalLifecycleStatus;
  ledgerDebitId: string;
  cashPaidByTeller: string;
  disclaimer: string;
}

export interface WithdrawalTimelineItem {
  eventId: string;
  stage: string;
  status: WithdrawalLifecycleStatus;
  actor: string;
  summary: string;
  timestamp: string;
}

export interface CardlessWithdrawalRecord {
  requestId: string;
  transactionRef: string;
  bankId: string;
  bankName: string;
  accountId: string;
  customerRef: string;
  customerDisplayName: string;
  maskedAccountNumber: string;
  accountType: AccountType;
  homeBranchId: string;
  homeBranchCode: string;
  homeBranchName: string;
  visitingBranchId: string;
  visitingBranchCode: string;
  visitingBranchName: string;
  requestedAmount: number;
  charges: ChargeBreakdown;
  remainingDailyLimitSnapshot: number;
  policySnapshot: {
    perTransactionLimit: number;
    dailyLimit: number;
    maxDailyCount: number;
    tokenExpiryMinutes: number;
    otpExpiryMinutes: number;
    otpMaxAttempts: number;
    serviceChargeFlat: number;
    serviceChargePercent: number;
    taxPercent: number;
    policyLabel: string;
    isSampleConfig: boolean;
  };
  eligibilityChecks: EligibilityCheckResult[];
  // Token storage — NEVER stores raw token secret at rest!
  tokenHash: string;
  tokenSignature: string;
  tokenPreview: string; // e.g., SCX-••••-ABCD (safe suffix only)
  tokenCreatedAt: string;
  tokenExpiresAt: string;
  tokenConsumed: boolean;
  tokenConsumedAt?: string;
  tokenInvalidated: boolean;
  tokenInvalidatedReason?: string;
  // Workflow state
  status: WithdrawalLifecycleStatus;
  tokenCheck: TokenVerificationState;
  identityCheck: IdentityVerificationState;
  cashCheck: CashConfirmationState;
  // Final auth + debit (tracked separately from cash payment!)
  authorizationIdempotencyKey?: string;
  authorizedAt?: string;
  authorizedBy?: string;
  ledgerDebit?: LedgerDebitRecord;
  // Cash payment confirmation (Stage 10)
  cashPaidAt?: string;
  cashPaidByTeller?: string;
  // Exceptions / reconciliation
  exceptionReason?: string;
  reconciledAt?: string;
  reconciledBy?: string;
  reconciliationAction?: 'REVERSE_DEBIT' | 'CONFIRM_LATE_PAYOUT';
  reconciliationNote?: string;
  failureReason?: string;
  cancelledAt?: string;
  cancelReason?: string;
  receipt?: DigitalReceipt;
  timeline: WithdrawalTimelineItem[];
  createdAt: string;
  updatedAt: string;
  adapterMode: 'SIMULATED_MOCK';
}

export interface CardlessAuditEvent {
  eventId: string;
  eventType: string;
  actor: string;
  transactionRef?: string;
  bankId?: string;
  branchId?: string;
  outcome: 'SUCCESS' | 'REJECTED' | 'BLOCKED' | 'EXCEPTION' | 'INFO';
  detail: string;
  createdAt: string;
}

interface PersistedCardlessState {
  banks: CardlessBank[];
  branches: CardlessBranch[];
  accounts: SyntheticAccount[];
  withdrawals: CardlessWithdrawalRecord[];
  auditEvents: CardlessAuditEvent[];
}

export class CardlessError extends Error {
  statusCode: number;
  code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

// ─── Safe Crypto & Sanitization Helpers ──────────────────────────────────────
function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function hashOtp(otp: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(otp, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

function verifyOtpHash(otp: string, stored: string): boolean {
  const [salt, expectedHex] = String(stored || '').split(':');
  if (!salt || !expectedHex) return false;
  const derivedHex = crypto.scryptSync(otp, salt, 32).toString('hex');
  const a = Buffer.from(derivedHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function signTokenBinding(payload: {
  tokenHash: string;
  requestId: string;
  bankId: string;
  accountId: string;
  visitingBranchId: string;
  requestedAmount: number;
  totalDebit: number;
  expiresAt: string;
}): string {
  const canonical = [
    payload.tokenHash,
    payload.requestId,
    payload.bankId,
    payload.accountId,
    payload.visitingBranchId,
    String(payload.requestedAmount),
    String(payload.totalDebit),
    payload.expiresAt,
  ].join('|');
  return crypto.createHmac('sha256', TOKEN_SIGNING_SECRET).update(canonical).digest('base64url');
}

function timingSafeStrEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function maskAccountNumber(last4Raw?: string): string {
  const digits = String(last4Raw || '0000').replace(/\D/g, '').slice(-4).padStart(4, '0');
  return `XXXX-XXXX-${digits}`;
}

function roundCurrency(n: number): number {
  return Math.round(n * 100) / 100;
}

function emptyState(): PersistedCardlessState {
  return {
    banks: [],
    branches: [],
    accounts: [],
    withdrawals: [],
    auditEvents: [],
  };
}

/**
 * Strips any accidental sensitive keys before returning withdrawal objects to API callers.
 * Never exposes otpHash, tokenHash, or tokenSignature in public views.
 */
export function sanitizeWithdrawalForView(w: CardlessWithdrawalRecord) {
  const {
    tokenHash: _th,
    tokenSignature: _ts,
    identityCheck,
    ...rest
  } = w;
  void _th;
  void _ts;
  const { otpHash: _oh, ...safeIdentity } = identityCheck;
  void _oh;
  return {
    ...rest,
    identityCheck: safeIdentity,
  };
}

export type PublicWithdrawalView = ReturnType<typeof sanitizeWithdrawalForView>;

export class CardlessStore {
  private readonly persist: boolean;
  private readonly dataFile: string;
  private state: PersistedCardlessState;
  // Atomic concurrency guard preventing two tellers from redeeming the same request simultaneously
  private readonly inFlightAuthLocks = new Set<string>();

  constructor(options?: { persist?: boolean; dataFile?: string }) {
    this.persist = options?.persist ?? true;
    this.dataFile =
      options?.dataFile || path.resolve(process.cwd(), '.data', 'securecross-cardless-poc.json');
    this.state = this.load();
  }

  private load(): PersistedCardlessState {
    if (!this.persist) return emptyState();
    try {
      if (fs.existsSync(this.dataFile)) {
        const raw = fs.readFileSync(this.dataFile, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedCardlessState>;
        return {
          banks: Array.isArray(parsed.banks) ? parsed.banks : [],
          branches: Array.isArray(parsed.branches) ? parsed.branches : [],
          accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
          withdrawals: Array.isArray(parsed.withdrawals) ? parsed.withdrawals : [],
          auditEvents: Array.isArray(parsed.auditEvents) ? parsed.auditEvents : [],
        };
      }
    } catch {
      // Corrupt or missing file falls back to clean empty state
    }
    return emptyState();
  }

  private save(): void {
    if (!this.persist) return;
    const dir = path.dirname(this.dataFile);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${this.dataFile}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmp, this.dataFile);
  }

  private appendAudit(entry: Omit<CardlessAuditEvent, 'eventId' | 'createdAt'>): void {
    const safeDetail = String(entry.detail || '')
      .replace(/\b\d{6}\b/g, '[OTP-REDACTED]')
      .slice(0, 600);
    this.state.auditEvents.unshift({
      eventId: `aud-${crypto.randomBytes(6).toString('hex')}`,
      createdAt: new Date().toISOString(),
      ...entry,
      detail: safeDetail,
    });
    if (this.state.auditEvents.length > 500) {
      this.state.auditEvents.length = 500;
    }
  }

  private pushTimeline(
    rec: CardlessWithdrawalRecord,
    stage: string,
    status: WithdrawalLifecycleStatus,
    actor: string,
    summary: string
  ): void {
    const now = new Date().toISOString();
    rec.timeline.push({
      eventId: `tl-${crypto.randomBytes(4).toString('hex')}`,
      stage,
      status,
      actor,
      summary,
      timestamp: now,
    });
    rec.updatedAt = now;
  }

  private expireIfNeeded(rec: CardlessWithdrawalRecord): void {
    const activeTokenStates: WithdrawalLifecycleStatus[] = [
      'Created',
      'Awaiting branch verification',
      'Verified',
    ];
    if (
      activeTokenStates.includes(rec.status) &&
      !rec.tokenConsumed &&
      !rec.tokenInvalidated &&
      Date.now() > Date.parse(rec.tokenExpiresAt)
    ) {
      rec.status = 'Expired';
      rec.tokenInvalidated = true;
      rec.tokenInvalidatedReason = 'Token validity window elapsed.';
      rec.failureReason = 'Withdrawal token expired before final bank authorization.';
      this.pushTimeline(
        rec,
        'Token Expiry',
        'Expired',
        'Bank Token Service (Simulated)',
        'One-time withdrawal token expired automatically.'
      );
      this.appendAudit({
        eventType: 'TOKEN_EXPIRED',
        actor: 'Bank Token Service (Simulated)',
        transactionRef: rec.transactionRef,
        bankId: rec.bankId,
        branchId: rec.visitingBranchId,
        outcome: 'BLOCKED',
        detail: `${rec.transactionRef} expired and was invalidated.`,
      });
      this.save();
    }
  }

  private getDailyUsageForAccount(account: SyntheticAccount, excludeRequestId?: string) {
    const todayKey = new Date().toISOString().slice(0, 10);
    let postedAmount = 0;
    let postedCount = 0;
    for (const w of this.state.withdrawals) {
      if (w.requestId === excludeRequestId) continue;
      if (w.accountId !== account.accountId) continue;
      if (!w.createdAt.startsWith(todayKey)) continue;
      if (
        w.status === 'Authorized' ||
        w.status === 'Completed' ||
        w.status === 'Exception - Reconciliation Required'
      ) {
        if (w.ledgerDebit?.status !== 'REVERSED') {
          postedAmount += w.requestedAmount;
          postedCount += 1;
        }
      }
    }
    return {
      usedAmount: roundCurrency(account.priorDailyUsage + postedAmount),
      usedCount: account.priorDailyCount + postedCount,
    };
  }

  private calculateCharges(amount: number, policy: BankPolicyConfig): ChargeBreakdown {
    const flat = Math.max(0, Number(policy.serviceChargeFlat) || 0);
    const pct = Math.max(0, Number(policy.serviceChargePercent) || 0);
    const taxPct = Math.max(0, Number(policy.taxPercent) || 0);
    const serviceCharge = roundCurrency(flat + (amount * pct) / 100);
    const taxAmount = roundCurrency((serviceCharge * taxPct) / 100);
    const totalDebit = roundCurrency(amount + serviceCharge + taxAmount);

    const basisParts: string[] = [];
    if (flat === 0 && pct === 0) {
      basisParts.push('No bank service charge configured');
    } else {
      if (flat > 0) basisParts.push(`₹${flat} flat`);
      if (pct > 0) basisParts.push(`${pct}% fee`);
    }
    if (taxPct > 0 && serviceCharge > 0) basisParts.push(`${taxPct}% tax on fee`);

    return {
      requestedAmount: roundCurrency(amount),
      serviceCharge,
      taxAmount,
      totalDebit,
      currency: 'INR',
      chargeBasis: basisParts.join(' + '),
    };
  }

  // ─── Overview & Reset ──────────────────────────────────────────────────────
  getOverview() {
    for (const w of this.state.withdrawals) this.expireIfNeeded(w);
    const counts = {
      total: this.state.withdrawals.length,
      activeTokens: 0,
      authorized: 0,
      completed: 0,
      rejected: 0,
      expired: 0,
      cancelled: 0,
      exceptions: 0,
      failed: 0,
      totalDispensedAmount: 0,
    };
    for (const w of this.state.withdrawals) {
      if (
        w.status === 'Created' ||
        w.status === 'Awaiting branch verification' ||
        w.status === 'Verified'
      ) {
        counts.activeTokens += 1;
      } else if (w.status === 'Authorized') {
        counts.authorized += 1;
      } else if (w.status === 'Completed') {
        counts.completed += 1;
        counts.totalDispensedAmount = roundCurrency(counts.totalDispensedAmount + w.requestedAmount);
      } else if (w.status === 'Rejected') {
        counts.rejected += 1;
      } else if (w.status === 'Expired') {
        counts.expired += 1;
      } else if (w.status === 'Cancelled') {
        counts.cancelled += 1;
      } else if (w.status === 'Exception - Reconciliation Required') {
        counts.exceptions += 1;
      } else if (w.status === 'Failed') {
        counts.failed += 1;
      }
    }
    return {
      counts,
      bankCount: this.state.banks.length,
      branchCount: this.state.branches.length,
      activeBranchCount: this.state.branches.filter((b) => b.status === 'Active').length,
      accountCount: this.state.accounts.length,
      prototypeMode: true as const,
      disclaimer:
        'POC Prototype — Authentication, OTP, Photo ID inspection, token signing, core banking checks, branch cash inventory, debits, and receipts are simulated. No real funds move.',
    };
  }

  resetAll() {
    this.inFlightAuthLocks.clear();
    this.state = emptyState();
    this.save();
    return { cleared: true as const };
  }

  // ─── Bank & Configurable Policy Engine ─────────────────────────────────────
  listBanks(): CardlessBank[] {
    return this.state.banks;
  }

  createBank(input: {
    legalName: string;
    tradeName?: string;
    swiftBic: string;
    licenceRef?: string;
    country?: string;
    isDemoData?: boolean;
    policy?: Partial<BankPolicyConfig>;
  }): CardlessBank {
    const legalName = String(input.legalName || '').trim();
    const tradeName = String(input.tradeName || legalName).trim();
    const swiftBic = String(input.swiftBic || '').trim().toUpperCase();
    if (legalName.length < 2) {
      throw new CardlessError(422, 'INVALID_BANK_NAME', 'Enter a valid bank legal name.');
    }
    if (!/^[A-Z0-9]{8,11}$/.test(swiftBic)) {
      throw new CardlessError(422, 'INVALID_SWIFT', 'SWIFT / BIC must be 8–11 alphanumeric characters.');
    }
    if (this.state.banks.some((b) => b.swiftBic === swiftBic)) {
      throw new CardlessError(409, 'DUPLICATE_BANK', `A bank with SWIFT/BIC ${swiftBic} is already registered.`);
    }
    const now = new Date().toISOString();
    const p = input.policy || {};
    const perTxn = this.requirePositiveNumber(p.perTransactionLimit ?? 25000, 'perTransactionLimit');
    const daily = this.requirePositiveNumber(p.dailyLimit ?? 50000, 'dailyLimit');
    if (perTxn > daily) {
      throw new CardlessError(422, 'INVALID_POLICY', 'Per-transaction limit cannot exceed daily limit.');
    }

    const bank: CardlessBank = {
      bankId: `bank-${crypto.randomBytes(6).toString('hex')}`,
      legalName,
      tradeName,
      swiftBic,
      licenceRef: String(input.licenceRef || '').trim(),
      country: String(input.country || 'India').trim(),
      status: 'Active',
      isDemoData: Boolean(input.isDemoData),
      liveIntegrationStatus: 'DISABLED',
      policy: {
        perTransactionLimit: perTxn,
        dailyLimit: daily,
        maxDailyCount: Math.max(1, Math.min(50, Math.floor(Number(p.maxDailyCount ?? 3)))),
        eligibleAccountTypes:
          Array.isArray(p.eligibleAccountTypes) && p.eligibleAccountTypes.length > 0
            ? (p.eligibleAccountTypes.filter((t) =>
                ['Savings', 'Current', 'Salary'].includes(t)
              ) as AccountType[])
            : ['Savings', 'Current', 'Salary'],
        minimumWithdrawalAmount: Math.max(1, Number(p.minimumWithdrawalAmount ?? 500)),
        amountIncrement: Math.max(1, Number(p.amountIncrement ?? 100)),
        serviceChargeFlat: Math.max(0, Number(p.serviceChargeFlat ?? 0)),
        serviceChargePercent: Math.max(0, Number(p.serviceChargePercent ?? 0)),
        taxPercent: Math.max(0, Number(p.taxPercent ?? 0)),
        tokenExpiryMinutes: Math.max(1, Math.min(120, Number(p.tokenExpiryMinutes ?? 15))),
        otpExpiryMinutes: Math.max(1, Math.min(30, Number(p.otpExpiryMinutes ?? 5))),
        otpMaxAttempts: Math.max(1, Math.min(10, Math.floor(Number(p.otpMaxAttempts ?? 3)))),
        otpResendCooldownSeconds: Math.max(0, Math.min(300, Number(p.otpResendCooldownSeconds ?? 15))),
        otpMaxResends: Math.max(1, Math.min(10, Math.floor(Number(p.otpMaxResends ?? 3)))),
        allowCrossBranch: p.allowCrossBranch ?? true,
        riskMaxAutoAmount: Math.max(0, Number(p.riskMaxAutoAmount ?? perTxn)),
        currency: 'INR',
        policyLabel: String(p.policyLabel || 'Configured POC Policy (Sample Configuration)').trim(),
        isSampleConfig: p.isSampleConfig ?? true,
        updatedAt: now,
      },
      createdAt: now,
      updatedAt: now,
    };

    this.state.banks.push(bank);
    this.appendAudit({
      eventType: 'BANK_REGISTERED',
      actor: 'POC Bank Admin',
      bankId: bank.bankId,
      outcome: 'SUCCESS',
      detail: `Registered ${bank.tradeName} (${bank.swiftBic})${bank.isDemoData ? ' [DEMO FIXTURE]' : ''}.`,
    });
    this.save();
    return bank;
  }

  private requirePositiveNumber(val: unknown, field: string): number {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) {
      throw new CardlessError(422, 'INVALID_NUMBER', `${field} must be a positive number.`);
    }
    return n;
  }

  updateBankStatus(bankId: string, status: 'Active' | 'Suspended'): CardlessBank {
    const bank = this.state.banks.find((b) => b.bankId === bankId);
    if (!bank) throw new CardlessError(404, 'BANK_NOT_FOUND', 'Bank not found.');
    if (status !== 'Active' && status !== 'Suspended') {
      throw new CardlessError(422, 'INVALID_STATUS', 'Status must be Active or Suspended.');
    }
    bank.status = status;
    bank.updatedAt = new Date().toISOString();
    this.appendAudit({
      eventType: 'BANK_STATUS_CHANGED',
      actor: 'POC Bank Admin',
      bankId: bank.bankId,
      outcome: 'INFO',
      detail: `${bank.tradeName} status updated to ${status}.`,
    });
    this.save();
    return bank;
  }

  updateBankPolicy(bankId: string, patch: Partial<BankPolicyConfig>): CardlessBank {
    const bank = this.state.banks.find((b) => b.bankId === bankId);
    if (!bank) throw new CardlessError(404, 'BANK_NOT_FOUND', 'Bank not found.');
    const cur = bank.policy;
    const nextPerTxn =
      patch.perTransactionLimit !== undefined
        ? this.requirePositiveNumber(patch.perTransactionLimit, 'perTransactionLimit')
        : cur.perTransactionLimit;
    const nextDaily =
      patch.dailyLimit !== undefined
        ? this.requirePositiveNumber(patch.dailyLimit, 'dailyLimit')
        : cur.dailyLimit;
    if (nextPerTxn > nextDaily) {
      throw new CardlessError(422, 'INVALID_POLICY', 'Per-transaction limit cannot exceed daily limit.');
    }
    const nextMin =
      patch.minimumWithdrawalAmount !== undefined
        ? Math.max(1, Number(patch.minimumWithdrawalAmount))
        : cur.minimumWithdrawalAmount;
    if (nextMin > nextPerTxn) {
      throw new CardlessError(422, 'INVALID_POLICY', 'Minimum amount cannot exceed per-transaction limit.');
    }

    const now = new Date().toISOString();
    bank.policy = {
      ...cur,
      perTransactionLimit: nextPerTxn,
      dailyLimit: nextDaily,
      maxDailyCount:
        patch.maxDailyCount !== undefined
          ? Math.max(1, Math.min(50, Math.floor(Number(patch.maxDailyCount))))
          : cur.maxDailyCount,
      eligibleAccountTypes:
        Array.isArray(patch.eligibleAccountTypes) && patch.eligibleAccountTypes.length > 0
          ? (patch.eligibleAccountTypes.filter((t) =>
              ['Savings', 'Current', 'Salary'].includes(t)
            ) as AccountType[])
          : cur.eligibleAccountTypes,
      minimumWithdrawalAmount: nextMin,
      amountIncrement:
        patch.amountIncrement !== undefined
          ? Math.max(1, Math.floor(Number(patch.amountIncrement)))
          : cur.amountIncrement,
      serviceChargeFlat:
        patch.serviceChargeFlat !== undefined
          ? Math.max(0, Number(patch.serviceChargeFlat))
          : cur.serviceChargeFlat,
      serviceChargePercent:
        patch.serviceChargePercent !== undefined
          ? Math.max(0, Number(patch.serviceChargePercent))
          : cur.serviceChargePercent,
      taxPercent:
        patch.taxPercent !== undefined ? Math.max(0, Number(patch.taxPercent)) : cur.taxPercent,
      tokenExpiryMinutes:
        patch.tokenExpiryMinutes !== undefined
          ? Math.max(1, Math.min(120, Number(patch.tokenExpiryMinutes)))
          : cur.tokenExpiryMinutes,
      otpExpiryMinutes:
        patch.otpExpiryMinutes !== undefined
          ? Math.max(1, Math.min(30, Number(patch.otpExpiryMinutes)))
          : cur.otpExpiryMinutes,
      otpMaxAttempts:
        patch.otpMaxAttempts !== undefined
          ? Math.max(1, Math.min(10, Math.floor(Number(patch.otpMaxAttempts))))
          : cur.otpMaxAttempts,
      otpResendCooldownSeconds:
        patch.otpResendCooldownSeconds !== undefined
          ? Math.max(0, Math.min(300, Number(patch.otpResendCooldownSeconds)))
          : cur.otpResendCooldownSeconds,
      otpMaxResends:
        patch.otpMaxResends !== undefined
          ? Math.max(1, Math.min(10, Math.floor(Number(patch.otpMaxResends))))
          : cur.otpMaxResends,
      allowCrossBranch:
        patch.allowCrossBranch !== undefined ? Boolean(patch.allowCrossBranch) : cur.allowCrossBranch,
      riskMaxAutoAmount:
        patch.riskMaxAutoAmount !== undefined
          ? Math.max(0, Number(patch.riskMaxAutoAmount))
          : cur.riskMaxAutoAmount,
      policyLabel:
        patch.policyLabel !== undefined ? String(patch.policyLabel).trim() : cur.policyLabel,
      isSampleConfig: patch.isSampleConfig ?? cur.isSampleConfig,
      updatedAt: now,
    };
    bank.updatedAt = now;
    this.appendAudit({
      eventType: 'BANK_POLICY_UPDATED',
      actor: 'POC Bank Admin',
      bankId: bank.bankId,
      outcome: 'SUCCESS',
      detail: `Updated ${bank.tradeName} policy: txn ₹${bank.policy.perTransactionLimit}, daily ₹${bank.policy.dailyLimit}, flat fee ₹${bank.policy.serviceChargeFlat}, fee ${bank.policy.serviceChargePercent}%, tax ${bank.policy.taxPercent}%, token TTL ${bank.policy.tokenExpiryMinutes}m.`,
    });
    this.save();
    return bank;
  }

  // ─── Branches (with Simulated Branch Cash Inventory) ───────────────────────
  listBranches(bankId?: string): CardlessBranch[] {
    return bankId ? this.state.branches.filter((b) => b.bankId === bankId) : this.state.branches;
  }

  createBranch(input: {
    bankId: string;
    branchCode: string;
    branchName: string;
    city: string;
    routingCode: string;
    branchRole?: BranchRole;
    availableCashBalance?: number;
    isDemoData?: boolean;
  }): CardlessBranch {
    const bank = this.state.banks.find((b) => b.bankId === input.bankId);
    if (!bank) throw new CardlessError(404, 'BANK_NOT_FOUND', 'Select a registered bank first.');
    const branchCode = String(input.branchCode || '').trim().toUpperCase();
    const branchName = String(input.branchName || '').trim();
    const city = String(input.city || '').trim();
    const routingCode = String(input.routingCode || '').trim().toUpperCase();
    if (!branchCode || !branchName || !city || !routingCode) {
      throw new CardlessError(422, 'INVALID_BRANCH', 'Branch code, name, city, and routing code are required.');
    }
    if (this.state.branches.some((b) => b.bankId === bank.bankId && b.branchCode === branchCode)) {
      throw new CardlessError(409, 'DUPLICATE_BRANCH', `Branch code ${branchCode} already exists for ${bank.tradeName}.`);
    }
    const now = new Date().toISOString();
    const branch: CardlessBranch = {
      branchId: `br-${crypto.randomBytes(6).toString('hex')}`,
      bankId: bank.bankId,
      branchCode,
      branchName,
      city,
      routingCode,
      branchRole: input.branchRole || 'Both',
      status: 'Active',
      availableCashBalance: Math.max(0, Number(input.availableCashBalance ?? 250000)),
      isDemoData: Boolean(input.isDemoData),
      createdAt: now,
      updatedAt: now,
    };
    this.state.branches.push(branch);
    this.appendAudit({
      eventType: 'BRANCH_REGISTERED',
      actor: 'POC Bank Admin',
      bankId: bank.bankId,
      branchId: branch.branchId,
      outcome: 'SUCCESS',
      detail: `Registered ${branch.branchRole} branch ${branch.branchName} (${branch.branchCode}) in ${branch.city}.`,
    });
    this.save();
    return branch;
  }

  updateBranch(
    branchId: string,
    patch: { status?: 'Active' | 'Suspended'; branchRole?: BranchRole; availableCashBalance?: number }
  ): CardlessBranch {
    const branch = this.state.branches.find((b) => b.branchId === branchId);
    if (!branch) throw new CardlessError(404, 'BRANCH_NOT_FOUND', 'Branch not found.');
    if (patch.status) branch.status = patch.status;
    if (patch.branchRole) branch.branchRole = patch.branchRole;
    if (patch.availableCashBalance !== undefined) {
      const cash = Number(patch.availableCashBalance);
      if (!Number.isFinite(cash) || cash < 0) {
        throw new CardlessError(422, 'INVALID_CASH', 'Available cash balance must be zero or positive.');
      }
      branch.availableCashBalance = roundCurrency(cash);
    }
    branch.updatedAt = new Date().toISOString();
    this.appendAudit({
      eventType: 'BRANCH_UPDATED',
      actor: 'POC Bank Admin',
      bankId: branch.bankId,
      branchId: branch.branchId,
      outcome: 'INFO',
      detail: `Updated ${branch.branchCode}: status=${branch.status}, role=${branch.branchRole}, simulatedCash=₹${branch.availableCashBalance}.`,
    });
    this.save();
    return branch;
  }

  // ─── Synthetic Customer Accounts ───────────────────────────────────────────
  listAccounts(bankId?: string): SyntheticAccount[] {
    return bankId ? this.state.accounts.filter((a) => a.bankId === bankId) : this.state.accounts;
  }

  createAccount(input: {
    bankId: string;
    homeBranchId: string;
    customerRef: string;
    customerDisplayName: string;
    accountLast4?: string;
    accountType?: AccountType;
    accountStatus?: AccountStatus;
    kycStatus?: KycStatus;
    cardlessEnabled?: boolean;
    availableBalance?: number;
    priorDailyUsage?: number;
    priorDailyCount?: number;
    riskFlag?: 'LOW' | 'ELEVATED';
  }): SyntheticAccount {
    const bank = this.state.banks.find((b) => b.bankId === input.bankId);
    if (!bank) throw new CardlessError(404, 'BANK_NOT_FOUND', 'Select a registered bank first.');
    const home = this.state.branches.find(
      (b) => b.branchId === input.homeBranchId && b.bankId === bank.bankId
    );
    if (!home) throw new CardlessError(404, 'BRANCH_NOT_FOUND', 'Select a valid home branch for this bank.');
    const customerRef = String(input.customerRef || '').trim().toUpperCase();
    const customerDisplayName = String(input.customerDisplayName || '').trim();
    if (!customerRef || !customerDisplayName) {
      throw new CardlessError(422, 'INVALID_ACCOUNT', 'Customer reference and display label are required.');
    }
    const now = new Date().toISOString();
    const acct: SyntheticAccount = {
      accountId: `acc-${crypto.randomBytes(6).toString('hex')}`,
      customerRef,
      customerDisplayName,
      bankId: bank.bankId,
      homeBranchId: home.branchId,
      maskedAccountNumber: maskAccountNumber(input.accountLast4),
      accountType: input.accountType || 'Savings',
      accountStatus: input.accountStatus || 'ACTIVE',
      kycStatus: input.kycStatus || 'VERIFIED',
      cardlessEnabled: input.cardlessEnabled ?? true,
      availableBalance: Math.max(0, Number(input.availableBalance ?? 0)),
      priorDailyUsage: Math.max(0, Number(input.priorDailyUsage ?? 0)),
      priorDailyCount: Math.max(0, Math.floor(Number(input.priorDailyCount ?? 0))),
      riskFlag: input.riskFlag || 'LOW',
      isSynthetic: true,
      createdAt: now,
      updatedAt: now,
    };
    this.state.accounts.push(acct);
    this.appendAudit({
      eventType: 'SYNTHETIC_ACCOUNT_CREATED',
      actor: 'POC Bank Admin',
      bankId: bank.bankId,
      branchId: home.branchId,
      outcome: 'INFO',
      detail: `Created synthetic ${acct.accountType} account ${acct.maskedAccountNumber} (${acct.customerRef}) [${acct.accountStatus} / KYC ${acct.kycStatus}].`,
    });
    this.save();
    return acct;
  }

  deleteAccount(accountId: string): void {
    const idx = this.state.accounts.findIndex((a) => a.accountId === accountId);
    if (idx === -1) throw new CardlessError(404, 'ACCOUNT_NOT_FOUND', 'Synthetic account not found.');
    const [removed] = this.state.accounts.splice(idx, 1);
    this.appendAudit({
      eventType: 'SYNTHETIC_ACCOUNT_DELETED',
      actor: 'POC Bank Admin',
      bankId: removed.bankId,
      branchId: removed.homeBranchId,
      outcome: 'INFO',
      detail: `Removed synthetic account ${removed.maskedAccountNumber} (${removed.customerRef}).`,
    });
    this.save();
  }

  // ─── Opt-In Demo Fixtures (NEVER loaded automatically on startup) ──────────
  loadDemoFixtures() {
    let bank = this.state.banks.find((b) => b.swiftBic === 'DEMOINBBXXX');
    if (!bank) {
      bank = this.createBank({
        legalName: 'Sample Participating Bank (Demo Fixture)',
        tradeName: 'Demo Bank (Fixture)',
        swiftBic: 'DEMOINBBXXX',
        licenceRef: 'DEMO-SAMPLE-001',
        country: 'India',
        isDemoData: true,
        policy: {
          perTransactionLimit: 25000,
          dailyLimit: 50000,
          maxDailyCount: 3,
          minimumWithdrawalAmount: 500,
          amountIncrement: 100,
          eligibleAccountTypes: ['Savings', 'Current', 'Salary'],
          serviceChargeFlat: 0,
          serviceChargePercent: 0,
          taxPercent: 0,
          tokenExpiryMinutes: 15,
          otpExpiryMinutes: 5,
          otpMaxAttempts: 3,
          otpResendCooldownSeconds: 15,
          otpMaxResends: 3,
          allowCrossBranch: true,
          riskMaxAutoAmount: 25000,
          policyLabel: 'Sample POC Policy (₹25,000 demo cap — NOT a bank/RBI rule)',
          isSampleConfig: true,
        },
      });
    }

    const ensureBranch = (
      code: string,
      name: string,
      city: string,
      routing: string,
      role: BranchRole,
      cash: number
    ) => {
      const existing = this.state.branches.find(
        (b) => b.bankId === bank!.bankId && b.branchCode === code
      );
      if (existing) return existing;
      return this.createBranch({
        bankId: bank!.bankId,
        branchCode: code,
        branchName: name,
        city,
        routingCode: routing,
        branchRole: role,
        availableCashBalance: cash,
        isDemoData: true,
      });
    };

    const homeBr = ensureBranch('MUM-HOME', 'Mumbai Main Home Branch (Demo)', 'Mumbai', 'DEMO000101', 'Home', 500000);
    const visOk = ensureBranch('PNQ-VIS1', 'Pune Shivajinagar Branch (Demo)', 'Pune', 'DEMO000202', 'Visiting', 150000);
    const visLow = ensureBranch('BLR-LOW', 'Bengaluru Low-Cash Branch (Demo)', 'Bengaluru', 'DEMO000303', 'Visiting', 1500);

    const fixtureAccounts: Array<Omit<Parameters<CardlessStore['createAccount']>[0], 'bankId' | 'homeBranchId'>> = [
      {
        customerRef: 'DEMO-CUST-OK',
        customerDisplayName: 'Sample Account Holder A (Synthetic)',
        accountLast4: '4821',
        accountType: 'Savings',
        accountStatus: 'ACTIVE',
        kycStatus: 'VERIFIED',
        cardlessEnabled: true,
        availableBalance: 85000,
        priorDailyUsage: 0,
        priorDailyCount: 0,
      },
      {
        customerRef: 'DEMO-CUST-LOWBAL',
        customerDisplayName: 'Low Balance Account (Synthetic)',
        accountLast4: '1904',
        accountType: 'Savings',
        accountStatus: 'ACTIVE',
        kycStatus: 'VERIFIED',
        cardlessEnabled: true,
        availableBalance: 1200,
        priorDailyUsage: 0,
        priorDailyCount: 0,
      },
      {
        customerRef: 'DEMO-CUST-FROZEN',
        customerDisplayName: 'Frozen Account Test (Synthetic)',
        accountLast4: '7732',
        accountType: 'Savings',
        accountStatus: 'FROZEN',
        kycStatus: 'VERIFIED',
        cardlessEnabled: true,
        availableBalance: 60000,
        priorDailyUsage: 0,
        priorDailyCount: 0,
      },
      {
        customerRef: 'DEMO-CUST-KYC',
        customerDisplayName: 'Pending KYC Account (Synthetic)',
        accountLast4: '5510',
        accountType: 'Current',
        accountStatus: 'ACTIVE',
        kycStatus: 'PENDING',
        cardlessEnabled: true,
        availableBalance: 45000,
        priorDailyUsage: 0,
        priorDailyCount: 0,
      },
      {
        customerRef: 'DEMO-CUST-LIMIT',
        customerDisplayName: 'Near Daily Limit Account (Synthetic)',
        accountLast4: '8845',
        accountType: 'Salary',
        accountStatus: 'ACTIVE',
        kycStatus: 'VERIFIED',
        cardlessEnabled: true,
        availableBalance: 120000,
        priorDailyUsage: 46000,
        priorDailyCount: 2,
      },
    ];

    let createdAccounts = 0;
    for (const fa of fixtureAccounts) {
      if (!this.state.accounts.some((a) => a.customerRef === fa.customerRef && a.bankId === bank!.bankId)) {
        this.createAccount({ ...fa, bankId: bank.bankId, homeBranchId: homeBr.branchId });
        createdAccounts += 1;
      }
    }

    return { bank, homeBranch: homeBr, visitingBranches: [visOk, visLow], createdAccounts };
  }

  // ─── Stage 3: 9-Rule Withdrawal Eligibility Engine ─────────────────────────
  evaluateEligibility(input: {
    bankId: string;
    accountId: string;
    visitingBranchId: string;
    amount: number;
  }): {
    eligible: boolean;
    checks: EligibilityCheckResult[];
    charges: ChargeBreakdown;
    remainingDailyLimit: number;
    remainingDailyCount: number;
    bank: CardlessBank;
    account: SyntheticAccount;
    homeBranch: CardlessBranch;
    visitingBranch: CardlessBranch;
  } {
    const bank = this.state.banks.find((b) => b.bankId === input.bankId);
    if (!bank) throw new CardlessError(404, 'BANK_NOT_FOUND', 'Selected bank does not exist.');
    const account = this.state.accounts.find(
      (a) => a.accountId === input.accountId && a.bankId === bank.bankId
    );
    if (!account) throw new CardlessError(404, 'ACCOUNT_NOT_FOUND', 'Selected account does not exist.');
    const homeBranch = this.state.branches.find((b) => b.branchId === account.homeBranchId);
    const visitingBranch = this.state.branches.find(
      (b) => b.branchId === input.visitingBranchId && b.bankId === bank.bankId
    );
    if (!homeBranch) {
      throw new CardlessError(404, 'HOME_BRANCH_NOT_FOUND', 'Account home branch is missing.');
    }
    if (!visitingBranch) {
      throw new CardlessError(404, 'VISITING_BRANCH_NOT_FOUND', 'Select a registered non-home branch.');
    }

    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new CardlessError(422, 'INVALID_AMOUNT', 'Enter a valid withdrawal amount greater than zero.');
    }

    // Expire stale pending requests first so duplicate detection is accurate
    for (const w of this.state.withdrawals) this.expireIfNeeded(w);

    const policy = bank.policy;
    const charges = this.calculateCharges(amount, policy);
    const usage = this.getDailyUsageForAccount(account);
    const remainingDailyLimit = Math.max(0, roundCurrency(policy.dailyLimit - usage.usedAmount));
    const remainingDailyCount = Math.max(0, policy.maxDailyCount - usage.usedCount);

    const duplicatePending = this.state.withdrawals.find(
      (w) =>
        w.accountId === account.accountId &&
        ['Created', 'Awaiting branch verification', 'Verified', 'Authorized'].includes(w.status) &&
        !w.tokenInvalidated
    );

    const checks: EligibilityCheckResult[] = [
      {
        ruleKey: 'account_active',
        label: '1. Account status is active',
        status: bank.status === 'Active' && account.accountStatus === 'ACTIVE' ? 'PASS' : 'FAIL',
        detail:
          bank.status !== 'Active'
            ? `Bank ${bank.tradeName} is currently suspended.`
            : `Account status is ${account.accountStatus}.`,
      },
      {
        ruleKey: 'kyc_eligible',
        label: '2. KYC eligibility confirmed (simulated)',
        status: account.kycStatus === 'VERIFIED' ? 'PASS' : 'FAIL',
        detail: `Simulated bank KYC status: ${account.kycStatus}.`,
      },
      {
        ruleKey: 'channel_permitted',
        label: '3. Account type & cardless channel permitted',
        status:
          policy.allowCrossBranch &&
          account.cardlessEnabled &&
          policy.eligibleAccountTypes.includes(account.accountType)
            ? 'PASS'
            : 'FAIL',
        detail: !policy.allowCrossBranch
          ? 'Cross-branch withdrawal channel is disabled in bank policy.'
          : !account.cardlessEnabled
          ? 'Cardless withdrawals are disabled on this account.'
          : `Account type ${account.accountType} (eligible: ${policy.eligibleAccountTypes.join(', ')}).`,
      },
      {
        ruleKey: 'sufficient_balance',
        label: '4. Preliminary balance covers amount + charges',
        status: account.availableBalance >= charges.totalDebit ? 'PASS' : 'FAIL',
        detail: `Available ₹${account.availableBalance.toLocaleString('en-IN')} vs total debit ₹${charges.totalDebit.toLocaleString('en-IN')} (preliminary check — re-verified at final authorization).`,
      },
      {
        ruleKey: 'txn_limit',
        label: '5. Within bank-configured transaction limit & increment',
        status:
          amount >= policy.minimumWithdrawalAmount &&
          amount <= policy.perTransactionLimit &&
          amount % policy.amountIncrement === 0
            ? 'PASS'
            : 'FAIL',
        detail: `Configured range ₹${policy.minimumWithdrawalAmount.toLocaleString('en-IN')}–₹${policy.perTransactionLimit.toLocaleString('en-IN')} in multiples of ₹${policy.amountIncrement}.`,
      },
      {
        ruleKey: 'daily_limit',
        label: '6. Within remaining daily cumulative limit',
        status: amount <= remainingDailyLimit ? 'PASS' : 'FAIL',
        detail: `Used today ₹${usage.usedAmount.toLocaleString('en-IN')} of ₹${policy.dailyLimit.toLocaleString('en-IN')} (remaining ₹${remainingDailyLimit.toLocaleString('en-IN')}).`,
      },
      {
        ruleKey: 'daily_count',
        label: '7. Within daily withdrawal count limit',
        status: remainingDailyCount >= 1 ? 'PASS' : 'FAIL',
        detail: `Completed today: ${usage.usedCount} of ${policy.maxDailyCount} permitted withdrawals.`,
      },
      {
        ruleKey: 'branch_active_non_home',
        label: '8. Selected visiting branch is active & non-home',
        status:
          visitingBranch.status === 'Active' &&
          visitingBranch.branchRole !== 'Home' &&
          visitingBranch.branchId !== homeBranch.branchId
            ? 'PASS'
            : 'FAIL',
        detail:
          visitingBranch.branchId === homeBranch.branchId
            ? 'Visiting branch must differ from the customer’s home branch.'
            : visitingBranch.branchRole === 'Home'
            ? `${visitingBranch.branchCode} is configured as Home-only.`
            : `${visitingBranch.branchCode} is ${visitingBranch.status} (Home branch: ${homeBranch.branchCode}).`,
      },
      {
        ruleKey: 'no_duplicate_pending',
        label: '9. No duplicate or conflicting pending request',
        status: !duplicatePending ? 'PASS' : 'FAIL',
        detail: duplicatePending
          ? `Active request ${duplicatePending.transactionRef} (${duplicatePending.status}) already exists for this account. Complete or cancel it first.`
          : 'No conflicting pending withdrawal request found.',
      },
    ];

    const eligible = checks.every((c) => c.status === 'PASS');
    return {
      eligible,
      checks,
      charges,
      remainingDailyLimit,
      remainingDailyCount,
      bank,
      account,
      homeBranch,
      visitingBranch,
    };
  }

  // ─── Stages 4 & 5: Confirm & Generate Single-Use One-Time Token ────────────
  createWithdrawalRequest(input: {
    bankId: string;
    accountId: string;
    visitingBranchId: string;
    amount: number;
    customerConfirmed: boolean;
  }): {
    withdrawal: PublicWithdrawalView;
    rawToken: string;
    qrPayload: string;
    tokenDisclaimer: string;
  } {
    if (!input.customerConfirmed) {
      throw new CardlessError(
        422,
        'CONFIRMATION_REQUIRED',
        'Customer must explicitly confirm the amount, charges, and conditions before generating a token.'
      );
    }

    const evalResult = this.evaluateEligibility(input);
    const { bank, account, homeBranch, visitingBranch, charges, checks, remainingDailyLimit } =
      evalResult;

    const now = new Date();
    const nowIso = now.toISOString();
    const requestId = `cw-${crypto.randomBytes(6).toString('hex')}`;
    const transactionRef = `SCX-${now.getTime().toString(36).toUpperCase()}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    if (!evalResult.eligible) {
      const failedLabels = checks
        .filter((c) => c.status === 'FAIL')
        .map((c) => c.detail)
        .join(' ');
      const rejectedRecord: CardlessWithdrawalRecord = {
        requestId,
        transactionRef,
        bankId: bank.bankId,
        bankName: bank.tradeName,
        accountId: account.accountId,
        customerRef: account.customerRef,
        customerDisplayName: account.customerDisplayName,
        maskedAccountNumber: account.maskedAccountNumber,
        accountType: account.accountType,
        homeBranchId: homeBranch.branchId,
        homeBranchCode: homeBranch.branchCode,
        homeBranchName: homeBranch.branchName,
        visitingBranchId: visitingBranch.branchId,
        visitingBranchCode: visitingBranch.branchCode,
        visitingBranchName: visitingBranch.branchName,
        requestedAmount: charges.requestedAmount,
        charges,
        remainingDailyLimitSnapshot: remainingDailyLimit,
        policySnapshot: {
          perTransactionLimit: bank.policy.perTransactionLimit,
          dailyLimit: bank.policy.dailyLimit,
          maxDailyCount: bank.policy.maxDailyCount,
          tokenExpiryMinutes: bank.policy.tokenExpiryMinutes,
          otpExpiryMinutes: bank.policy.otpExpiryMinutes,
          otpMaxAttempts: bank.policy.otpMaxAttempts,
          serviceChargeFlat: bank.policy.serviceChargeFlat,
          serviceChargePercent: bank.policy.serviceChargePercent,
          taxPercent: bank.policy.taxPercent,
          policyLabel: bank.policy.policyLabel,
          isSampleConfig: bank.policy.isSampleConfig,
        },
        eligibilityChecks: checks,
        tokenHash: '',
        tokenSignature: '',
        tokenPreview: 'NOT-ISSUED',
        tokenCreatedAt: nowIso,
        tokenExpiresAt: nowIso,
        tokenConsumed: false,
        tokenInvalidated: true,
        tokenInvalidatedReason: 'Eligibility checks failed prior to token issuance.',
        status: 'Rejected',
        tokenCheck: { tokenValidated: false },
        identityCheck: {
          photoIdVerified: false,
          collectorConfirmedAsHolder: false,
          photoIdOutcome: 'PENDING',
          otpSent: false,
          otpAttemptsUsed: 0,
          otpMaxAttempts: bank.policy.otpMaxAttempts,
          otpResendCount: 0,
          otpVerified: false,
          otpOutcome: 'PENDING',
          adapterMode: 'SIMULATED_MOCK',
        },
        cashCheck: {
          checked: false,
          sufficient: false,
          adapterMode: 'SIMULATED_BRANCH_CASH',
        },
        failureReason: failedLabels || 'Eligibility checks failed.',
        timeline: [],
        createdAt: nowIso,
        updatedAt: nowIso,
        adapterMode: 'SIMULATED_MOCK',
      };
      this.pushTimeline(
        rejectedRecord,
        'Eligibility Check',
        'Rejected',
        'Bank Core Adapter (Simulated)',
        `Rejected prior to token generation: ${failedLabels}`
      );
      this.state.withdrawals.unshift(rejectedRecord);
      this.appendAudit({
        eventType: 'WITHDRAWAL_ELIGIBILITY_REJECTED',
        actor: 'Bank Core Adapter (Simulated)',
        transactionRef,
        bankId: bank.bankId,
        branchId: visitingBranch.branchId,
        outcome: 'REJECTED',
        detail: `${transactionRef} rejected before token generation: ${failedLabels}`,
      });
      this.save();
      throw new CardlessError(
        422,
        'ELIGIBILITY_FAILED',
        `Withdrawal rejected: ${failedLabels}`
      );
    }

    // Generate cryptographically random opaque single-use token (never stored raw!)
    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(
      now.getTime() + bank.policy.tokenExpiryMinutes * 60_000
    ).toISOString();
    const tokenSignature = signTokenBinding({
      tokenHash,
      requestId,
      bankId: bank.bankId,
      accountId: account.accountId,
      visitingBranchId: visitingBranch.branchId,
      requestedAmount: charges.requestedAmount,
      totalDebit: charges.totalDebit,
      expiresAt,
    });
    const tokenPreview = `SCX-••••-${rawToken.slice(-4).toUpperCase()}`;

    const record: CardlessWithdrawalRecord = {
      requestId,
      transactionRef,
      bankId: bank.bankId,
      bankName: bank.tradeName,
      accountId: account.accountId,
      customerRef: account.customerRef,
      customerDisplayName: account.customerDisplayName,
      maskedAccountNumber: account.maskedAccountNumber,
      accountType: account.accountType,
      homeBranchId: homeBranch.branchId,
      homeBranchCode: homeBranch.branchCode,
      homeBranchName: homeBranch.branchName,
      visitingBranchId: visitingBranch.branchId,
      visitingBranchCode: visitingBranch.branchCode,
      visitingBranchName: visitingBranch.branchName,
      requestedAmount: charges.requestedAmount,
      charges,
      remainingDailyLimitSnapshot: remainingDailyLimit,
      policySnapshot: {
        perTransactionLimit: bank.policy.perTransactionLimit,
        dailyLimit: bank.policy.dailyLimit,
        maxDailyCount: bank.policy.maxDailyCount,
        tokenExpiryMinutes: bank.policy.tokenExpiryMinutes,
        otpExpiryMinutes: bank.policy.otpExpiryMinutes,
        otpMaxAttempts: bank.policy.otpMaxAttempts,
        serviceChargeFlat: bank.policy.serviceChargeFlat,
        serviceChargePercent: bank.policy.serviceChargePercent,
        taxPercent: bank.policy.taxPercent,
        policyLabel: bank.policy.policyLabel,
        isSampleConfig: bank.policy.isSampleConfig,
      },
      eligibilityChecks: checks,
      tokenHash,
      tokenSignature,
      tokenPreview,
      tokenCreatedAt: nowIso,
      tokenExpiresAt: expiresAt,
      tokenConsumed: false,
      tokenInvalidated: false,
      status: 'Awaiting branch verification',
      tokenCheck: { tokenValidated: false },
      identityCheck: {
        photoIdVerified: false,
        collectorConfirmedAsHolder: false,
        photoIdOutcome: 'PENDING',
        otpSent: false,
        otpAttemptsUsed: 0,
        otpMaxAttempts: bank.policy.otpMaxAttempts,
        otpResendCount: 0,
        otpVerified: false,
        otpOutcome: 'PENDING',
        adapterMode: 'SIMULATED_MOCK',
      },
      cashCheck: {
        checked: false,
        sufficient: false,
        adapterMode: 'SIMULATED_BRANCH_CASH',
      },
      timeline: [],
      createdAt: nowIso,
      updatedAt: nowIso,
      adapterMode: 'SIMULATED_MOCK',
    };

    this.pushTimeline(
      record,
      'Request Created',
      'Created',
      'Account Holder (Demo Session)',
      `Confirmed ₹${charges.requestedAmount.toLocaleString('en-IN')} (+ ₹${charges.serviceCharge + charges.taxAmount} fees/tax) at ${visitingBranch.branchCode}.`
    );
    this.pushTimeline(
      record,
      'Token Issued',
      'Awaiting branch verification',
      'Mock Token Service (SIMULATED)',
      `Single-use token ${tokenPreview} generated (valid until ${expiresAt}).`
    );

    this.state.withdrawals.unshift(record);
    this.appendAudit({
      eventType: 'REQUEST_CREATED',
      actor: 'Account Holder (Demo Session)',
      transactionRef,
      bankId: bank.bankId,
      branchId: visitingBranch.branchId,
      outcome: 'SUCCESS',
      detail: `Created withdrawal request ${transactionRef} for ₹${charges.requestedAmount.toLocaleString('en-IN')} (total debit ₹${charges.totalDebit.toLocaleString('en-IN')}) at ${visitingBranch.branchCode}.`,
    });
    this.appendAudit({
      eventType: 'TOKEN_CREATED',
      actor: 'Mock Token Service (SIMULATED)',
      transactionRef,
      bankId: bank.bankId,
      branchId: visitingBranch.branchId,
      outcome: 'SUCCESS',
      detail: `Issued hashed single-use token (${tokenPreview}) expiring ${expiresAt}. Raw token omitted from logs.`,
    });
    this.save();

    // Safe QR payload — contains ZERO full account number, OTP, or PII
    const qrPayload = JSON.stringify({
      v: 1,
      ref: transactionRef,
      tok: rawToken,
    });

    return {
      withdrawal: sanitizeWithdrawalForView(record),
      rawToken,
      qrPayload,
      tokenDisclaimer:
        'Mock POC token service — cryptographically signed single-use token bound to account, amount, bank, and branch. Not connected to a live bank HSM.',
    };
  }

  listWithdrawals(): PublicWithdrawalView[] {
    for (const w of this.state.withdrawals) this.expireIfNeeded(w);
    return this.state.withdrawals.map(sanitizeWithdrawalForView);
  }

  getWithdrawalById(requestId: string): PublicWithdrawalView {
    const rec = this.state.withdrawals.find((w) => w.requestId === requestId);
    if (!rec) throw new CardlessError(404, 'REQUEST_NOT_FOUND', 'Withdrawal request not found.');
    this.expireIfNeeded(rec);
    return sanitizeWithdrawalForView(rec);
  }

  // Customer cancels before final authorization -> invalidates token immediately
  cancelByCustomer(requestId: string, reason?: string): PublicWithdrawalView {
    const rec = this.state.withdrawals.find((w) => w.requestId === requestId);
    if (!rec) throw new CardlessError(404, 'REQUEST_NOT_FOUND', 'Withdrawal request not found.');
    this.expireIfNeeded(rec);
    if (
      rec.status === 'Authorized' ||
      rec.status === 'Completed' ||
      rec.status === 'Exception - Reconciliation Required'
    ) {
      throw new CardlessError(
        409,
        'CANNOT_CANCEL_POST_AUTH',
        'Request has already been authorized or debited and cannot be cancelled by the customer.'
      );
    }
    if (rec.status === 'Cancelled' || rec.status === 'Rejected' || rec.status === 'Expired') {
      return sanitizeWithdrawalForView(rec);
    }
    const nowIso = new Date().toISOString();
    rec.status = 'Cancelled';
    rec.tokenInvalidated = true;
    rec.tokenInvalidatedReason = 'Cancelled by customer prior to authorization.';
    rec.cancelledAt = nowIso;
    rec.cancelReason = String(reason || 'Cancelled by account holder in app.').trim();
    this.pushTimeline(
      rec,
      'Customer Cancellation',
      'Cancelled',
      'Account Holder (Demo Session)',
      `Token invalidated: ${rec.cancelReason}`
    );
    this.appendAudit({
      eventType: 'REQUEST_CANCELLED',
      actor: 'Account Holder (Demo Session)',
      transactionRef: rec.transactionRef,
      bankId: rec.bankId,
      branchId: rec.visitingBranchId,
      outcome: 'INFO',
      detail: `${rec.transactionRef} cancelled by customer; token invalidated.`,
    });
    this.save();
    return sanitizeWithdrawalForView(rec);
  }

  // ─── Stage 6: Teller Token Scan / Reference Lookup & Strict Validation ─────
  tellerLookupAndValidate(input: {
    qrOrReference: string;
    tellerBranchId: string;
    tellerRef?: string;
    overrideAmountCheck?: number;
  }): PublicWithdrawalView {
    const tellerBranch = this.state.branches.find((b) => b.branchId === input.tellerBranchId);
    if (!tellerBranch) {
      throw new CardlessError(404, 'TELLER_BRANCH_REQUIRED', 'Select the teller’s operating branch first.');
    }
    if (tellerBranch.status !== 'Active') {
      throw new CardlessError(403, 'BRANCH_SUSPENDED', `Branch ${tellerBranch.branchCode} is currently suspended.`);
    }

    const rawInput = String(input.qrOrReference || '').trim();
    if (!rawInput) {
      throw new CardlessError(422, 'MISSING_REFERENCE', 'Scan a QR code payload or enter a transaction reference.');
    }

    let lookupRef = rawInput.toUpperCase();
    let suppliedToken: string | null = null;
    if (rawInput.startsWith('{')) {
      try {
        const parsed = JSON.parse(rawInput) as { ref?: string; tok?: string };
        if (!parsed.ref || !parsed.tok) {
          throw new Error('Malformed QR payload');
        }
        lookupRef = String(parsed.ref).trim().toUpperCase();
        suppliedToken = String(parsed.tok).trim();
      } catch {
        throw new CardlessError(422, 'INVALID_QR_PAYLOAD', 'QR code payload is malformed or unreadable.');
      }
    }

    const rec = this.state.withdrawals.find((w) => w.transactionRef === lookupRef);
    if (!rec) {
      this.appendAudit({
        eventType: 'TOKEN_VALIDATION_FAILED',
        actor: input.tellerRef || `Teller @ ${tellerBranch.branchCode}`,
        branchId: tellerBranch.branchId,
        outcome: 'BLOCKED',
        detail: `Lookup failed: reference ${lookupRef} not found.`,
      });
      this.save();
      throw new CardlessError(404, 'TOKEN_NOT_FOUND', `No withdrawal request matches reference ${lookupRef}.`);
    }

    this.expireIfNeeded(rec);

    // Enforce bank & branch binding
    if (rec.bankId !== tellerBranch.bankId) {
      this.appendAudit({
        eventType: 'WRONG_BANK_BLOCKED',
        actor: input.tellerRef || `Teller @ ${tellerBranch.branchCode}`,
        transactionRef: rec.transactionRef,
        bankId: tellerBranch.bankId,
        branchId: tellerBranch.branchId,
        outcome: 'BLOCKED',
        detail: `Token ${rec.transactionRef} belongs to a different bank.`,
      });
      this.save();
      throw new CardlessError(403, 'BANK_MISMATCH', 'Token belongs to a different participating bank.');
    }

    if (rec.visitingBranchId !== tellerBranch.branchId) {
      this.appendAudit({
        eventType: 'WRONG_BRANCH_BLOCKED',
        actor: input.tellerRef || `Teller @ ${tellerBranch.branchCode}`,
        transactionRef: rec.transactionRef,
        bankId: rec.bankId,
        branchId: tellerBranch.branchId,
        outcome: 'BLOCKED',
        detail: `Blocked wrong-branch attempt: expected ${rec.visitingBranchCode}, presented at ${tellerBranch.branchCode}.`,
      });
      this.save();
      throw new CardlessError(
        403,
        'WRONG_BRANCH',
        `Branch mismatch: token is bound to ${rec.visitingBranchName} (${rec.visitingBranchCode}) and cannot be redeemed at ${tellerBranch.branchCode}.`
      );
    }

    if (input.overrideAmountCheck !== undefined && Number(input.overrideAmountCheck) !== rec.requestedAmount) {
      this.appendAudit({
        eventType: 'AMOUNT_TAMPER_BLOCKED',
        actor: input.tellerRef || `Teller @ ${tellerBranch.branchCode}`,
        transactionRef: rec.transactionRef,
        bankId: rec.bankId,
        branchId: tellerBranch.branchId,
        outcome: 'BLOCKED',
        detail: `Amount tamper rejected: bound ₹${rec.requestedAmount}, attempted ₹${input.overrideAmountCheck}.`,
      });
      this.save();
      throw new CardlessError(
        403,
        'AMOUNT_BINDING_MISMATCH',
        'Requested amount is locked to the customer-signed token and cannot be edited.'
      );
    }

    if (rec.status === 'Expired') {
      throw new CardlessError(410, 'TOKEN_EXPIRED', 'Token has expired and cannot be processed.');
    }
    if (rec.status === 'Cancelled') {
      throw new CardlessError(409, 'REQUEST_CANCELLED', 'Request was cancelled by the customer; token is invalid.');
    }
    if (rec.status === 'Rejected' || rec.status === 'Failed') {
      throw new CardlessError(409, 'REQUEST_NOT_ACTIVE', `Request status is ${rec.status} and cannot be redeemed.`);
    }
    if (rec.tokenConsumed && rec.status === 'Completed') {
      this.appendAudit({
        eventType: 'TOKEN_REPLAY_BLOCKED',
        actor: input.tellerRef || `Teller @ ${tellerBranch.branchCode}`,
        transactionRef: rec.transactionRef,
        bankId: rec.bankId,
        branchId: tellerBranch.branchId,
        outcome: 'BLOCKED',
        detail: `Blocked replay attempt on already-completed token ${rec.transactionRef}.`,
      });
      this.save();
      throw new CardlessError(409, 'TOKEN_ALREADY_USED', 'Duplicate withdrawal blocked: this single-use token has already been consumed.');
    }

    // Verify cryptographic hash + HMAC binding if QR payload was presented
    let signatureVerified = false;
    if (suppliedToken !== null) {
      const candidateHash = sha256Hex(suppliedToken);
      if (!timingSafeStrEqual(candidateHash, rec.tokenHash)) {
        this.appendAudit({
          eventType: 'TOKEN_INVALID_SIGNATURE',
          actor: input.tellerRef || `Teller @ ${tellerBranch.branchCode}`,
          transactionRef: rec.transactionRef,
          bankId: rec.bankId,
          branchId: tellerBranch.branchId,
          outcome: 'BLOCKED',
          detail: `Invalid token presented for ${rec.transactionRef}.`,
        });
        this.save();
        throw new CardlessError(401, 'TOKEN_INVALID', 'Token authenticity check failed. Do not proceed.');
      }
      const expectedSig = signTokenBinding({
        tokenHash: rec.tokenHash,
        requestId: rec.requestId,
        bankId: rec.bankId,
        accountId: rec.accountId,
        visitingBranchId: rec.visitingBranchId,
        requestedAmount: rec.requestedAmount,
        totalDebit: rec.charges.totalDebit,
        expiresAt: rec.tokenExpiresAt,
      });
      if (!timingSafeStrEqual(expectedSig, rec.tokenSignature)) {
        throw new CardlessError(401, 'TOKEN_TAMPERED', 'Token binding signature failed verification.');
      }
      signatureVerified = true;
    }

    const nowIso = new Date().toISOString();
    rec.tokenCheck = {
      tokenValidated: true,
      validationMethod: suppliedToken !== null ? 'QR_CRYPTOGRAPHIC' : 'MANUAL_REFERENCE',
      validatedAt: nowIso,
      validatedByTeller: input.tellerRef || `Teller @ ${tellerBranch.branchCode}`,
      validatedBranchId: tellerBranch.branchId,
      signatureVerified,
    };
    this.pushTimeline(
      rec,
      'Token Validated',
      rec.status,
      rec.tokenCheck.validatedByTeller!,
      suppliedToken !== null
        ? 'QR payload cryptographically validated & bound to this branch.'
        : 'Manual transaction reference validated at assigned branch.'
    );
    this.appendAudit({
      eventType: 'TOKEN_VALIDATED',
      actor: rec.tokenCheck.validatedByTeller!,
      transactionRef: rec.transactionRef,
      bankId: rec.bankId,
      branchId: tellerBranch.branchId,
      outcome: 'SUCCESS',
      detail: `Validated ${rec.transactionRef} via ${rec.tokenCheck.validationMethod}.`,
    });
    this.save();
    return sanitizeWithdrawalForView(rec);
  }

  // ─── Stage 7A: Photo ID Inspection & Collector Confirmation ────────────────
  verifyPhotoId(
    requestId: string,
    input: {
      tellerBranchId: string;
      tellerRef?: string;
      photoIdMethod: string;
      idMatched: boolean;
      collectorConfirmedAsHolder: boolean;
      note?: string;
    }
  ): PublicWithdrawalView {
    const rec = this.requireActiveTellerRequest(requestId, input.tellerBranchId);
    const nowIso = new Date().toISOString();
    const actor = input.tellerRef || `Teller @ ${rec.visitingBranchCode}`;

    if (!input.idMatched || !input.collectorConfirmedAsHolder) {
      rec.identityCheck.photoIdVerified = false;
      rec.identityCheck.collectorConfirmedAsHolder = Boolean(input.collectorConfirmedAsHolder);
      rec.identityCheck.photoIdMethod = input.photoIdMethod || 'Bank-Approved Photo ID';
      rec.identityCheck.photoIdCheckedAt = nowIso;
      rec.identityCheck.photoIdCheckedBy = actor;
      rec.identityCheck.photoIdOutcome = 'FAIL';
      rec.identityCheck.photoIdNote = String(input.note || '').trim();
      rec.status = 'Rejected';
      rec.tokenInvalidated = true;
      rec.tokenInvalidatedReason = !input.idMatched
        ? 'Photo ID verification failed.'
        : 'Person collecting cash was not confirmed as the account holder.';
      rec.failureReason = rec.tokenInvalidatedReason;
      this.pushTimeline(rec, 'Photo ID Check', 'Rejected', actor, rec.tokenInvalidatedReason);
      this.appendAudit({
        eventType: 'ID_VERIFICATION_FAILED',
        actor,
        transactionRef: rec.transactionRef,
        bankId: rec.bankId,
        branchId: rec.visitingBranchId,
        outcome: 'REJECTED',
        detail: `${rec.transactionRef} stopped: ${rec.tokenInvalidatedReason}`,
      });
      this.save();
      return sanitizeWithdrawalForView(rec);
    }

    rec.identityCheck.photoIdVerified = true;
    rec.identityCheck.collectorConfirmedAsHolder = true;
    rec.identityCheck.photoIdMethod = input.photoIdMethod || 'Bank-Approved Photo ID';
    rec.identityCheck.photoIdCheckedAt = nowIso;
    rec.identityCheck.photoIdCheckedBy = actor;
    rec.identityCheck.photoIdOutcome = 'PASS';
    rec.identityCheck.photoIdNote = String(input.note || '').trim();

    if (rec.identityCheck.otpVerified) {
      rec.status = 'Verified';
    }
    this.pushTimeline(
      rec,
      'Photo ID Check',
      rec.status,
      actor,
      `Verified photo ID (${rec.identityCheck.photoIdMethod}) and confirmed collector is account holder.`
    );
    this.appendAudit({
      eventType: 'ID_VERIFICATION_PASSED',
      actor,
      transactionRef: rec.transactionRef,
      bankId: rec.bankId,
      branchId: rec.visitingBranchId,
      outcome: 'SUCCESS',
      detail: `Photo ID passed (${rec.identityCheck.photoIdMethod}) for ${rec.transactionRef}.`,
    });
    this.save();
    return sanitizeWithdrawalForView(rec);
  }

  // ─── Stage 7B: Mock OTP Adapter (Hashed, Expiring, Attempt/Resend Limits) ──
  sendMockOtp(
    requestId: string,
    input: { tellerBranchId: string; tellerRef?: string }
  ): {
    withdrawal: PublicWithdrawalView;
    expiresAt: string;
    resendRemaining: number;
    simulatedOtpForDemoOnly: string;
    disclaimer: string;
  } {
    const rec = this.requireActiveTellerRequest(requestId, input.tellerBranchId);
    const bank = this.state.banks.find((b) => b.bankId === rec.bankId)!;
    const idState = rec.identityCheck;

    if (idState.otpOutcome === 'LOCKED') {
      throw new CardlessError(403, 'OTP_LOCKED', 'OTP verification is locked after maximum failed attempts.');
    }
    if (idState.otpResendCount >= bank.policy.otpMaxResends) {
      throw new CardlessError(429, 'OTP_RESEND_LIMIT', 'Maximum OTP resend limit reached for this request.');
    }
    if (idState.otpLastSentAt) {
      const elapsedSec = (Date.now() - Date.parse(idState.otpLastSentAt)) / 1000;
      if (elapsedSec < bank.policy.otpResendCooldownSeconds) {
        const wait = Math.ceil(bank.policy.otpResendCooldownSeconds - elapsedSec);
        throw new CardlessError(429, 'OTP_COOLDOWN', `Wait ${wait}s before requesting another OTP.`);
      }
    }

    // Cryptographically random 6-digit OTP; NEVER stored plaintext or logged!
    const rawOtp = String(crypto.randomInt(100000, 1000000));
    const now = new Date();
    const expiresAt = new Date(now.getTime() + bank.policy.otpExpiryMinutes * 60_000).toISOString();

    idState.otpSent = true;
    idState.otpHash = hashOtp(rawOtp);
    idState.otpExpiresAt = expiresAt;
    idState.otpLastSentAt = now.toISOString();
    idState.otpResendCount += 1;
    idState.otpOutcome = 'SENT';

    const actor = input.tellerRef || `Teller @ ${rec.visitingBranchCode}`;
    this.appendAudit({
      eventType: 'OTP_ISSUED_MOCK',
      actor,
      transactionRef: rec.transactionRef,
      bankId: rec.bankId,
      branchId: rec.visitingBranchId,
      outcome: 'INFO',
      detail: `Mock OTP generated (attempt ${idState.otpResendCount}/${bank.policy.otpMaxResends}, expires ${expiresAt}). Plaintext OTP omitted from logs.`,
    });
    this.save();

    return {
      withdrawal: sanitizeWithdrawalForView(rec),
      expiresAt,
      resendRemaining: Math.max(0, bank.policy.otpMaxResends - idState.otpResendCount),
      simulatedOtpForDemoOnly: rawOtp,
      disclaimer:
        'SIMULATED MOCK OTP — No SMS or email was sent. Displayed solely for local POC testing.',
    };
  }

  verifyMockOtp(
    requestId: string,
    input: { tellerBranchId: string; otpCode: string; tellerRef?: string }
  ): PublicWithdrawalView {
    const rec = this.requireActiveTellerRequest(requestId, input.tellerBranchId);
    const idState = rec.identityCheck;
    const actor = input.tellerRef || `Teller @ ${rec.visitingBranchCode}`;

    if (!idState.otpSent || !idState.otpHash || !idState.otpExpiresAt) {
      throw new CardlessError(400, 'OTP_NOT_SENT', 'Send a mock OTP before attempting verification.');
    }
    if (idState.otpOutcome === 'LOCKED') {
      throw new CardlessError(403, 'OTP_LOCKED', 'OTP verification locked after maximum failed attempts.');
    }
    if (Date.now() > Date.parse(idState.otpExpiresAt)) {
      idState.otpOutcome = 'EXPIRED';
      this.appendAudit({
        eventType: 'OTP_EXPIRED',
        actor,
        transactionRef: rec.transactionRef,
        bankId: rec.bankId,
        branchId: rec.visitingBranchId,
        outcome: 'REJECTED',
        detail: `OTP expired for ${rec.transactionRef}.`,
      });
      this.save();
      throw new CardlessError(410, 'OTP_EXPIRED', 'OTP has expired. Request a resend if permitted.');
    }

    const code = String(input.otpCode || '').trim();
    const ok = verifyOtpHash(code, idState.otpHash);
    idState.otpAttemptsUsed += 1;

    if (!ok) {
      const remaining = Math.max(0, idState.otpMaxAttempts - idState.otpAttemptsUsed);
      if (remaining === 0) {
        idState.otpOutcome = 'LOCKED';
        rec.status = 'Rejected';
        rec.tokenInvalidated = true;
        rec.tokenInvalidatedReason = 'Maximum OTP verification attempts exceeded.';
        rec.failureReason = rec.tokenInvalidatedReason;
        this.pushTimeline(rec, 'OTP Verification', 'Rejected', actor, 'OTP locked — max attempts exceeded.');
      } else {
        idState.otpOutcome = 'FAILED';
      }
      this.appendAudit({
        eventType: 'OTP_VERIFICATION_FAILED',
        actor,
        transactionRef: rec.transactionRef,
        bankId: rec.bankId,
        branchId: rec.visitingBranchId,
        outcome: 'REJECTED',
        detail: `Invalid OTP entered (${idState.otpAttemptsUsed}/${idState.otpMaxAttempts} attempts).`,
      });
      this.save();
      throw new CardlessError(
        remaining === 0 ? 403 : 400,
        remaining === 0 ? 'OTP_LOCKED' : 'OTP_INVALID',
        remaining === 0
          ? 'OTP locked after maximum attempts. Withdrawal request rejected.'
          : `Incorrect OTP. ${remaining} attempt(s) remaining.`
      );
    }

    idState.otpVerified = true;
    idState.otpVerifiedAt = new Date().toISOString();
    idState.otpOutcome = 'VERIFIED';
    idState.otpHash = undefined; // Burn OTP hash immediately upon success

    if (idState.photoIdVerified && idState.collectorConfirmedAsHolder) {
      rec.status = 'Verified';
    }
    this.pushTimeline(
      rec,
      'OTP Verification',
      rec.status,
      actor,
      'Mock OTP verified (single-use hash cleared).'
    );
    this.appendAudit({
      eventType: 'OTP_VERIFICATION_PASSED',
      actor,
      transactionRef: rec.transactionRef,
      bankId: rec.bankId,
      branchId: rec.visitingBranchId,
      outcome: 'SUCCESS',
      detail: `Mock OTP verified for ${rec.transactionRef}.`,
    });
    this.save();
    return sanitizeWithdrawalForView(rec);
  }

  // ─── Stage 8: Simulated Branch Cash Availability Check ─────────────────────
  confirmBranchCash(
    requestId: string,
    input: { tellerBranchId: string; tellerRef?: string; note?: string }
  ): PublicWithdrawalView {
    const rec = this.requireActiveTellerRequest(requestId, input.tellerBranchId);
    const branch = this.state.branches.find((b) => b.branchId === input.tellerBranchId)!;
    const actor = input.tellerRef || `Teller @ ${branch.branchCode}`;
    const nowIso = new Date().toISOString();

    const sufficient = branch.availableCashBalance >= rec.requestedAmount;
    rec.cashCheck = {
      checked: true,
      sufficient,
      checkedBranchCashSnapshot: branch.availableCashBalance,
      checkedAt: nowIso,
      checkedBy: actor,
      note: sufficient
        ? `Branch simulated cash drawer (₹${branch.availableCashBalance.toLocaleString('en-IN')}) can cover ₹${rec.requestedAmount.toLocaleString('en-IN')}.`
        : `Insufficient simulated branch cash: ₹${branch.availableCashBalance.toLocaleString('en-IN')} available vs ₹${rec.requestedAmount.toLocaleString('en-IN')} requested.`,
      adapterMode: 'SIMULATED_BRANCH_CASH',
    };

    this.pushTimeline(rec, 'Branch Cash Check', rec.status, actor, rec.cashCheck.note!);
    this.appendAudit({
      eventType: sufficient ? 'CASH_AVAILABILITY_CONFIRMED' : 'CASH_AVAILABILITY_INSUFFICIENT',
      actor,
      transactionRef: rec.transactionRef,
      bankId: rec.bankId,
      branchId: branch.branchId,
      outcome: sufficient ? 'SUCCESS' : 'BLOCKED',
      detail: rec.cashCheck.note!,
    });
    this.save();

    if (!sufficient) {
      throw new CardlessError(
        409,
        'INSUFFICIENT_BRANCH_CASH',
        rec.cashCheck.note!
      );
    }
    return sanitizeWithdrawalForView(rec);
  }

  // ─── Stage 9: Atomic Final Bank Authorization & Simulated Debit ────────────
  authorizeWithdrawal(
    requestId: string,
    input: {
      tellerBranchId: string;
      tellerRef?: string;
      idempotencyKey?: string;
      simulateAuthUnavailable?: boolean;
    }
  ): PublicWithdrawalView {
    const rec = this.state.withdrawals.find((w) => w.requestId === requestId);
    if (!rec) throw new CardlessError(404, 'REQUEST_NOT_FOUND', 'Withdrawal request not found.');
    this.expireIfNeeded(rec);

    // Idempotency: return existing authorization decision safely on retry
    if (
      input.idempotencyKey &&
      rec.authorizationIdempotencyKey === input.idempotencyKey &&
      (rec.status === 'Authorized' || rec.status === 'Completed')
    ) {
      return sanitizeWithdrawalForView(rec);
    }

    if (rec.visitingBranchId !== input.tellerBranchId) {
      throw new CardlessError(403, 'WRONG_BRANCH', 'Authorization must originate from the bound visiting branch.');
    }

    // Concurrency / double-redemption protection
    if (this.inFlightAuthLocks.has(requestId)) {
      throw new CardlessError(
        409,
        'CONCURRENT_PROCESSING',
        'Another teller session is currently authorizing this token.'
      );
    }
    if (rec.tokenConsumed || rec.status === 'Authorized' || rec.status === 'Completed') {
      this.appendAudit({
        eventType: 'DUPLICATE_AUTH_BLOCKED',
        actor: input.tellerRef || `Teller @ ${rec.visitingBranchCode}`,
        transactionRef: rec.transactionRef,
        bankId: rec.bankId,
        branchId: rec.visitingBranchId,
        outcome: 'BLOCKED',
        detail: `Duplicate authorization blocked for ${rec.transactionRef} (status=${rec.status}).`,
      });
      this.save();
      throw new CardlessError(
        409,
        'TOKEN_ALREADY_CONSUMED',
        'This withdrawal token has already been authorized or consumed.'
      );
    }

    this.inFlightAuthLocks.add(requestId);
    try {
      const actor = input.tellerRef || `Teller @ ${rec.visitingBranchCode}`;
      if (rec.status === 'Expired' || rec.status === 'Cancelled' || rec.status === 'Rejected') {
        throw new CardlessError(409, 'REQUEST_NOT_ACTIVE', `Cannot authorize request with status ${rec.status}.`);
      }
      if (!rec.tokenCheck.tokenValidated) {
        throw new CardlessError(403, 'TOKEN_NOT_VALIDATED', 'Complete Stage 6 token validation first.');
      }
      if (
        !rec.identityCheck.photoIdVerified ||
        !rec.identityCheck.collectorConfirmedAsHolder ||
        !rec.identityCheck.otpVerified
      ) {
        throw new CardlessError(
          403,
          'VERIFICATION_INCOMPLETE',
          'Both Photo ID inspection (with account-holder confirmation) and OTP verification must pass before authorization.'
        );
      }
      if (!rec.cashCheck.checked || !rec.cashCheck.sufficient) {
        throw new CardlessError(
          409,
          'CASH_CHECK_REQUIRED',
          'Confirm sufficient simulated branch cash before requesting final bank authorization.'
        );
      }

      // Simulated bank authorization outage -> fail safely with ZERO debit
      if (input.simulateAuthUnavailable) {
        rec.status = 'Failed';
        rec.failureReason =
          'Simulated bank authorization gateway unavailable. No debit was posted — safe to retry or check status.';
        this.pushTimeline(rec, 'Final Bank Authorization', 'Failed', 'Bank Auth Service (Simulated)', rec.failureReason);
        this.appendAudit({
          eventType: 'BANK_AUTH_UNAVAILABLE',
          actor: 'Bank Auth Service (Simulated)',
          transactionRef: rec.transactionRef,
          bankId: rec.bankId,
          branchId: rec.visitingBranchId,
          outcome: 'EXCEPTION',
          detail: `${rec.transactionRef} failed safely due to simulated outage (zero debit).`,
        });
        this.save();
        throw new CardlessError(503, 'AUTH_SERVICE_UNAVAILABLE', rec.failureReason);
      }

      // Final authoritative server-side re-check (never trust preliminary balance or cash!)
      const bank = this.state.banks.find((b) => b.bankId === rec.bankId);
      const account = this.state.accounts.find((a) => a.accountId === rec.accountId);
      const branch = this.state.branches.find((b) => b.branchId === rec.visitingBranchId);
      if (!bank || bank.status !== 'Active' || !account || account.accountStatus !== 'ACTIVE' || !branch || branch.status !== 'Active') {
        rec.status = 'Rejected';
        rec.tokenInvalidated = true;
        rec.failureReason = 'Bank, account, or branch became inactive before final authorization.';
        this.pushTimeline(rec, 'Final Bank Authorization', 'Rejected', 'Bank Auth Service (Simulated)', rec.failureReason);
        this.save();
        throw new CardlessError(403, 'FINAL_ELIGIBILITY_FAILED', rec.failureReason);
      }
      if (account.availableBalance < rec.charges.totalDebit) {
        rec.status = 'Rejected';
        rec.tokenInvalidated = true;
        rec.failureReason = `Insufficient balance at final authorization: ₹${account.availableBalance.toLocaleString('en-IN')} available vs ₹${rec.charges.totalDebit.toLocaleString('en-IN')} required.`;
        this.pushTimeline(rec, 'Final Bank Authorization', 'Rejected', 'Bank Auth Service (Simulated)', rec.failureReason);
        this.appendAudit({
          eventType: 'FINAL_AUTH_REJECTED_BALANCE',
          actor: 'Bank Auth Service (Simulated)',
          transactionRef: rec.transactionRef,
          bankId: rec.bankId,
          branchId: rec.visitingBranchId,
          outcome: 'REJECTED',
          detail: rec.failureReason,
        });
        this.save();
        throw new CardlessError(422, 'INSUFFICIENT_BALANCE', rec.failureReason);
      }

      const usage = this.getDailyUsageForAccount(account, rec.requestId);
      if (
        rec.requestedAmount > bank.policy.perTransactionLimit ||
        usage.usedAmount + rec.requestedAmount > bank.policy.dailyLimit ||
        usage.usedCount + 1 > bank.policy.maxDailyCount
      ) {
        rec.status = 'Rejected';
        rec.tokenInvalidated = true;
        rec.failureReason = 'Transaction or daily withdrawal limit exceeded at final authorization.';
        this.pushTimeline(rec, 'Final Bank Authorization', 'Rejected', 'Bank Auth Service (Simulated)', rec.failureReason);
        this.save();
        throw new CardlessError(422, 'LIMIT_EXCEEDED', rec.failureReason);
      }

      if (branch.availableCashBalance < rec.requestedAmount) {
        rec.status = 'Rejected';
        rec.tokenInvalidated = true;
        rec.failureReason = 'Branch simulated cash balance became insufficient before final authorization.';
        this.pushTimeline(rec, 'Final Bank Authorization', 'Rejected', 'Bank Auth Service (Simulated)', rec.failureReason);
        this.save();
        throw new CardlessError(409, 'INSUFFICIENT_BRANCH_CASH', rec.failureReason);
      }

      // ATOMIC STATE UPDATE: consume token + post simulated debit (separate from cash handover!)
      const nowIso = new Date().toISOString();
      const ledgerDebitId = `LDB-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
      account.availableBalance = roundCurrency(account.availableBalance - rec.charges.totalDebit);
      account.updatedAt = nowIso;

      rec.tokenConsumed = true;
      rec.tokenConsumedAt = nowIso;
      rec.status = 'Authorized';
      rec.authorizedAt = nowIso;
      rec.authorizedBy = actor;
      rec.authorizationIdempotencyKey = input.idempotencyKey || `idem-${crypto.randomBytes(4).toString('hex')}`;
      rec.ledgerDebit = {
        ledgerDebitId,
        accountId: account.accountId,
        amount: rec.requestedAmount,
        serviceCharge: rec.charges.serviceCharge,
        taxAmount: rec.charges.taxAmount,
        totalDebit: rec.charges.totalDebit,
        debitedAt: nowIso,
        status: 'POSTED',
      };

      this.pushTimeline(
        rec,
        'Final Bank Authorization',
        'Authorized',
        'Bank Auth Service (Simulated)',
        `Authorized and consumed single-use token. Ready for teller cash handover.`
      );
      this.pushTimeline(
        rec,
        'Simulated Ledger Debit',
        'Authorized',
        'Simulated Core Ledger',
        `Posted debit ${ledgerDebitId} for ₹${rec.charges.totalDebit.toLocaleString('en-IN')}. (Cash payout NOT yet confirmed.)`
      );
      this.appendAudit({
        eventType: 'AUTHORIZATION_APPROVED',
        actor: 'Bank Auth Service (Simulated)',
        transactionRef: rec.transactionRef,
        bankId: rec.bankId,
        branchId: rec.visitingBranchId,
        outcome: 'SUCCESS',
        detail: `${rec.transactionRef} authorized and single-use token consumed.`,
      });
      this.appendAudit({
        eventType: 'SIMULATED_DEBIT_POSTED',
        actor: 'Simulated Core Ledger',
        transactionRef: rec.transactionRef,
        bankId: rec.bankId,
        branchId: rec.visitingBranchId,
        outcome: 'SUCCESS',
        detail: `Ledger debit ${ledgerDebitId} posted for ₹${rec.charges.totalDebit.toLocaleString('en-IN')}. Awaiting cash handover confirmation.`,
      });
      this.save();
      return sanitizeWithdrawalForView(rec);
    } finally {
      this.inFlightAuthLocks.delete(requestId);
    }
  }

  // ─── Stage 10 & 11: Explicit Cash Handover Confirmation + Digital Receipt ──
  confirmCashPayment(
    requestId: string,
    input: {
      tellerBranchId: string;
      tellerRef?: string;
      simulateCashHandoverFailure?: boolean;
      exceptionNote?: string;
    }
  ): PublicWithdrawalView {
    const rec = this.state.withdrawals.find((w) => w.requestId === requestId);
    if (!rec) throw new CardlessError(404, 'REQUEST_NOT_FOUND', 'Withdrawal request not found.');
    if (rec.visitingBranchId !== input.tellerBranchId) {
      throw new CardlessError(403, 'WRONG_BRANCH', 'Cash handover must be confirmed at the bound collecting branch.');
    }
    if (rec.status === 'Completed') {
      return sanitizeWithdrawalForView(rec);
    }
    if (rec.status !== 'Authorized' || !rec.ledgerDebit) {
      throw new CardlessError(
        409,
        'NOT_AUTHORIZED',
        'Only an Authorized request with a posted debit can proceed to cash payment confirmation.'
      );
    }

    const actor = input.tellerRef || `Teller @ ${rec.visitingBranchCode}`;
    const nowIso = new Date().toISOString();

    // Exception scenario: debit succeeded, cash could NOT be handed over -> NO second debit!
    if (input.simulateCashHandoverFailure) {
      rec.status = 'Exception - Reconciliation Required';
      rec.exceptionReason =
        String(input.exceptionNote || 'Simulated cash handover failure after ledger debit.').trim();
      this.pushTimeline(
        rec,
        'Cash Handover Exception',
        'Exception - Reconciliation Required',
        actor,
        `${rec.exceptionReason} Account debit ${rec.ledgerDebit.ledgerDebitId} remains posted pending reconciliation (no duplicate debit issued).`
      );
      this.appendAudit({
        eventType: 'CASH_HANDOVER_EXCEPTION',
        actor,
        transactionRef: rec.transactionRef,
        bankId: rec.bankId,
        branchId: rec.visitingBranchId,
        outcome: 'EXCEPTION',
        detail: `${rec.transactionRef} moved to Exception - Reconciliation Required: ${rec.exceptionReason}`,
      });
      this.save();
      return sanitizeWithdrawalForView(rec);
    }

    // Deduct simulated branch cash drawer balance & generate digital receipt
    const branch = this.state.branches.find((b) => b.branchId === rec.visitingBranchId);
    if (branch) {
      branch.availableCashBalance = Math.max(
        0,
        roundCurrency(branch.availableCashBalance - rec.requestedAmount)
      );
      branch.updatedAt = nowIso;
    }

    const receiptNumber = `RCP-${nowIso.slice(0, 10).replace(/-/g, '')}-${crypto
      .randomBytes(3)
      .toString('hex')
      .toUpperCase()}`;

    rec.status = 'Completed';
    rec.cashPaidAt = nowIso;
    rec.cashPaidByTeller = actor;
    rec.receipt = {
      receiptNumber,
      transactionRef: rec.transactionRef,
      issuedAt: nowIso,
      bankName: rec.bankName,
      collectingBranchName: rec.visitingBranchName,
      collectingBranchCode: rec.visitingBranchCode,
      customerDisplayName: rec.customerDisplayName,
      maskedAccountNumber: rec.maskedAccountNumber,
      accountType: rec.accountType,
      requestedAmount: rec.requestedAmount,
      serviceCharge: rec.charges.serviceCharge,
      taxAmount: rec.charges.taxAmount,
      totalDebit: rec.charges.totalDebit,
      finalStatus: 'Completed',
      ledgerDebitId: rec.ledgerDebit.ledgerDebitId,
      cashPaidByTeller: actor,
      disclaimer:
        'SIMULATED POC RECEIPT — No real currency was dispensed or debited from a live bank account.',
    };

    this.pushTimeline(
      rec,
      'Cash Payment Confirmed',
      'Completed',
      actor,
      `Cash payout confirmed (simulated). Digital receipt ${receiptNumber} issued.`
    );
    this.appendAudit({
      eventType: 'CASH_PAYMENT_CONFIRMED',
      actor,
      transactionRef: rec.transactionRef,
      bankId: rec.bankId,
      branchId: rec.visitingBranchId,
      outcome: 'SUCCESS',
      detail: `${rec.transactionRef} completed. Receipt ${receiptNumber} issued (simulated cash handover).`,
    });
    this.save();
    return sanitizeWithdrawalForView(rec);
  }

  // ─── Reconciliation / Reversal Workflow (Post-Debit Exceptions) ────────────
  reconcileException(
    requestId: string,
    input: { action: 'REVERSE_DEBIT' | 'CONFIRM_LATE_PAYOUT'; note: string; actorRef?: string }
  ): PublicWithdrawalView {
    const rec = this.state.withdrawals.find((w) => w.requestId === requestId);
    if (!rec) throw new CardlessError(404, 'REQUEST_NOT_FOUND', 'Withdrawal request not found.');
    if (rec.status !== 'Exception - Reconciliation Required' || !rec.ledgerDebit) {
      throw new CardlessError(
        409,
        'NOT_IN_EXCEPTION',
        'Only transactions in Exception - Reconciliation Required can be reconciled.'
      );
    }
    const note = String(input.note || '').trim();
    if (note.length < 5) {
      throw new CardlessError(422, 'NOTE_REQUIRED', 'Enter a reconciliation note (at least 5 characters).');
    }
    const nowIso = new Date().toISOString();
    const actor = input.actorRef || 'Bank Reconciliation Officer (POC)';

    if (input.action === 'REVERSE_DEBIT') {
      const account = this.state.accounts.find((a) => a.accountId === rec.accountId);
      const reversalRef = `REV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      if (account && rec.ledgerDebit.status === 'POSTED') {
        account.availableBalance = roundCurrency(account.availableBalance + rec.ledgerDebit.totalDebit);
        account.updatedAt = nowIso;
      }
      rec.ledgerDebit.status = 'REVERSED';
      rec.ledgerDebit.reversedAt = nowIso;
      rec.ledgerDebit.reversalRef = reversalRef;
      rec.ledgerDebit.reversalReason = note;
      rec.status = 'Failed';
      rec.reconciledAt = nowIso;
      rec.reconciledBy = actor;
      rec.reconciliationAction = 'REVERSE_DEBIT';
      rec.reconciliationNote = note;
      this.pushTimeline(
        rec,
        'Reconciliation · Debit Reversed',
        'Failed',
        actor,
        `Simulated debit reversed (${reversalRef}) — ₹${rec.ledgerDebit.totalDebit.toLocaleString('en-IN')} restored to account.`
      );
      this.appendAudit({
        eventType: 'DEBIT_REVERSED_RECONCILIATION',
        actor,
        transactionRef: rec.transactionRef,
        bankId: rec.bankId,
        branchId: rec.visitingBranchId,
        outcome: 'INFO',
        detail: `Reversed ${rec.ledgerDebit.ledgerDebitId} via ${reversalRef}: ${note}`,
      });
    } else {
      const branch = this.state.branches.find((b) => b.branchId === rec.visitingBranchId);
      if (branch) {
        branch.availableCashBalance = Math.max(
          0,
          roundCurrency(branch.availableCashBalance - rec.requestedAmount)
        );
      }
      const receiptNumber = `RCP-${nowIso.slice(0, 10).replace(/-/g, '')}-${crypto
        .randomBytes(3)
        .toString('hex')
        .toUpperCase()}`;
      rec.status = 'Completed';
      rec.cashPaidAt = nowIso;
      rec.cashPaidByTeller = actor;
      rec.reconciledAt = nowIso;
      rec.reconciledBy = actor;
      rec.reconciliationAction = 'CONFIRM_LATE_PAYOUT';
      rec.reconciliationNote = note;
      rec.receipt = {
        receiptNumber,
        transactionRef: rec.transactionRef,
        issuedAt: nowIso,
        bankName: rec.bankName,
        collectingBranchName: rec.visitingBranchName,
        collectingBranchCode: rec.visitingBranchCode,
        customerDisplayName: rec.customerDisplayName,
        maskedAccountNumber: rec.maskedAccountNumber,
        accountType: rec.accountType,
        requestedAmount: rec.requestedAmount,
        serviceCharge: rec.charges.serviceCharge,
        taxAmount: rec.charges.taxAmount,
        totalDebit: rec.charges.totalDebit,
        finalStatus: 'Completed',
        ledgerDebitId: rec.ledgerDebit.ledgerDebitId,
        cashPaidByTeller: actor,
        disclaimer:
          'SIMULATED POC RECEIPT (Reconciled) — No real currency was dispensed or debited.',
      };
      this.pushTimeline(
        rec,
        'Reconciliation · Late Payout Confirmed',
        'Completed',
        actor,
        `Reconciled without a second debit. Receipt ${receiptNumber} issued.`
      );
      this.appendAudit({
        eventType: 'RECONCILIATION_PAYOUT_CONFIRMED',
        actor,
        transactionRef: rec.transactionRef,
        bankId: rec.bankId,
        branchId: rec.visitingBranchId,
        outcome: 'SUCCESS',
        detail: `${rec.transactionRef} reconciled and marked Completed (${note}).`,
      });
    }
    this.save();
    return sanitizeWithdrawalForView(rec);
  }

  getReceipt(requestId: string): DigitalReceipt {
    const rec = this.state.withdrawals.find((w) => w.requestId === requestId);
    if (!rec) throw new CardlessError(404, 'REQUEST_NOT_FOUND', 'Withdrawal request not found.');
    if (!rec.receipt) {
      throw new CardlessError(404, 'RECEIPT_NOT_READY', 'Digital receipt is issued only after cash payment is confirmed.');
    }
    return rec.receipt;
  }

  listAuditEvents(): CardlessAuditEvent[] {
    return this.state.auditEvents;
  }

  private requireActiveTellerRequest(requestId: string, tellerBranchId: string): CardlessWithdrawalRecord {
    const rec = this.state.withdrawals.find((w) => w.requestId === requestId);
    if (!rec) throw new CardlessError(404, 'REQUEST_NOT_FOUND', 'Withdrawal request not found.');
    this.expireIfNeeded(rec);
    if (rec.visitingBranchId !== tellerBranchId) {
      throw new CardlessError(403, 'WRONG_BRANCH', 'Request is bound to a different collecting branch.');
    }
    if (!rec.tokenCheck.tokenValidated) {
      throw new CardlessError(403, 'TOKEN_NOT_VALIDATED', 'Validate the customer’s token first.');
    }
    if (['Expired', 'Cancelled', 'Rejected', 'Completed'].includes(rec.status)) {
      throw new CardlessError(409, 'REQUEST_CLOSED', `Request is already ${rec.status}.`);
    }
    return rec;
  }
}

export const cardlessStore = new CardlessStore();
