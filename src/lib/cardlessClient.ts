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

export interface CardlessWithdrawalView {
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
  tokenPreview: string;
  tokenCreatedAt: string;
  tokenExpiresAt: string;
  tokenConsumed: boolean;
  tokenConsumedAt?: string;
  tokenInvalidated: boolean;
  tokenInvalidatedReason?: string;
  status: WithdrawalLifecycleStatus;
  tokenCheck: {
    tokenValidated: boolean;
    validationMethod?: 'QR_CRYPTOGRAPHIC' | 'MANUAL_REFERENCE';
    validatedAt?: string;
    validatedByTeller?: string;
    validatedBranchId?: string;
    signatureVerified?: boolean;
  };
  identityCheck: {
    photoIdVerified: boolean;
    photoIdMethod?: string;
    collectorConfirmedAsHolder: boolean;
    photoIdCheckedAt?: string;
    photoIdCheckedBy?: string;
    photoIdOutcome: 'PENDING' | 'PASS' | 'FAIL';
    photoIdNote?: string;
    otpSent: boolean;
    otpExpiresAt?: string;
    otpAttemptsUsed: number;
    otpMaxAttempts: number;
    otpResendCount: number;
    otpLastSentAt?: string;
    otpVerified: boolean;
    otpVerifiedAt?: string;
    otpOutcome: 'PENDING' | 'SENT' | 'VERIFIED' | 'FAILED' | 'LOCKED' | 'EXPIRED';
    adapterMode: 'SIMULATED_MOCK';
  };
  cashCheck: {
    checked: boolean;
    sufficient: boolean;
    checkedBranchCashSnapshot?: number;
    checkedAt?: string;
    checkedBy?: string;
    note?: string;
    adapterMode: 'SIMULATED_BRANCH_CASH';
  };
  authorizedAt?: string;
  authorizedBy?: string;
  ledgerDebit?: {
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
  };
  cashPaidAt?: string;
  cashPaidByTeller?: string;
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

export interface CardlessOverview {
  counts: {
    total: number;
    activeTokens: number;
    authorized: number;
    completed: number;
    rejected: number;
    expired: number;
    cancelled: number;
    exceptions: number;
    failed: number;
    totalDispensedAmount: number;
  };
  bankCount: number;
  branchCount: number;
  activeBranchCount: number;
  accountCount: number;
  prototypeMode: true;
  disclaimer: string;
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE_URL}/api/v1/cardless${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string; reasonCode?: string };
  if (!res.ok) {
    const err = new Error(body.error || `Request failed (${res.status})`) as Error & {
      reasonCode?: string;
      status?: number;
    };
    err.reasonCode = body.reasonCode;
    err.status = res.status;
    throw err;
  }
  return body;
}

export const cardlessClient = {
  getOverview: () => req<CardlessOverview>('/overview'),
  resetAll: () => req<{ cleared: true }>('/reset', { method: 'POST' }),
  loadDemoFixtures: () =>
    req<{
      bank: CardlessBank;
      homeBranch: CardlessBranch;
      visitingBranches: CardlessBranch[];
      createdAccounts: number;
    }>('/fixtures/load', { method: 'POST' }),

  listBanks: () => req<{ banks: CardlessBank[] }>('/banks'),
  createBank: (payload: {
    legalName: string;
    tradeName?: string;
    swiftBic: string;
    licenceRef?: string;
    country?: string;
    policy?: Partial<BankPolicyConfig>;
  }) => req<{ bank: CardlessBank }>('/banks', { method: 'POST', body: JSON.stringify(payload) }),
  updateBankStatus: (bankId: string, status: 'Active' | 'Suspended') =>
    req<{ bank: CardlessBank }>(`/banks/${encodeURIComponent(bankId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  updateBankPolicy: (bankId: string, policy: Partial<BankPolicyConfig>) =>
    req<{ bank: CardlessBank }>(`/banks/${encodeURIComponent(bankId)}/policy`, {
      method: 'PATCH',
      body: JSON.stringify(policy),
    }),

  listBranches: (bankId?: string) =>
    req<{ branches: CardlessBranch[] }>(
      bankId ? `/branches?bankId=${encodeURIComponent(bankId)}` : '/branches'
    ),
  createBranch: (payload: {
    bankId: string;
    branchCode: string;
    branchName: string;
    city: string;
    routingCode: string;
    branchRole: BranchRole;
    availableCashBalance: number;
  }) => req<{ branch: CardlessBranch }>('/branches', { method: 'POST', body: JSON.stringify(payload) }),
  updateBranch: (
    branchId: string,
    payload: { status?: 'Active' | 'Suspended'; branchRole?: BranchRole; availableCashBalance?: number }
  ) =>
    req<{ branch: CardlessBranch }>(`/branches/${encodeURIComponent(branchId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  listAccounts: (bankId?: string) =>
    req<{ accounts: SyntheticAccount[] }>(
      bankId ? `/accounts?bankId=${encodeURIComponent(bankId)}` : '/accounts'
    ),
  createAccount: (payload: {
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
  }) => req<{ account: SyntheticAccount }>('/accounts', { method: 'POST', body: JSON.stringify(payload) }),
  deleteAccount: (accountId: string) =>
    req<{ deleted: true }>(`/accounts/${encodeURIComponent(accountId)}`, { method: 'DELETE' }),

  checkEligibility: (payload: {
    bankId: string;
    accountId: string;
    visitingBranchId: string;
    amount: number;
  }) =>
    req<{
      eligible: boolean;
      checks: EligibilityCheckResult[];
      charges: ChargeBreakdown;
      remainingDailyLimit: number;
      remainingDailyCount: number;
      bank: CardlessBank;
      account: SyntheticAccount;
      homeBranch: CardlessBranch;
      visitingBranch: CardlessBranch;
    }>('/eligibility-check', { method: 'POST', body: JSON.stringify(payload) }),

  createWithdrawal: (payload: {
    bankId: string;
    accountId: string;
    visitingBranchId: string;
    amount: number;
    customerConfirmed: boolean;
  }) =>
    req<{
      withdrawal: CardlessWithdrawalView;
      rawToken: string;
      qrPayload: string;
      tokenDisclaimer: string;
    }>('/withdrawals', { method: 'POST', body: JSON.stringify(payload) }),

  listWithdrawals: () => req<{ withdrawals: CardlessWithdrawalView[] }>('/withdrawals'),
  cancelWithdrawal: (requestId: string, reason?: string) =>
    req<{ withdrawal: CardlessWithdrawalView }>(
      `/withdrawals/${encodeURIComponent(requestId)}/cancel`,
      { method: 'POST', body: JSON.stringify({ reason }) }
    ),

  tellerLookup: (payload: {
    qrOrReference: string;
    tellerBranchId: string;
    tellerRef?: string;
    overrideAmountCheck?: number;
  }) =>
    req<{ withdrawal: CardlessWithdrawalView }>('/teller/lookup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  verifyPhotoId: (
    requestId: string,
    payload: {
      tellerBranchId: string;
      tellerRef?: string;
      photoIdMethod: string;
      idMatched: boolean;
      collectorConfirmedAsHolder: boolean;
      note?: string;
    }
  ) =>
    req<{ withdrawal: CardlessWithdrawalView }>(
      `/teller/${encodeURIComponent(requestId)}/verify-photo-id`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  sendMockOtp: (requestId: string, payload: { tellerBranchId: string; tellerRef?: string }) =>
    req<{
      withdrawal: CardlessWithdrawalView;
      expiresAt: string;
      resendRemaining: number;
      simulatedOtpForDemoOnly: string;
      disclaimer: string;
    }>(`/teller/${encodeURIComponent(requestId)}/otp/send`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  verifyMockOtp: (
    requestId: string,
    payload: { tellerBranchId: string; otpCode: string; tellerRef?: string }
  ) =>
    req<{ withdrawal: CardlessWithdrawalView }>(
      `/teller/${encodeURIComponent(requestId)}/otp/verify`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  confirmBranchCash: (
    requestId: string,
    payload: { tellerBranchId: string; tellerRef?: string; note?: string }
  ) =>
    req<{ withdrawal: CardlessWithdrawalView }>(
      `/teller/${encodeURIComponent(requestId)}/confirm-cash`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  authorizeWithdrawal: (
    requestId: string,
    payload: {
      tellerBranchId: string;
      tellerRef?: string;
      idempotencyKey?: string;
      simulateAuthUnavailable?: boolean;
    }
  ) =>
    req<{ withdrawal: CardlessWithdrawalView }>(
      `/teller/${encodeURIComponent(requestId)}/authorize`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  confirmCashPayment: (
    requestId: string,
    payload: {
      tellerBranchId: string;
      tellerRef?: string;
      simulateCashHandoverFailure?: boolean;
      exceptionNote?: string;
    }
  ) =>
    req<{ withdrawal: CardlessWithdrawalView }>(
      `/teller/${encodeURIComponent(requestId)}/confirm-payment`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  reconcileException: (
    requestId: string,
    payload: { action: 'REVERSE_DEBIT' | 'CONFIRM_LATE_PAYOUT'; note: string; actorRef?: string }
  ) =>
    req<{ withdrawal: CardlessWithdrawalView }>(
      `/reconcile/${encodeURIComponent(requestId)}`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  listAuditEvents: () => req<{ events: CardlessAuditEvent[] }>('/audit-events'),
};
