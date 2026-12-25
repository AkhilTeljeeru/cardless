import crypto from 'node:crypto';
import {
  PocError,
  pocStore,
  type PocTestCustomer,
  type PocWithdrawalRequest,
  type RiskCheckItem,
} from './pocStore.ts';

const TOKEN_SECRET =
  process.env['SECURECROSS_TOKEN_SIGNING_KEY'] && process.env['SECURECROSS_TOKEN_SIGNING_KEY'].length >= 16
    ? process.env['SECURECROSS_TOKEN_SIGNING_KEY']
    : crypto.randomBytes(32).toString('hex');

export type IdentityFirstScenario =
  | 'VERIFIED'
  | 'NO_FACE'
  | 'MULTIPLE_FACES'
  | 'FACE_MISMATCH'
  | 'LIVENESS_FAIL'
  | 'BIOMETRIC_FAIL';

interface SignedClaims {
  jti: string;
  requestId: string;
  transactionRef: string;
  bankId: string;
  branchId: string;
  amount: number;
  iat: number;
  exp: number;
}

export interface FiveStepSession {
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
  // Step 2: 4-panel identity-first verification
  faceDetectionStatus: 'PENDING' | 'FACE_DETECTED' | 'NO_FACE_DETECTED' | 'MULTIPLE_FACES_DETECTED';
  faceMatchStatus: 'PENDING' | 'PASS' | 'FAIL';
  livenessStatus: 'PENDING' | 'PASS' | 'FAIL';
  additionalBiometricStatus: 'PENDING' | 'PASS' | 'FAIL';
  verificationOverall: 'PENDING' | 'VERIFIED' | 'FAILED';
  verificationMessage?: string;
  verifiedAt?: string;
  matchedCustomerId?: string;
  // Step 3: Home-branch check
  homeBranchCheckStatus: 'PENDING' | 'ELIGIBLE' | 'INELIGIBLE' | 'TIMEOUT' | 'SERVICE_DOWN';
  homeBranchCheckMessage?: string;
  homeBranchId?: string;
  homeBranchCode?: string;
  homeBranchName?: string;
  homeBranchCheckedAt?: string;
  // Step 4: Security gate & signed token
  securityRules: RiskCheckItem[];
  securityPassed: boolean;
  requestId?: string;
  transactionRef?: string;
  tokenJti?: string;
  authorizationToken?: string;
  tokenExpiresAt?: string;
  // Step 5: Redemption
  redeemed: boolean;
  redeemedAt?: string;
  createdAt: string;
  expiresAt: number;
}

const sessions = new Map<string, FiveStepSession>();
const redeemedJtis = new Set<string>();

function b64u(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function fromB64u(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function signToken(claims: SignedClaims): string {
  const header = b64u(JSON.stringify({ alg: 'HS256', typ: 'SCX-AUTH' }));
  const payload = b64u(JSON.stringify(claims));
  const data = `${header}.${payload}`;
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token: string): { valid: boolean; claims?: SignedClaims; reason?: string } {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return { valid: false, reason: 'MALFORMED_TOKEN' };
  const [header, payload, sig] = parts;
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(`${header}.${payload}`).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, reason: 'INVALID_SIGNATURE' };
  }
  try {
    const claims = JSON.parse(fromB64u(payload)) as SignedClaims;
    if (claims.exp < Math.floor(Date.now() / 1000)) {
      return { valid: false, reason: 'TOKEN_EXPIRED' };
    }
    return { valid: true, claims };
  } catch {
    return { valid: false, reason: 'INVALID_PAYLOAD' };
  }
}

function maskName(fullName: string): string {
  const clean = fullName.replace(/\s*\(Synthetic\)\s*/gi, '').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Verified Customer';
  return parts
    .map((p) => (p.length <= 2 ? `${p[0]}*` : `${p.slice(0, 2)}${'*'.repeat(Math.min(p.length - 2, 4))}`))
    .join(' ');
}

function getActiveSession(sessionId: string): FiveStepSession {
  const session = sessions.get(sessionId);
  if (!session) throw new PocError(404, 'SESSION_NOT_FOUND', 'Verification session not found. Start at Step 1.');
  if (Date.now() > session.expiresAt) {
    throw new PocError(410, 'SESSION_EXPIRED', 'Verification session expired. Please start a new withdrawal.');
  }
  return session;
}

function buildPublicCustomerSummary(session: FiveStepSession) {
  if (session.verificationOverall !== 'VERIFIED' || !session.matchedCustomerId) return null;
  const cust = pocStore.listTestCustomers().find((c) => c.customerId === session.matchedCustomerId);
  if (!cust) return null;
  const homeBr = pocStore.listBranches().find((b) => b.branchId === cust.homeBranchId);
  const stats = pocStore.getCustomerDailyStats(cust.customerId);
  const bank = pocStore.listBanks().find((b) => b.bankId === cust.bankId);
  const dailyLimit = bank?.withdrawalPolicy.dailyLimit ?? 0;
  return {
    customerRef: cust.customerRef,
    customerNameMasked: maskName(cust.fullName),
    maskedAccountNumber: cust.maskedAccountNumber,
    accountType: cust.accountType,
    accountStatus: cust.accountStatus,
    availableBalance: cust.availableBalance,
    usedToday: stats.usedToday,
    remainingAllowance: Math.max(0, dailyLimit - stats.usedToday),
    dailyLimit,
    perTransactionLimit: bank?.withdrawalPolicy.perTransactionLimit ?? 0,
    homeBranchId: cust.homeBranchId,
    homeBranchCode: homeBr?.branchCode || 'HOME',
    homeBranchName: homeBr?.branchName || 'Registered Home Branch',
    isSynthetic: true,
  };
}

function toSessionResponse(session: FiveStepSession) {
  return {
    sessionId: session.sessionId,
    bankId: session.bankId,
    bankName: session.bankName,
    visitingBranchId: session.visitingBranchId,
    visitingBranchCode: session.visitingBranchCode,
    visitingBranchName: session.visitingBranchName,
    amount: session.amount,
    customerClaimRef: session.customerClaimRef,
    nonce: session.nonce,
    step: session.step,
    faceDetectionStatus: session.faceDetectionStatus,
    faceMatchStatus: session.faceMatchStatus,
    livenessStatus: session.livenessStatus,
    additionalBiometricStatus: session.additionalBiometricStatus,
    verificationOverall: session.verificationOverall,
    verificationMessage: session.verificationMessage,
    verifiedAt: session.verifiedAt,
    homeBranchCheckStatus: session.homeBranchCheckStatus,
    homeBranchCheckMessage: session.homeBranchCheckMessage,
    homeBranchId: session.homeBranchId,
    homeBranchCode: session.homeBranchCode,
    homeBranchName: session.homeBranchName,
    homeBranchCheckedAt: session.homeBranchCheckedAt,
    securityRules: session.securityRules,
    securityPassed: session.securityPassed,
    requestId: session.requestId,
    transactionRef: session.transactionRef,
    tokenJti: session.tokenJti,
    authorizationToken: session.authorizationToken,
    tokenExpiresAt: session.tokenExpiresAt,
    redeemed: session.redeemed,
    redeemedAt: session.redeemedAt,
    // Privacy Guard: customer details are ONLY revealed after Step 2 verification succeeds
    customer: buildPublicCustomerSummary(session),
    verificationMode: 'SIMULATED_MOCK' as const,
  };
}

/**
 * Step 1: Visiting Branch & Amount -> Create short-lived Identity-First session
 */
export function createFiveStepSession(input: {
  bankId?: string;
  visitingBranchId: string;
  amount: number;
  customerClaimRef?: string;
}) {
  const branches = pocStore.listBranches();
  const branch = branches.find((b) => b.branchId === input.visitingBranchId);
  if (!branch) {
    throw new PocError(404, 'BRANCH_NOT_FOUND', 'Select an active visiting branch.');
  }
  if (branch.status !== 'Active') {
    throw new PocError(403, 'BRANCH_SUSPENDED', `Branch ${branch.branchCode} is suspended.`);
  }
  if (branch.branchType === 'Home') {
    throw new PocError(422, 'BRANCH_NOT_VISITING_ELIGIBLE', 'This branch is Home-only and cannot initiate a visiting withdrawal.');
  }
  const bank = pocStore.listBanks().find((b) => b.bankId === (input.bankId || branch.bankId));
  if (!bank || bank.status !== 'Active') {
    throw new PocError(403, 'BANK_UNAVAILABLE', 'Participating bank is missing or suspended.');
  }
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new PocError(422, 'INVALID_AMOUNT', 'Enter a withdrawal amount greater than ₹0.');
  }

  const now = Date.now();
  const session: FiveStepSession = {
    sessionId: `vs-${crypto.randomBytes(6).toString('hex')}`,
    bankId: bank.bankId,
    bankName: bank.tradeName,
    visitingBranchId: branch.branchId,
    visitingBranchCode: branch.branchCode,
    visitingBranchName: branch.branchName,
    amount,
    customerClaimRef: String(input.customerClaimRef || '').trim().toUpperCase(),
    nonce: crypto.randomBytes(8).toString('hex'),
    step: 2,
    faceDetectionStatus: 'PENDING',
    faceMatchStatus: 'PENDING',
    livenessStatus: 'PENDING',
    additionalBiometricStatus: 'PENDING',
    verificationOverall: 'PENDING',
    homeBranchCheckStatus: 'PENDING',
    securityRules: [],
    securityPassed: false,
    redeemed: false,
    createdAt: new Date(now).toISOString(),
    expiresAt: now + 10 * 60_000,
  };
  sessions.set(session.sessionId, session);

  pocStore.appendAuditEvent({
    eventType: 'SESSION_CREATED',
    actorRef: 'Visiting Branch Officer',
    bankId: bank.bankId,
    branchId: branch.branchId,
    outcome: 'INFO',
    detail: `Started Identity-First session ${session.sessionId} for ₹${amount.toLocaleString('en-IN')} at ${branch.branchCode}.`,
  });

  return toSessionResponse(session);
}

/**
 * Step 2: Combined 4-Panel Identity-First Verification (SIMULATED_MOCK)
 */
export function evaluateFiveStepIdentity(
  sessionId: string,
  input: {
    scenario: IdentityFirstScenario;
    frameCaptured?: boolean;
  }
) {
  const session = getActiveSession(sessionId);
  const scenario = input.scenario || 'VERIFIED';
  const now = new Date().toISOString();
  session.verifiedAt = now;

  if (scenario === 'NO_FACE') {
    session.faceDetectionStatus = 'NO_FACE_DETECTED';
    session.faceMatchStatus = 'FAIL';
    session.livenessStatus = 'FAIL';
    session.additionalBiometricStatus = 'FAIL';
    session.verificationOverall = 'FAILED';
    session.matchedCustomerId = undefined;
    session.verificationMessage = 'Face not detected in frame. Ensure the customer is centered in the camera viewport.';
  } else if (scenario === 'MULTIPLE_FACES') {
    session.faceDetectionStatus = 'MULTIPLE_FACES_DETECTED';
    session.faceMatchStatus = 'FAIL';
    session.livenessStatus = 'FAIL';
    session.additionalBiometricStatus = 'FAIL';
    session.verificationOverall = 'FAILED';
    session.matchedCustomerId = undefined;
    session.verificationMessage = 'Multiple faces detected. Only one customer may stand before the terminal camera.';
  } else if (scenario === 'FACE_MISMATCH') {
    session.faceDetectionStatus = 'FACE_DETECTED';
    session.faceMatchStatus = 'FAIL';
    session.livenessStatus = 'PASS';
    session.additionalBiometricStatus = 'PASS';
    session.verificationOverall = 'FAILED';
    session.matchedCustomerId = undefined;
    session.verificationMessage = 'Simulated face match failed against enrolled reference. Withdrawal blocked.';
  } else if (scenario === 'LIVENESS_FAIL') {
    session.faceDetectionStatus = 'FACE_DETECTED';
    session.faceMatchStatus = 'PASS';
    session.livenessStatus = 'FAIL';
    session.additionalBiometricStatus = 'PASS';
    session.verificationOverall = 'FAILED';
    session.matchedCustomerId = undefined;
    session.verificationMessage = 'Simulated anti-spoofing liveness check failed. Possible presentation attack blocked.';
  } else if (scenario === 'BIOMETRIC_FAIL') {
    session.faceDetectionStatus = 'FACE_DETECTED';
    session.faceMatchStatus = 'PASS';
    session.livenessStatus = 'PASS';
    session.additionalBiometricStatus = 'FAIL';
    session.verificationOverall = 'FAILED';
    session.matchedCustomerId = undefined;
    session.verificationMessage = 'Simulated secondary biometric adapter failed. Withdrawal blocked.';
  } else {
    // Attempt customer lookup strictly after simulated 4-panel verification passes
    const customers = pocStore.listTestCustomers().filter((c) => c.bankId === session.bankId);
    let matched: PocTestCustomer | undefined;
    if (session.customerClaimRef) {
      matched = customers.find((c) => c.customerRef === session.customerClaimRef);
      if (!matched) {
        session.faceDetectionStatus = 'FACE_DETECTED';
        session.faceMatchStatus = 'FAIL';
        session.livenessStatus = 'PASS';
        session.additionalBiometricStatus = 'PASS';
        session.verificationOverall = 'FAILED';
        session.matchedCustomerId = undefined;
        session.verificationMessage = `No customer record matched reference "${session.customerClaimRef}" for ${session.bankName}.`;
        pocStore.appendAuditEvent({
          eventType: 'UNKNOWN_CUSTOMER_BLOCKED',
          actorRef: 'SIMULATED_MOCK Adapter',
          bankId: session.bankId,
          branchId: session.visitingBranchId,
          outcome: 'REJECTED',
          detail: session.verificationMessage,
        });
        return toSessionResponse(session);
      }
    } else {
      // Identity-First lookup selects a customer whose home branch differs from the visiting branch if available
      matched =
        customers.find((c) => c.homeBranchId !== session.visitingBranchId && c.accountStatus === 'ACTIVE') ||
        customers[0];
      if (!matched) {
        session.faceDetectionStatus = 'FACE_DETECTED';
        session.faceMatchStatus = 'FAIL';
        session.livenessStatus = 'PASS';
        session.additionalBiometricStatus = 'PASS';
        session.verificationOverall = 'FAILED';
        session.matchedCustomerId = undefined;
        session.verificationMessage = `No synthetic test customer records exist for ${session.bankName}. Add or load synthetic test customers in Banks Directory first.`;
        pocStore.appendAuditEvent({
          eventType: 'NO_CUSTOMER_RECORD_FOUND',
          actorRef: 'SIMULATED_MOCK Adapter',
          bankId: session.bankId,
          branchId: session.visitingBranchId,
          outcome: 'REJECTED',
          detail: session.verificationMessage,
        });
        return toSessionResponse(session);
      }
    }

    session.faceDetectionStatus = 'FACE_DETECTED';
    session.faceMatchStatus = 'PASS';
    session.livenessStatus = 'PASS';
    session.additionalBiometricStatus = 'PASS';
    session.verificationOverall = 'VERIFIED';
    session.matchedCustomerId = matched.customerId;
    session.step = 3;
    session.verificationMessage = input.frameCaptured
      ? 'Camera frame captured. Simulated 4-panel identity verification passed (SIMULATED_MOCK — not real biometric inference).'
      : 'Simulated 4-panel identity verification passed (SIMULATED_MOCK — not real biometric inference).';
  }

  pocStore.appendAuditEvent({
    eventType:
      session.verificationOverall === 'VERIFIED'
        ? 'IDENTITY_VERIFICATION_PASSED'
        : 'IDENTITY_VERIFICATION_FAILED',
    actorRef: 'SIMULATED_MOCK Adapter',
    bankId: session.bankId,
    branchId: session.visitingBranchId,
    outcome: session.verificationOverall === 'VERIFIED' ? 'SUCCESS' : 'REJECTED',
    detail: `Session ${session.sessionId} (${scenario}): ${session.verificationMessage}`,
  });

  return toSessionResponse(session);
}

/**
 * Step 3: Home-Branch Check with Fault Injection (Fail Closed on Timeout / Service Down)
 */
export function runFiveStepHomeBranchCheck(
  sessionId: string,
  input?: { simulateTimeout?: boolean; simulateDown?: boolean }
) {
  const session = getActiveSession(sessionId);
  if (session.verificationOverall !== 'VERIFIED' || !session.matchedCustomerId) {
    throw new PocError(
      403,
      'VERIFICATION_REQUIRED',
      'Complete Step 2 Identity-First Verification successfully before running the Home-Branch Check.'
    );
  }
  const now = new Date().toISOString();
  session.homeBranchCheckedAt = now;

  if (input?.simulateTimeout) {
    session.homeBranchCheckStatus = 'TIMEOUT';
    session.homeBranchCheckMessage =
      'Home-branch verification gateway timed out (simulated). Failing closed — no withdrawal authorized.';
    pocStore.appendAuditEvent({
      eventType: 'HOME_BRANCH_TIMEOUT',
      actorRef: 'Simulated Home-Branch Switch',
      bankId: session.bankId,
      branchId: session.visitingBranchId,
      outcome: 'BLOCKED',
      detail: `Session ${session.sessionId}: ${session.homeBranchCheckMessage}`,
    });
    return { status: 504, session: toSessionResponse(session) };
  }

  if (input?.simulateDown) {
    session.homeBranchCheckStatus = 'SERVICE_DOWN';
    session.homeBranchCheckMessage =
      'Home-branch authentication service unavailable (simulated outage). Failing closed.';
    pocStore.appendAuditEvent({
      eventType: 'HOME_BRANCH_SERVICE_DOWN',
      actorRef: 'Simulated Home-Branch Switch',
      bankId: session.bankId,
      branchId: session.visitingBranchId,
      outcome: 'BLOCKED',
      detail: `Session ${session.sessionId}: ${session.homeBranchCheckMessage}`,
    });
    return { status: 503, session: toSessionResponse(session) };
  }

  const cust = pocStore.listTestCustomers().find((c) => c.customerId === session.matchedCustomerId);
  if (!cust) {
    session.homeBranchCheckStatus = 'INELIGIBLE';
    session.homeBranchCheckMessage = 'Customer record no longer exists at home branch.';
    return { status: 404, session: toSessionResponse(session) };
  }
  const homeBr = pocStore.listBranches().find((b) => b.branchId === cust.homeBranchId);
  session.homeBranchId = cust.homeBranchId;
  session.homeBranchCode = homeBr?.branchCode || 'HOME';
  session.homeBranchName = homeBr?.branchName || 'Registered Home Branch';

  if (cust.homeBranchId === session.visitingBranchId) {
    session.homeBranchCheckStatus = 'INELIGIBLE';
    session.homeBranchCheckMessage =
      'Visiting branch matches the customer’s registered home branch. Cross-branch withdrawal requires a non-home branch.';
    pocStore.appendAuditEvent({
      eventType: 'SAME_BRANCH_BLOCKED',
      actorRef: 'Simulated Home-Branch Switch',
      bankId: session.bankId,
      branchId: session.visitingBranchId,
      outcome: 'REJECTED',
      detail: `Session ${session.sessionId}: ${session.homeBranchCheckMessage}`,
    });
    return { status: 400, session: toSessionResponse(session) };
  }

  if (cust.accountStatus !== 'ACTIVE') {
    session.homeBranchCheckStatus = 'INELIGIBLE';
    session.homeBranchCheckMessage = `Home-branch account status is ${cust.accountStatus}. Account is ineligible for withdrawal.`;
    pocStore.appendAuditEvent({
      eventType: 'ACCOUNT_INELIGIBLE',
      actorRef: 'Simulated Home-Branch Switch',
      bankId: session.bankId,
      branchId: cust.homeBranchId,
      outcome: 'REJECTED',
      detail: `Session ${session.sessionId}: ${session.homeBranchCheckMessage}`,
    });
    return { status: 403, session: toSessionResponse(session) };
  }

  session.homeBranchCheckStatus = 'ELIGIBLE';
  session.homeBranchCheckMessage = `Simulated home-branch check confirmed ${cust.maskedAccountNumber} at ${session.homeBranchName} (${session.homeBranchCode}).`;
  session.step = 4;

  pocStore.appendAuditEvent({
    eventType: 'HOME_BRANCH_CONFIRMED',
    actorRef: 'Simulated Home-Branch Switch',
    bankId: session.bankId,
    branchId: cust.homeBranchId,
    outcome: 'SUCCESS',
    detail: `Session ${session.sessionId}: confirmed ${cust.maskedAccountNumber} eligible for cross-branch withdrawal.`,
  });
  return { status: 200, session: toSessionResponse(session) };
}

/**
 * Step 4: 6-Rule Security Gate -> Record Transaction & Sign Short-Lived HMAC-SHA256 Token
 */
export function authorizeFiveStepWithdrawal(sessionId: string) {
  const session = getActiveSession(sessionId);
  if (session.verificationOverall !== 'VERIFIED' || session.homeBranchCheckStatus !== 'ELIGIBLE' || !session.matchedCustomerId) {
    throw new PocError(
      403,
      'PREREQUISITES_INCOMPLETE',
      'Both Step 2 Identity Verification and Step 3 Home-Branch Check must pass before authorization.'
    );
  }
  if (session.authorizationToken && session.requestId) {
    return toSessionResponse(session);
  }

  const bank = pocStore.listBanks().find((b) => b.bankId === session.bankId);
  const visitingBr = pocStore.listBranches().find((b) => b.branchId === session.visitingBranchId);
  const homeBr = pocStore.listBranches().find((b) => b.branchId === session.homeBranchId);
  const cust = pocStore.listTestCustomers().find((c) => c.customerId === session.matchedCustomerId);
  if (!bank || !visitingBr || !homeBr || !cust) {
    throw new PocError(409, 'REFERENCE_MISSING', 'Associated bank, branch, or customer record was removed.');
  }

  const policy = bank.withdrawalPolicy;
  const stats = pocStore.getCustomerDailyStats(cust.customerId);
  const projectedDaily = stats.usedToday + session.amount;
  const projectedCount = stats.countToday + 1;

  const rules: RiskCheckItem[] = [
    {
      checkKey: 'acc_status',
      label: '1. Customer Account Eligibility Status',
      status: cust.accountStatus === 'ACTIVE' ? 'PASS' : 'FAIL',
      detail: `Account status is ${cust.accountStatus} in simulated core banking records.`,
    },
    {
      checkKey: 'bio_verification',
      label: '2. Multi-Modal Identity Verification (SIMULATED_MOCK)',
      status: session.verificationOverall === 'VERIFIED' ? 'PASS' : 'FAIL',
      detail: 'Face detection, face match, liveness check, and secondary biometric adapter all returned PASS (simulated).',
    },
    {
      checkKey: 'ledger_balance',
      label: '3. Available Ledger Balance',
      status: cust.availableBalance >= session.amount ? 'PASS' : 'FAIL',
      detail: `Available ₹${cust.availableBalance.toLocaleString('en-IN')} vs requested ₹${session.amount.toLocaleString('en-IN')} (simulated).`,
    },
    {
      checkKey: 'daily_allowance',
      label: `4. Bank Daily & Per-Txn Allowance (₹${policy.dailyLimit.toLocaleString('en-IN')} daily / ₹${policy.perTransactionLimit.toLocaleString('en-IN')} txn)`,
      status:
        session.amount <= policy.perTransactionLimit &&
        projectedDaily <= policy.dailyLimit &&
        projectedCount <= policy.maxDailyCount
          ? 'PASS'
          : 'FAIL',
      detail: `Used today: ₹${stats.usedToday.toLocaleString('en-IN')} · Projected: ₹${projectedDaily.toLocaleString('en-IN')} (${projectedCount}/${policy.maxDailyCount} txns).`,
      configuredLimit: policy.dailyLimit,
    },
    {
      checkKey: 'jurisdiction',
      label: '5. Cross-Branch Jurisdiction & Channel Policy',
      status:
        policy.allowCrossBranch &&
        visitingBr.status === 'Active' &&
        homeBr.status === 'Active' &&
        visitingBr.branchId !== homeBr.branchId
          ? 'PASS'
          : 'FAIL',
      detail: `Visiting ${visitingBr.branchCode} (${visitingBr.status}) ≠ Home ${homeBr.branchCode} (${homeBr.status}).`,
    },
    {
      checkKey: 'anti_replay',
      label: '6. Anti-Replay Nonce & Freshness Protection',
      status: Date.now() <= session.expiresAt ? 'PASS' : 'FAIL',
      detail: `Session nonce ${session.nonce} verified fresh; single-use HMAC-SHA256 JTI ready.`,
    },
  ];

  session.securityRules = rules;
  const anyFail = rules.some((r) => r.status === 'FAIL');
  const nowIso = new Date().toISOString();
  const requestId = `wreq-${crypto.randomBytes(6).toString('hex')}`;
  const transactionRef = `SCX-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  if (anyFail) {
    session.securityPassed = false;
    const failedNames = rules.filter((r) => r.status === 'FAIL').map((r) => r.label).join('; ');
    const record: PocWithdrawalRequest = {
      requestId,
      transactionRef,
      bankId: bank.bankId,
      bankName: bank.tradeName,
      visitingBranchId: visitingBr.branchId,
      visitingBranchCode: visitingBr.branchCode,
      visitingBranchName: visitingBr.branchName,
      homeBranchId: homeBr.branchId,
      homeBranchCode: homeBr.branchCode,
      homeBranchName: homeBr.branchName,
      customerRefInput: cust.customerRef,
      customerId: cust.customerId,
      customerNameMasked: maskName(cust.fullName),
      maskedAccountNumber: cust.maskedAccountNumber,
      accountType: cust.accountType,
      accountStatus: cust.accountStatus,
      amount: session.amount,
      status: 'Rejected',
      identityStatus: 'Verified',
      faceResult: 'PASS',
      livenessResult: 'PASS',
      biometricAdapterMode: 'SIMULATED_MOCK',
      biometricResult: 'PASS',
      homeBranchValidationStatus: 'VERIFIED',
      riskChecks: rules,
      riskOverall: 'FAIL',
      appliedPolicySnapshot: {
        perTransactionLimit: policy.perTransactionLimit,
        dailyLimit: policy.dailyLimit,
        manualReviewThreshold: policy.manualReviewThreshold,
        maxDailyCount: policy.maxDailyCount,
        policyLabel: policy.policyLabel,
      },
      submittedToHomeBranch: false,
      disbursementMode: 'SIMULATED_ONLY',
      failureReason: `Security gate rejected: ${failedNames}.`,
      timeline: [
        {
          eventId: `tl-${crypto.randomBytes(4).toString('hex')}`,
          stage: 'Step 4 · Security Gate',
          status: 'Rejected',
          actor: 'Security Gate Engine',
          summary: `Blocked: ${failedNames}.`,
          timestamp: nowIso,
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    pocStore.saveWithdrawalRecord(record);
    pocStore.appendAuditEvent({
      eventType: 'SECURITY_GATE_REJECTED',
      actorRef: 'Security Gate Engine',
      transactionRef,
      bankId: bank.bankId,
      branchId: visitingBr.branchId,
      outcome: 'REJECTED',
      detail: `${transactionRef} blocked at Security Gate: ${failedNames}.`,
    });
    return toSessionResponse(session);
  }

  // All 6 rules passed: sign short-lived HMAC-SHA256 authorization token (3 min TTL)
  const nowSec = Math.floor(Date.now() / 1000);
  const jti = `jti-${crypto.randomBytes(8).toString('hex')}`;
  const claims: SignedClaims = {
    jti,
    requestId,
    transactionRef,
    bankId: bank.bankId,
    branchId: visitingBr.branchId,
    amount: session.amount,
    iat: nowSec,
    exp: nowSec + 180,
  };
  const token = signToken(claims);

  session.securityPassed = true;
  session.requestId = requestId;
  session.transactionRef = transactionRef;
  session.tokenJti = jti;
  session.authorizationToken = token;
  session.tokenExpiresAt = new Date(claims.exp * 1000).toISOString();
  session.step = 5;

  const record: PocWithdrawalRequest = {
    requestId,
    transactionRef,
    bankId: bank.bankId,
    bankName: bank.tradeName,
    visitingBranchId: visitingBr.branchId,
    visitingBranchCode: visitingBr.branchCode,
    visitingBranchName: visitingBr.branchName,
    homeBranchId: homeBr.branchId,
    homeBranchCode: homeBr.branchCode,
    homeBranchName: homeBr.branchName,
    customerRefInput: cust.customerRef,
    customerId: cust.customerId,
    customerNameMasked: maskName(cust.fullName),
    maskedAccountNumber: cust.maskedAccountNumber,
    accountType: cust.accountType,
    accountStatus: cust.accountStatus,
    amount: session.amount,
    status: 'Approved',
    identityStatus: 'Verified',
    faceResult: 'PASS',
    livenessResult: 'PASS',
    biometricAdapterMode: 'SIMULATED_MOCK',
    biometricResult: 'PASS',
    homeBranchValidationStatus: 'VERIFIED',
    riskChecks: rules,
    riskOverall: 'PASS',
    appliedPolicySnapshot: {
      perTransactionLimit: policy.perTransactionLimit,
      dailyLimit: policy.dailyLimit,
      manualReviewThreshold: policy.manualReviewThreshold,
      maxDailyCount: policy.maxDailyCount,
      policyLabel: policy.policyLabel,
    },
    submittedToHomeBranch: false,
    decisionByRef: `HMAC-SHA256 (${jti})`,
    decisionTimestamp: nowIso,
    decisionReason: 'Authorized by 6-rule Security Gate (simulated token issuance).',
    disbursementMode: 'SIMULATED_ONLY',
    timeline: [
      {
        eventId: `tl-${crypto.randomBytes(4).toString('hex')}`,
        stage: 'Step 4 · Security Gate',
        status: 'Approved',
        actor: 'Security Gate Engine',
        summary: `Issued single-use HMAC-SHA256 token ${jti} (expires ${session.tokenExpiresAt}).`,
        timestamp: nowIso,
      },
    ],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  pocStore.saveWithdrawalRecord(record);

  pocStore.appendAuditEvent({
    eventType: 'WITHDRAWAL_TOKEN_ISSUED',
    actorRef: 'Security Gate Engine',
    transactionRef,
    bankId: bank.bankId,
    branchId: visitingBr.branchId,
    outcome: 'SUCCESS',
    detail: `Issued signed single-use token ${jti} for ${transactionRef} (₹${session.amount.toLocaleString('en-IN')}).`,
  });

  return toSessionResponse(session);
}

/**
 * Step 5: Redeem Signed Token & Simulate Cash Dispense (Blocks Replay & Binding Mismatch)
 */
export function redeemFiveStepToken(input: {
  sessionId?: string;
  authorizationToken: string;
  branchId: string;
  amount: number;
}) {
  const verified = verifyToken(input.authorizationToken);
  if (!verified.valid || !verified.claims) {
    pocStore.appendAuditEvent({
      eventType: 'TOKEN_VERIFICATION_FAILED',
      actorRef: 'Dispense Terminal',
      branchId: input.branchId,
      outcome: 'BLOCKED',
      detail: `Rejected token redemption: ${verified.reason || 'INVALID_TOKEN'}.`,
    });
    throw new PocError(401, verified.reason || 'INVALID_TOKEN', `Authorization token rejected (${verified.reason}).`);
  }
  const { claims } = verified;
  if (claims.branchId !== input.branchId) {
    throw new PocError(403, 'BRANCH_BINDING_MISMATCH', 'Token is bound to a different visiting branch.');
  }
  if (Number(input.amount) !== claims.amount) {
    throw new PocError(403, 'AMOUNT_BINDING_MISMATCH', 'Token is bound to a different withdrawal amount.');
  }
  if (redeemedJtis.has(claims.jti)) {
    pocStore.appendAuditEvent({
      eventType: 'TOKEN_REPLAY_BLOCKED',
      actorRef: 'Dispense Terminal',
      transactionRef: claims.transactionRef,
      bankId: claims.bankId,
      branchId: claims.branchId,
      outcome: 'BLOCKED',
      detail: `Duplicate redemption blocked for JTI ${claims.jti} (${claims.transactionRef}).`,
    });
    throw new PocError(
      409,
      'TOKEN_REPLAY_DETECTED',
      `Replay attack blocked: token JTI ${claims.jti} has already been redeemed.`
    );
  }

  redeemedJtis.add(claims.jti);
  const nowIso = new Date().toISOString();
  const existing = pocStore.getWithdrawalRequest(claims.requestId);
  if (existing) {
    existing.status = 'Completed';
    existing.completedAt = nowIso;
    existing.completedByRef = 'Visiting Branch Counter (Simulated)';
    existing.disbursementNote = 'SIMULATED DISPENSE ONLY — Single-use HMAC-SHA256 token burned. No real cash moved.';
    existing.timeline.push({
      eventId: `tl-${crypto.randomBytes(4).toString('hex')}`,
      stage: 'Step 5 · Authorized Cash',
      status: 'Completed',
      actor: 'Dispense Terminal',
      summary: `Redeemed token ${claims.jti} and completed simulated payout.`,
      timestamp: nowIso,
    });
    existing.updatedAt = nowIso;
    pocStore.saveWithdrawalRecord(existing);
  }

  if (input.sessionId && sessions.has(input.sessionId)) {
    const s = sessions.get(input.sessionId)!;
    s.redeemed = true;
    s.redeemedAt = nowIso;
  }

  pocStore.appendAuditEvent({
    eventType: 'WITHDRAWAL_DISPENSED_SIMULATED',
    actorRef: 'Dispense Terminal',
    transactionRef: claims.transactionRef,
    bankId: claims.bankId,
    branchId: claims.branchId,
    outcome: 'SUCCESS',
    detail: `Burned single-use token ${claims.jti} and marked ${claims.transactionRef} Completed (SIMULATED — no live cash payout).`,
  });

  return {
    redeemed: true,
    tokenJti: claims.jti,
    transactionRef: claims.transactionRef,
    redeemedAt: nowIso,
    disclaimer: 'Simulated currency release only — no real bank funds were debited or dispensed.',
  };
}
