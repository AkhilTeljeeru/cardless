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
  identityStatus: VerificationStepState;
  faceResult: 'PENDING' | 'PASS' | 'FAIL';
  livenessResult: 'PENDING' | 'PASS' | 'FAIL';
  biometricAdapterMode: 'SIMULATED_MOCK';
  biometricResult: 'PENDING' | 'PASS' | 'FAIL';
  verificationNotes?: string;
  verifiedAt?: string;
  homeBranchValidationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'UNAVAILABLE';
  homeBranchValidationMessage?: string;
  homeBranchValidatedAt?: string;
  riskChecks: RiskCheckItem[];
  riskOverall: 'PENDING' | 'PASS' | 'REVIEW' | 'FAIL';
  appliedPolicySnapshot: {
    perTransactionLimit: number;
    dailyLimit: number;
    manualReviewThreshold: number;
    maxDailyCount: number;
    policyLabel: string;
  };
  submittedToHomeBranch: boolean;
  submittedAt?: string;
  decisionByRef?: string;
  decisionReason?: string;
  decisionTimestamp?: string;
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

export interface PocOverviewPayload {
  stats: {
    totalRequests: number;
    pendingRequests: number;
    awaitingApproval: number;
    approvedRequests: number;
    completedRequests: number;
    rejectedRequests: number;
    cancelledRequests: number;
    verificationFailures: number;
    bankCount: number;
    branchCount: number;
    activeBranchCount: number;
    testCustomerCount: number;
  };
  banks: PocBank[];
  branches: PocBranch[];
  recentActivity: PocAuditEvent[];
  recentRequests: PocWithdrawalRequest[];
  latestTestRun: PocTestRunRecord | null;
  prototypeMode: true;
  disclaimer: string;
}

async function pocRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/v1/poc${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const pocClient = {
  getOverview: () => pocRequest<PocOverviewPayload>('/overview'),

  listBanks: () => pocRequest<{ banks: PocBank[] }>('/banks'),
  createBank: (payload: {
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
  }) => pocRequest<{ bank: PocBank }>('/banks', { method: 'POST', body: JSON.stringify(payload) }),
  updateBankStatus: (bankId: string, status: 'Active' | 'Suspended') =>
    pocRequest<{ bank: PocBank }>(`/banks/${encodeURIComponent(bankId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  updateBankPolicy: (
    bankId: string,
    payload: {
      perTransactionLimit: number;
      dailyLimit: number;
      manualReviewThreshold: number;
      maxDailyCount: number;
      allowCrossBranch: boolean;
      policyLabel?: string;
    }
  ) =>
    pocRequest<{ bank: PocBank }>(`/banks/${encodeURIComponent(bankId)}/policy`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  listBranches: (bankId?: string) =>
    pocRequest<{ branches: PocBranch[] }>(
      bankId ? `/branches?bankId=${encodeURIComponent(bankId)}` : '/branches'
    ),
  createBranch: (payload: {
    bankId: string;
    branchCode: string;
    branchName: string;
    city: string;
    routingCode: string;
    branchType: PocBranchType;
  }) =>
    pocRequest<{ branch: PocBranch }>('/branches', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateBranch: (
    branchId: string,
    payload: { branchType?: PocBranchType; status?: 'Active' | 'Suspended' }
  ) =>
    pocRequest<{ branch: PocBranch }>(`/branches/${encodeURIComponent(branchId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  listTestCustomers: () => pocRequest<{ customers: PocTestCustomer[] }>('/test-customers'),
  createTestCustomer: (payload: {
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
  }) =>
    pocRequest<{ customer: PocTestCustomer }>('/test-customers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  loadSyntheticFixtures: (bankId: string) =>
    pocRequest<{ created: PocTestCustomer[]; skipped: number }>('/test-customers/load-synthetic', {
      method: 'POST',
      body: JSON.stringify({ bankId }),
    }),
  deleteTestCustomer: (customerId: string) =>
    pocRequest<{ deleted: true }>(`/test-customers/${encodeURIComponent(customerId)}`, {
      method: 'DELETE',
    }),

  listWithdrawals: () => pocRequest<{ requests: PocWithdrawalRequest[] }>('/withdrawals'),
  initiateWithdrawal: (payload: {
    bankId: string;
    visitingBranchId: string;
    customerRef: string;
    amount: number;
    transactionRef?: string;
    actorRef?: string;
  }) =>
    pocRequest<{ request: PocWithdrawalRequest }>('/withdrawals', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  verifyIdentity: (
    requestId: string,
    payload: {
      scenario: 'PASS' | 'FACE_FAIL' | 'LIVENESS_FAIL' | 'BIOMETRIC_FAIL' | 'MANUAL_REVIEW';
      frameCaptured?: boolean;
      actorRef?: string;
    }
  ) =>
    pocRequest<{ request: PocWithdrawalRequest }>(
      `/withdrawals/${encodeURIComponent(requestId)}/verify-identity`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  validateHomeBranch: (requestId: string, payload?: { simulateOutage?: boolean }) =>
    pocRequest<{ request: PocWithdrawalRequest }>(
      `/withdrawals/${encodeURIComponent(requestId)}/validate-home-branch`,
      { method: 'POST', body: JSON.stringify(payload || {}) }
    ),
  runRiskChecks: (requestId: string) =>
    pocRequest<{ request: PocWithdrawalRequest }>(
      `/withdrawals/${encodeURIComponent(requestId)}/run-risk-checks`,
      { method: 'POST' }
    ),
  decideRequest: (
    requestId: string,
    payload: { decision: 'APPROVE' | 'REJECT'; reviewerRef: string; reason?: string }
  ) =>
    pocRequest<{ request: PocWithdrawalRequest }>(
      `/withdrawals/${encodeURIComponent(requestId)}/decision`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  completeRequest: (requestId: string, payload?: { actorRef?: string; note?: string }) =>
    pocRequest<{ request: PocWithdrawalRequest }>(
      `/withdrawals/${encodeURIComponent(requestId)}/complete`,
      { method: 'POST', body: JSON.stringify(payload || {}) }
    ),
  cancelRequest: (requestId: string, payload?: { actorRef?: string; reason?: string }) =>
    pocRequest<{ request: PocWithdrawalRequest }>(
      `/withdrawals/${encodeURIComponent(requestId)}/cancel`,
      { method: 'POST', body: JSON.stringify(payload || {}) }
    ),

  listAuditEvents: () => pocRequest<{ events: PocAuditEvent[] }>('/audit-events'),
  listTestRuns: () => pocRequest<{ runs: PocTestRunRecord[] }>('/test-suite/runs'),
  runTestSuite: () =>
    pocRequest<{ run: PocTestRunRecord }>('/test-suite/run', { method: 'POST' }),
  resetAll: () => pocRequest<{ cleared: true }>('/reset', { method: 'POST' }),

  // 5-Step Identity-First Workflow (matching securecross.ai.studio)
  createFiveStepSession: (payload: {
    bankId?: string;
    visitingBranchId: string;
    amount: number;
    customerClaimRef?: string;
  }) =>
    pocRequest<{ session: FiveStepSessionView }>('/sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  verifyFiveStepIdentity: (
    sessionId: string,
    payload: {
      scenario: 'VERIFIED' | 'NO_FACE' | 'MULTIPLE_FACES' | 'FACE_MISMATCH' | 'LIVENESS_FAIL' | 'BIOMETRIC_FAIL';
      frameCaptured?: boolean;
    }
  ) =>
    pocRequest<{ session: FiveStepSessionView }>(
      `/sessions/${encodeURIComponent(sessionId)}/verify-identity`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  authorizeFiveStep: (sessionId: string) =>
    pocRequest<{ session: FiveStepSessionView }>(
      `/sessions/${encodeURIComponent(sessionId)}/authorize`,
      { method: 'POST' }
    ),
  redeemFiveStep: (payload: {
    sessionId?: string;
    authorizationToken: string;
    branchId: string;
    amount: number;
  }) =>
    pocRequest<{
      redeemed: boolean;
      tokenJti: string;
      transactionRef: string;
      redeemedAt: string;
      disclaimer: string;
    }>('/sessions/redeem', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

export interface FiveStepCustomerView {
  customerRef: string;
  customerNameMasked: string;
  maskedAccountNumber: string;
  accountType: string;
  accountStatus: string;
  availableBalance: number;
  usedToday: number;
  remainingAllowance: number;
  dailyLimit: number;
  perTransactionLimit: number;
  homeBranchId: string;
  homeBranchCode: string;
  homeBranchName: string;
  isSynthetic: true;
}

export interface FiveStepSessionView {
  sessionId: string;
  bankId: string;
  bankName: string;
  visitingBranchId: string;
  visitingBranchCode: string;
  visitingBranchName: string;
  amount: number;
  customerClaimRef: string;
  nonce: string;
  step: 1 | 2 | 3 | 4 | 5;
  faceDetectionStatus: 'PENDING' | 'FACE_DETECTED' | 'NO_FACE_DETECTED' | 'MULTIPLE_FACES_DETECTED';
  faceMatchStatus: 'PENDING' | 'PASS' | 'FAIL';
  livenessStatus: 'PENDING' | 'PASS' | 'FAIL';
  additionalBiometricStatus: 'PENDING' | 'PASS' | 'FAIL';
  verificationOverall: 'PENDING' | 'VERIFIED' | 'FAILED';
  verificationMessage?: string;
  verifiedAt?: string;
  homeBranchCheckStatus: 'PENDING' | 'ELIGIBLE' | 'INELIGIBLE' | 'TIMEOUT' | 'SERVICE_DOWN';
  homeBranchCheckMessage?: string;
  homeBranchId?: string;
  homeBranchCode?: string;
  homeBranchName?: string;
  homeBranchCheckedAt?: string;
  securityRules: RiskCheckItem[];
  securityPassed: boolean;
  requestId?: string;
  transactionRef?: string;
  tokenJti?: string;
  authorizationToken?: string;
  tokenExpiresAt?: string;
  redeemed: boolean;
  redeemedAt?: string;
  customer: FiveStepCustomerView | null;
  verificationMode: 'SIMULATED_MOCK';
}
