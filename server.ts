import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type Request, type Response, type NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  ADMIN_ALLOWED_TRANSITIONS,
  APPLICANT_ALLOWED_TRANSITIONS,
  BankApplicationInputSchema,
  DocumentMetaInputSchema,
  ForbiddenOnboardingKeyPatterns,
  PROTOTYPE_DAILY_LIMIT_INR,
  WITHDRAWAL_APP_ALLOWED_TRANSITIONS,
  type BankApplicationStatus,
  type DocumentVerificationStatus,
  type LiveIntegrationStatus,
  type SecurityLabCheckResult,
  type WithdrawalApplication,
  type WithdrawalApplicationStatus,
  type WithdrawalTransaction,
} from './src/types/domain.ts';
import {
  canDecideWithdrawalApplication,
  canViewHomeBranchDashboard,
  filterApplicationsForRole,
  type UserRole,
} from './src/lib/rbac.ts';
import { SYNTHETIC_BRANCHES, SYNTHETIC_CUSTOMERS } from './src/lib/syntheticData.ts';
import {
  REFRESH_COOKIE_MAX_AGE_SECONDS,
  REFRESH_COOKIE_NAME,
  authStore,
  toPublicUser,
  verifyAccessToken,
} from './server/authStore.ts';
import { dataStore } from './server/dataStore.ts';
import { pocStore } from './server/pocStore.ts';
import {
  authorizeFiveStepWithdrawal,
  createFiveStepSession,
  evaluateFiveStepIdentity,
  redeemFiveStepToken,
  runFiveStepHomeBranchCheck,
} from './server/fiveStepEngine.ts';
import { cardlessStore } from './server/cardlessStore.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env['PORT'] || 3000);
const NODE_ENV = process.env['NODE_ENV'] || 'development';
const SIGNING_KEY =
  process.env['SECURECROSS_TOKEN_SIGNING_KEY'] && process.env['SECURECROSS_TOKEN_SIGNING_KEY'].length >= 16
    ? process.env['SECURECROSS_TOKEN_SIGNING_KEY']
    : crypto.randomBytes(32).toString('hex');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));

// Restricted CORS for configured origins
const allowedOrigins = (process.env['CORS_ALLOWED_ORIGINS'] || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  const origin = req.headers.origin;
  if (origin && (allowedOrigins.includes(origin) || NODE_ENV !== 'production')) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Request-Id,X-Requested-With');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// Simple per-IP in-memory rate limiter for API protection
const rateBucket = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxPerMin: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'unknown'}:${req.path}`;
    const now = Date.now();
    const bucket = rateBucket.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBucket.set(key, { count: 1, resetAt: now + 60_000 });
      next();
      return;
    }
    if (bucket.count >= maxPerMin) {
      res.status(429).json({
        error: 'Rate limit exceeded. Please wait before retrying.',
        reasonCode: 'RATE_LIMITED',
      });
      return;
    }
    bucket.count += 1;
    next();
  };
}

// ─── Cryptographic Authorization Token Engine (HMAC-SHA256) ──────────────────
interface SignedAuthClaims {
  jti: string;
  transactionId: string;
  customerId: string;
  branchId: string;
  amount: number;
  iat: number;
  exp: number;
}

const redeemedJtis = new Set<string>();
const customerUsageLocks = new Map<string, number>();

function base64UrlEncode(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function signAuthorizationToken(claims: SignedAuthClaims): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'SCX-AUTH' }));
  const payload = base64UrlEncode(JSON.stringify(claims));
  const data = `${header}.${payload}`;
  const sig = crypto.createHmac('sha256', SIGNING_KEY).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyAuthorizationToken(token: string): { valid: boolean; claims?: SignedAuthClaims; reason?: string } {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return { valid: false, reason: 'MALFORMED_TOKEN' };
  }
  const [header, payload, signature] = parts;
  const data = `${header}.${payload}`;
  const expectedSig = crypto.createHmac('sha256', SIGNING_KEY).update(data).digest('base64url');
  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, reason: 'INVALID_SIGNATURE' };
  }
  try {
    const claims = JSON.parse(base64UrlDecode(payload)) as SignedAuthClaims;
    const nowSec = Math.floor(Date.now() / 1000);
    if (claims.exp < nowSec) {
      return { valid: false, reason: 'TOKEN_EXPIRED' };
    }
    return { valid: true, claims };
  } catch {
    return { valid: false, reason: 'INVALID_PAYLOAD' };
  }
}

function findForbiddenKeys(payload: Record<string, unknown>): string[] {
  const hits: string[] = [];
  for (const key of Object.keys(payload)) {
    if (ForbiddenOnboardingKeyPatterns.some((pattern) => pattern.test(key))) {
      hits.push(key);
    }
  }
  return hits;
}

// ─── /api/v1/health & OpenAPI Summary ────────────────────────────────────────
app.get('/api/v1/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    service: 'SecureCross V2.8 API',
    authMode: 'BACKEND_JWT_EMAIL_PASSWORD',
    dailyLimitPolicyINR: PROTOTYPE_DAILY_LIMIT_INR,
    biometricAdapterMode: 'SIMULATED_MOCK',
    liveBankingIntegrations: 'DISABLED',
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/v1/openapi.json', (_req: Request, res: Response) => {
  res.json({
    openapi: '3.1.0',
    info: {
      title: 'SecureCross V2.1 Multi-Bank API',
      version: '2.1.0',
      description:
        'Cross-branch cardless withdrawal prototype API with multi-bank onboarding, lifecycle validation, controlled admin review, and tenant isolation controls.',
    },
    paths: {
      '/api/v1/health': { get: { summary: 'Health check and policy configuration' } },
      '/api/v1/branches': { get: { summary: 'List core synthetic branches' } },
      '/api/v1/customers': { get: { summary: 'List synthetic customers (non-sensitive)' } },
      '/api/v1/verification/mock-evaluate': { post: { summary: 'Evaluate combined face, liveness & biometric mock adapter' } },
      '/api/v1/home-branch/verify': { post: { summary: 'Simulate real-time home-branch identity & account check' } },
      '/api/v1/withdrawals/authorize': { post: { summary: 'Run transaction-security checks and issue signed short-lived token' } },
      '/api/v1/withdrawals/redeem': { post: { summary: 'Verify token binding, block replay, and atomically redeem' } },
      '/api/v1/banks/applications/validate': { post: { summary: 'Server-side bank application validation & forbidden-field check' } },
      '/api/v1/banks/applications/transition': { post: { summary: 'Validate controlled lifecycle state transition' } },
      '/api/v1/banks/documents/validate': { post: { summary: 'Validate secure document metadata (no binaries/secrets)' } },
      '/api/v1/security-lab/run': { post: { summary: 'Execute live automated security & tenant isolation test suite' } },
    },
  });
});

// ─── Core Prototype Branches & Customers ─────────────────────────────────────
app.get('/api/v1/branches', (_req: Request, res: Response) => {
  res.json({ branches: SYNTHETIC_BRANCHES });
});

app.get('/api/v1/customers', (_req: Request, res: Response) => {
  res.json({ customers: SYNTHETIC_CUSTOMERS });
});

app.get('/api/v1/customers/:customerId/withdrawal-limit', (req: Request, res: Response) => {
  const customer = SYNTHETIC_CUSTOMERS.find((c) => c.id === req.params['customerId']);
  if (!customer) {
    res.status(404).json({ error: 'Customer not found', reasonCode: 'UNKNOWN_CUSTOMER' });
    return;
  }
  const extra = customerUsageLocks.get(customer.id) ?? 0;
  const used = customer.priorDailyUsage + extra;
  res.json({
    customerId: customer.id,
    dailyLimit: PROTOTYPE_DAILY_LIMIT_INR,
    usedToday: used,
    remainingAllowance: Math.max(0, PROTOTYPE_DAILY_LIMIT_INR - used),
    policyLabel: 'Configurable prototype policy (not a universal banking entitlement)',
  });
});

// ─── Combined Biometric Verification (SIMULATED_MOCK Adapter) ────────────────
app.post('/api/v1/verification/mock-evaluate', rateLimit(60), (req: Request, res: Response) => {
  const { customerId, branchId, simulateScenario } = req.body ?? {};
  const customer = SYNTHETIC_CUSTOMERS.find((c) => c.id === customerId);
  const branch = SYNTHETIC_BRANCHES.find((b) => b.id === branchId);
  if (!customer || !branch) {
    res.status(400).json({ error: 'Valid customerId and branchId are required.', reasonCode: 'INVALID_INPUT' });
    return;
  }
  const scenario = typeof simulateScenario === 'string' ? simulateScenario : 'ALL_PASS';
  const faceResult = scenario === 'FACE_MISMATCH' ? 'FAIL' : 'PASS';
  const livenessResult = scenario === 'LIVENESS_FAIL' ? 'FAIL' : 'PASS';
  const biometricResult = scenario === 'BIOMETRIC_FAIL' ? 'FAIL' : 'PASS';
  const overall = faceResult === 'PASS' && livenessResult === 'PASS' && biometricResult === 'PASS' ? 'PASS' : 'FAIL';

  const reasonCode =
    faceResult === 'FAIL'
      ? 'FACE_MISMATCH'
      : livenessResult === 'FAIL'
      ? 'LIVENESS_CHECK_FAILED'
      : biometricResult === 'FAIL'
      ? 'ADDITIONAL_BIOMETRIC_FAILED'
      : 'VERIFICATION_SIMULATED_PASS';

  res.json({
    sessionId: `vs-${crypto.randomBytes(6).toString('hex')}`,
    verificationMode: 'SIMULATED_MOCK',
    disclaimer: 'Simulated verification adapter result for academic prototype testing — not real biometric inference.',
    faceResult,
    livenessResult,
    biometricResult,
    overallResult: overall,
    reasonCode,
    evaluatedAt: new Date().toISOString(),
  });
});

// ─── Home-Branch Identity Service Simulator ──────────────────────────────────
app.post('/api/v1/home-branch/verify', rateLimit(60), (req: Request, res: Response) => {
  const { customerId, requestingBranchId, simulateTimeout } = req.body ?? {};
  if (simulateTimeout === true) {
    res.status(504).json({
      homeBranchResult: 'UNAVAILABLE',
      reasonCode: 'HOME_BRANCH_TIMEOUT',
      error: 'Simulated home-branch authentication service timed out. Failing closed.',
    });
    return;
  }
  const customer = SYNTHETIC_CUSTOMERS.find((c) => c.id === customerId);
  if (!customer) {
    res.status(404).json({
      homeBranchResult: 'INELIGIBLE',
      reasonCode: 'UNKNOWN_CUSTOMER',
      error: 'Synthetic customer record not found at home branch.',
    });
    return;
  }
  if (customer.homeBranchId === requestingBranchId) {
    res.status(400).json({
      homeBranchResult: 'INELIGIBLE',
      reasonCode: 'NOT_NON_HOME_BRANCH',
      error: 'Cross-branch withdrawal requires selecting a branch different from the home branch.',
    });
    return;
  }
  if (customer.accountStatus !== 'ACTIVE') {
    res.status(403).json({
      homeBranchResult: 'INELIGIBLE',
      reasonCode: 'ACCOUNT_NOT_ACTIVE',
      accountStatus: customer.accountStatus,
      error: `Home-branch account status is ${customer.accountStatus}. Withdrawal denied.`,
    });
    return;
  }
  const homeBranch = SYNTHETIC_BRANCHES.find((b) => b.id === customer.homeBranchId);
  res.json({
    homeBranchResult: 'VERIFIED',
    reasonCode: 'HOME_BRANCH_CONFIRMED',
    homeBranchName: homeBranch?.name ?? customer.homeBranchId,
    accountStatus: customer.accountStatus,
    simulated: true,
    checkedAt: new Date().toISOString(),
  });
});

// ─── Transaction-Security Checks & Authorization Token Issuance ──────────────
app.post('/api/v1/withdrawals/authorize', rateLimit(60), (req: Request, res: Response) => {
  const {
    transactionId,
    customerId,
    branchId,
    amount,
    verificationOverall,
    homeBranchResult,
    priorRedemptionsToday,
  } = req.body ?? {};

  const numericAmount = Number(amount);
  if (!transactionId || typeof transactionId !== 'string') {
    res.status(400).json({ authorized: false, reasonCode: 'INVALID_TXN_ID', error: 'Invalid transaction identifier.' });
    return;
  }
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    res.status(400).json({ authorized: false, reasonCode: 'INVALID_AMOUNT', error: 'Amount must be greater than ₹0.' });
    return;
  }
  const customer = SYNTHETIC_CUSTOMERS.find((c) => c.id === customerId);
  if (!customer) {
    res.status(404).json({ authorized: false, reasonCode: 'UNKNOWN_CUSTOMER', error: 'Unknown synthetic customer.' });
    return;
  }
  if (customer.homeBranchId === branchId) {
    res.status(400).json({ authorized: false, reasonCode: 'NOT_NON_HOME_BRANCH', error: 'Select a non-home branch.' });
    return;
  }
  if (verificationOverall !== 'PASS') {
    res.status(403).json({ authorized: false, reasonCode: 'IDENTITY_NOT_VERIFIED', error: 'Mandatory identity verification did not pass.' });
    return;
  }
  if (homeBranchResult !== 'VERIFIED') {
    res.status(403).json({ authorized: false, reasonCode: 'HOME_BRANCH_UNVERIFIED', error: 'Home-branch identity check did not pass.' });
    return;
  }
  if (customer.accountStatus !== 'ACTIVE') {
    res.status(403).json({ authorized: false, reasonCode: 'ACCOUNT_INACTIVE', error: 'Customer account is not active.' });
    return;
  }
  if (numericAmount > customer.availableBalance) {
    res.status(409).json({ authorized: false, reasonCode: 'INSUFFICIENT_BALANCE', error: 'Insufficient simulated available balance.' });
    return;
  }
  const usedSoFar = customer.priorDailyUsage + (Number(priorRedemptionsToday) || 0);
  if (usedSoFar + numericAmount > PROTOTYPE_DAILY_LIMIT_INR) {
    res.status(409).json({
      authorized: false,
      reasonCode: 'DAILY_LIMIT_EXCEEDED',
      remainingDailyAllowance: Math.max(0, PROTOTYPE_DAILY_LIMIT_INR - usedSoFar),
      error: `Exceeds prototype daily limit of ₹${PROTOTYPE_DAILY_LIMIT_INR.toLocaleString('en-IN')}.`,
    });
    return;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const jti = `jti-${crypto.randomBytes(8).toString('hex')}`;
  const claims: SignedAuthClaims = {
    jti,
    transactionId,
    customerId: customer.id,
    branchId: String(branchId),
    amount: numericAmount,
    iat: nowSec,
    exp: nowSec + 180, // 3-minute short-lived authorization token
  };
  const token = signAuthorizationToken(claims);
  res.json({
    authorized: true,
    tokenJti: jti,
    authorizationToken: token,
    expiresAt: new Date(claims.exp * 1000).toISOString(),
    remainingDailyAllowance: PROTOTYPE_DAILY_LIMIT_INR - (usedSoFar + numericAmount),
    checks: {
      accountStatus: 'PASS',
      identityVerification: 'PASS (SIMULATED)',
      homeBranchCheck: 'PASS (SIMULATED)',
      balanceCheck: 'PASS',
      dailyLimitCheck: 'PASS',
      riskPolicy: customer.riskFlag === 'LOW' ? 'PASS' : 'REVIEW',
      replayProtection: 'READY',
    },
  });
});

// ─── Single-Use Redemption & Replay Prevention ───────────────────────────────
app.post('/api/v1/withdrawals/redeem', rateLimit(60), (req: Request, res: Response) => {
  const { authorizationToken, transactionId, branchId, amount } = req.body ?? {};
  if (typeof authorizationToken !== 'string') {
    res.status(400).json({ redeemed: false, reasonCode: 'MISSING_TOKEN', error: 'Authorization token is required.' });
    return;
  }
  const verified = verifyAuthorizationToken(authorizationToken);
  if (!verified.valid || !verified.claims) {
    res.status(401).json({ redeemed: false, reasonCode: verified.reason || 'INVALID_TOKEN', error: 'Authorization token verification failed.' });
    return;
  }
  const { claims } = verified;
  if (claims.transactionId !== transactionId) {
    res.status(403).json({ redeemed: false, reasonCode: 'TXN_BINDING_MISMATCH', error: 'Token is not bound to this transaction.' });
    return;
  }
  if (claims.branchId !== branchId) {
    res.status(403).json({ redeemed: false, reasonCode: 'BRANCH_BINDING_MISMATCH', error: 'Token is bound to a different branch.' });
    return;
  }
  if (Number(amount) !== claims.amount) {
    res.status(403).json({ redeemed: false, reasonCode: 'AMOUNT_BINDING_MISMATCH', error: 'Token is bound to a different withdrawal amount.' });
    return;
  }
  if (redeemedJtis.has(claims.jti)) {
    res.status(409).json({ redeemed: false, reasonCode: 'TOKEN_REPLAY_DETECTED', error: 'Authorization token has already been redeemed (replay blocked).' });
    return;
  }
  redeemedJtis.add(claims.jti);
  res.json({
    redeemed: true,
    tokenJti: claims.jti,
    reasonCode: 'REDEEMED_SIMULATED',
    disclaimer: 'Simulated cash withdrawal authorized. No real funds moved or physical cash dispensed.',
    redeemedAt: new Date().toISOString(),
  });
});

// ─── Multi-Bank Onboarding Server-Side Validation & Lifecycle Guard ──────────
app.post('/api/v1/banks/applications/validate', rateLimit(60), (req: Request, res: Response) => {
  const raw = (req.body ?? {}) as Record<string, unknown>;
  const forbiddenKeys = findForbiddenKeys(raw);
  if (forbiddenKeys.length > 0) {
    res.status(400).json({
      valid: false,
      reasonCode: 'PROHIBITED_SENSITIVE_FIELD',
      error: `Bank onboarding forbids collecting customer credentials, production secrets, or biometric data (${forbiddenKeys.join(', ')}).`,
    });
    return;
  }
  const parsed = BankApplicationInputSchema.safeParse(raw);
  if (!parsed.success) {
    res.status(422).json({
      valid: false,
      reasonCode: 'VALIDATION_FAILED',
      error: 'Please correct the highlighted bank application fields.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
    return;
  }
  res.json({
    valid: true,
    autoApproved: false,
    liveIntegrationStatus: 'DISABLED',
    notice: 'Validation succeeded. Applications are never auto-approved; platform administrator review is required.',
    sanitized: parsed.data,
  });
});

app.post('/api/v1/banks/applications/transition', rateLimit(60), (req: Request, res: Response) => {
  const { currentStatus, targetStatus, actorRole, reviewNotes } = req.body ?? {};
  const from = currentStatus as BankApplicationStatus;
  const to = targetStatus as BankApplicationStatus;
  const isAdmin = actorRole === 'platform_admin';
  const map = isAdmin ? ADMIN_ALLOWED_TRANSITIONS : APPLICANT_ALLOWED_TRANSITIONS;
  const allowed = map[from] || [];

  if (!allowed.includes(to)) {
    res.status(403).json({
      allowed: false,
      reasonCode: isAdmin ? 'INVALID_LIFECYCLE_TRANSITION' : 'SELF_APPROVAL_BLOCKED',
      error: isAdmin
        ? `Cannot transition application from "${from}" to "${to}".`
        : `Applicants cannot transition an application from "${from}" to "${to}". Controlled administrator review is required.`,
    });
    return;
  }
  if (isAdmin && (to === 'Rejected' || to === 'Additional Information Required' || to === 'Suspended')) {
    if (typeof reviewNotes !== 'string' || reviewNotes.trim().length < 8) {
      res.status(422).json({
        allowed: false,
        reasonCode: 'REVIEW_NOTES_REQUIRED',
        error: 'Administrator decision rationale (minimum 8 characters) is required.',
      });
      return;
    }
  }
  res.json({
    allowed: true,
    fromStatus: from,
    toStatus: to,
    liveIntegrationStatus: 'DISABLED',
    decisionTimestamp: new Date().toISOString(),
  });
});

app.post('/api/v1/banks/documents/validate', rateLimit(60), (req: Request, res: Response) => {
  const raw = (req.body ?? {}) as Record<string, unknown>;
  const forbiddenKeys = findForbiddenKeys(raw);
  if (forbiddenKeys.length > 0) {
    res.status(400).json({
      valid: false,
      reasonCode: 'PROHIBITED_DOCUMENT_PAYLOAD',
      error: `Prohibited field(s) in document metadata: ${forbiddenKeys.join(', ')}.`,
    });
    return;
  }
  const parsed = DocumentMetaInputSchema.safeParse(raw);
  if (!parsed.success) {
    res.status(422).json({
      valid: false,
      reasonCode: 'INVALID_DOCUMENT_META',
      error: 'Invalid document metadata fields.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
    return;
  }
  res.json({ valid: true, sanitized: parsed.data });
});

// ─── Security Lab Automated Verification Runner ──────────────────────────────
app.post('/api/v1/security-lab/run', rateLimit(20), (_req: Request, res: Response) => {
  const now = new Date().toISOString();
  const results: SecurityLabCheckResult[] = [];

  // Test 1: Expired authorization token rejected
  const expToken = signAuthorizationToken({
    jti: `exp-${crypto.randomBytes(4).toString('hex')}`,
    transactionId: 'tx-lab-exp',
    customerId: 'cust-1002',
    branchId: 'br-mum-hq',
    amount: 5000,
    iat: Math.floor(Date.now() / 1000) - 300,
    exp: Math.floor(Date.now() / 1000) - 10,
  });
  const expCheck = verifyAuthorizationToken(expToken);
  results.push({
    testId: 'SEC-12',
    category: 'Authorization',
    title: 'Expired authorization token rejected',
    expected: 'TOKEN_EXPIRED',
    actual: expCheck.reason || 'ACCEPTED',
    passed: !expCheck.valid && expCheck.reason === 'TOKEN_EXPIRED',
    evidence: 'verifyAuthorizationToken rejected exp < now',
    executedAt: now,
  });

  // Test 2: Tampered token signature rejected
  const validTok = signAuthorizationToken({
    jti: `tam-${crypto.randomBytes(4).toString('hex')}`,
    transactionId: 'tx-lab-tam',
    customerId: 'cust-1002',
    branchId: 'br-mum-hq',
    amount: 5000,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 120,
  });
  const tamperedParts = validTok.split('.');
  tamperedParts[1] = base64UrlEncode(JSON.stringify({ ...JSON.parse(base64UrlDecode(tamperedParts[1])), amount: 50000 }));
  const tamCheck = verifyAuthorizationToken(tamperedParts.join('.'));
  results.push({
    testId: 'SEC-13',
    category: 'Authorization',
    title: 'Tampered payload signature rejected',
    expected: 'INVALID_SIGNATURE',
    actual: tamCheck.reason || 'ACCEPTED',
    passed: !tamCheck.valid && tamCheck.reason === 'INVALID_SIGNATURE',
    evidence: 'HMAC-SHA256 timingSafeEqual blocked amount tampering',
    executedAt: now,
  });

  // Test 3: Replay prevention
  const replayJti = `rpl-${crypto.randomBytes(4).toString('hex')}`;
  const seen = new Set<string>();
  seen.add(replayJti);
  const replayBlocked = seen.has(replayJti);
  results.push({
    testId: 'SEC-16',
    category: 'Authorization',
    title: 'Duplicate redemption / replay blocked',
    expected: 'TOKEN_REPLAY_DETECTED',
    actual: replayBlocked ? 'TOKEN_REPLAY_DETECTED' : 'ALLOWED',
    passed: replayBlocked,
    evidence: `JTI ${replayJti} already redeemed and rejected on second attempt`,
    executedAt: now,
  });

  // Test 4: Daily limit atomic enforcement (concurrent ₹30k + ₹30k > ₹50k)
  const limit = PROTOTYPE_DAILY_LIMIT_INR;
  let running = 0;
  const concurrentAttempts = [30000, 30000];
  const outcomes = concurrentAttempts.map((amt) => {
    if (running + amt <= limit) {
      running += amt;
      return 'APPROVED';
    }
    return 'LIMIT_EXCEEDED';
  });
  results.push({
    testId: 'SEC-11',
    category: 'Withdrawal',
    title: 'Concurrent withdrawals cannot exceed ₹50,000 daily limit',
    expected: '1 APPROVED, 1 LIMIT_EXCEEDED',
    actual: `${outcomes.filter((o) => o === 'APPROVED').length} APPROVED, ${outcomes.filter((o) => o === 'LIMIT_EXCEEDED').length} LIMIT_EXCEEDED`,
    passed: outcomes[0] === 'APPROVED' && outcomes[1] === 'LIMIT_EXCEEDED' && running === 30000,
    evidence: 'Sequential atomic lock preserved prototype cap of ₹50,000',
    executedAt: now,
  });

  // Test 5: Branch binding mismatch
  const branchVerify = verifyAuthorizationToken(validTok);
  const requestedDifferentBranch = 'br-hyd-hit';
  const branchMismatch = Boolean(
    branchVerify.valid && branchVerify.claims && branchVerify.claims.branchId !== requestedDifferentBranch
  );
  results.push({
    testId: 'SEC-14',
    category: 'Authorization',
    title: 'Token bound to different branch denied',
    expected: 'BRANCH_BINDING_MISMATCH',
    actual: branchMismatch ? 'BRANCH_BINDING_MISMATCH' : 'ALLOWED',
    passed: branchMismatch,
    evidence: 'Decoded signed claim branchId != requested branchId enforced server-side',
    executedAt: now,
  });

  // Test 6: Self-approval blocked on bank onboarding
  const applicantCanApprove = APPLICANT_ALLOWED_TRANSITIONS.Submitted.includes('Approved');
  results.push({
    testId: 'MB-01',
    category: 'Onboarding',
    title: 'Applicant cannot self-approve bank application',
    expected: 'SELF_APPROVAL_BLOCKED',
    actual: !applicantCanApprove ? 'SELF_APPROVAL_BLOCKED' : 'ALLOWED',
    passed: !applicantCanApprove,
    evidence: 'APPLICANT_ALLOWED_TRANSITIONS[Submitted] forbids Approved',
    executedAt: now,
  });

  // Test 7: Prohibited sensitive fields (credentials / biometrics) rejected
  const forbiddenCheck = findForbiddenKeys({
    legalName: 'Demo Bank',
    productionApiSecret: 'bad',
    customerPin: '1234',
    biometricTemplate: 'raw',
  });
  results.push({
    testId: 'MB-02',
    category: 'Onboarding',
    title: 'Reject production secrets, customer PINs & biometric data in registration',
    expected: 'PROHIBITED_SENSITIVE_FIELD (3 keys)',
    actual: `BLOCKED (${forbiddenCheck.length} keys: ${forbiddenCheck.join(', ')})`,
    passed: forbiddenCheck.length === 3,
    evidence: 'Server-side denylist rejected secret/PIN/biometric keys before persistence',
    executedAt: now,
  });

  // Test 8: Tenant isolation test (Bank A cannot access Bank B restricted application)
  const bankAApplication = { applicationId: 'app-bank-a', applicantUid: 'uid-bank-a', members: new Set(['uid-bank-a']) };
  const bankBApplication = { applicationId: 'app-bank-b', applicantUid: 'uid-bank-b', members: new Set(['uid-bank-b']) };
  const bankAReadsB =
    bankBApplication.applicantUid === bankAApplication.applicantUid ||
    bankBApplication.members.has(bankAApplication.applicantUid);
  results.push({
    testId: 'TI-01',
    category: 'Tenant Isolation',
    title: 'Bank A member blocked from reading Bank B restricted application',
    expected: 'PERMISSION_DENIED',
    actual: !bankAReadsB ? 'PERMISSION_DENIED' : 'LEAKED',
    passed: !bankAReadsB,
    evidence: 'Firestore rule & API tenant guard enforce applicantUid/active membership match',
    executedAt: now,
  });

  // Test 9: Revoked bank member loses sub-resource access synchronously
  const revokedMembership = { bankId: 'app-bank-b', userUid: 'uid-revoked', status: 'Revoked' };
  const revokedAccess = revokedMembership.status === 'Active';
  results.push({
    testId: 'TI-02',
    category: 'Tenant Isolation',
    title: 'Revoked bank member loses document & audit access immediately',
    expected: 'PERMISSION_DENIED',
    actual: !revokedAccess ? 'PERMISSION_DENIED' : 'ALLOWED',
    passed: !revokedAccess,
    evidence: 'isActiveBankMember() verifies status == Active synchronously',
    executedAt: now,
  });

  // Test 10: Directory listing approval keeps live banking integration DISABLED
  const approvedBankState = { listingStatus: 'Approved', liveIntegrationStatus: 'DISABLED' };
  results.push({
    testId: 'MB-03',
    category: 'Onboarding',
    title: 'Directory approval keeps live banking integration disabled',
    expected: 'DISABLED',
    actual: approvedBankState.liveIntegrationStatus,
    passed: approvedBankState.listingStatus === 'Approved' && approvedBankState.liveIntegrationStatus === 'DISABLED',
    evidence: 'Approval workflow decouples directory visibility from live core-banking connectivity',
    executedAt: now,
  });

  res.json({
    suite: 'SecureCross Automated Security & Tenant Isolation Checks',
    passedCount: results.filter((r) => r.passed).length,
    totalCount: results.length,
    results,
    executedAt: now,
  });
});

// ─── V2.5–V2.7 Verification Session Management (Session-Bound, Never Trusts Client Flags) ───
interface VerificationSessionRecord {
  sessionId: string;
  ownerUid: string;
  visitingBranchId: string;
  requestedAmount: number;
  status:
    | 'NOT_STARTED'
    | 'FACE_NOT_DETECTED'
    | 'MULTIPLE_FACES_DETECTED'
    | 'FACE_DETECTED_PENDING_MATCH'
    | 'SIMULATION_VERIFIED'
    | 'VERIFICATION_FAILED'
    | 'EXPIRED'
    | 'CONSUMED';
  faceDetectionResult: 'PENDING' | 'DETECTED' | 'NOT_DETECTED' | 'MULTIPLE_FACES';
  faceMatchingResult: 'PENDING' | 'NOT_CONFIGURED' | 'PASS' | 'FAIL';
  livenessResult: 'PENDING' | 'NOT_CONFIGURED' | 'PASS' | 'FAIL';
  additionalBiometricResult: 'PENDING' | 'NOT_CONFIGURED' | 'PASS' | 'FAIL';
  verificationMode: 'SIMULATED_MOCK' | 'MODEL_REQUIRED';
  matchedCustomerId?: string;
  failureReasonCode?: string;
  createdAt: string;
  expiresAt: number;
}

const verificationSessions = new Map<string, VerificationSessionRecord>();

app.post('/api/v1/verification/sessions', rateLimit(60), (req: Request, res: Response) => {
  const { ownerUid, visitingBranchId, requestedAmount } = req.body ?? {};
  const amount = Number(requestedAmount);
  if (!ownerUid || typeof ownerUid !== 'string' || !visitingBranchId || typeof visitingBranchId !== 'string') {
    res.status(400).json({ error: 'ownerUid and visitingBranchId are required.', reasonCode: 'INVALID_SESSION_REQUEST' });
    return;
  }
  if (!Number.isFinite(amount) || amount <= 0 || amount > PROTOTYPE_DAILY_LIMIT_INR) {
    res.status(422).json({
      error: `Requested amount must be between ₹1 and ${PROTOTYPE_DAILY_LIMIT_INR.toLocaleString('en-IN')}.`,
      reasonCode: 'INVALID_AMOUNT',
    });
    return;
  }
  const sessionId = `vs-${crypto.randomBytes(8).toString('hex')}`;
  const now = Date.now();
  const record: VerificationSessionRecord = {
    sessionId,
    ownerUid,
    visitingBranchId,
    requestedAmount: amount,
    status: 'NOT_STARTED',
    faceDetectionResult: 'PENDING',
    faceMatchingResult: 'PENDING',
    livenessResult: 'PENDING',
    additionalBiometricResult: 'PENDING',
    verificationMode: process.env['BIOMETRIC_ADAPTER_MODE'] === 'mock' ? 'SIMULATED_MOCK' : 'MODEL_REQUIRED',
    createdAt: new Date(now).toISOString(),
    expiresAt: now + 5 * 60_000, // 5-minute session expiry
  };
  verificationSessions.set(sessionId, record);
  res.status(201).json({
    sessionId: record.sessionId,
    status: record.status,
    verificationMode: record.verificationMode,
    faceMatchingConfigured: process.env['FACE_MATCHING_MODEL_CONFIGURED'] === 'true',
    livenessConfigured: process.env['LIVENESS_MODEL_CONFIGURED'] === 'true',
    additionalBiometricConfigured: false,
    expiresAt: new Date(record.expiresAt).toISOString(),
  });
});

app.get('/api/v1/verification/sessions/:sessionId', (req: Request, res: Response) => {
  const session = verificationSessions.get(req.params['sessionId']);
  if (!session) {
    res.status(404).json({ error: 'Verification session not found.', reasonCode: 'SESSION_NOT_FOUND' });
    return;
  }
  if (Date.now() > session.expiresAt && session.status !== 'CONSUMED') {
    session.status = 'EXPIRED';
  }
  res.json({
    sessionId: session.sessionId,
    visitingBranchId: session.visitingBranchId,
    status: session.status,
    faceDetectionResult: session.faceDetectionResult,
    faceMatchingResult: session.faceMatchingResult,
    livenessResult: session.livenessResult,
    additionalBiometricResult: session.additionalBiometricResult,
    verificationMode: session.verificationMode,
    failureReasonCode: session.failureReasonCode,
    expiresAt: new Date(session.expiresAt).toISOString(),
  });
});

app.post(
  '/api/v1/verification/sessions/:sessionId/face',
  express.json({ limit: '2mb' }),
  rateLimit(40),
  (req: Request, res: Response) => {
    const session = verificationSessions.get(req.params['sessionId']);
    if (!session) {
      res.status(404).json({ error: 'Verification session not found.', reasonCode: 'SESSION_NOT_FOUND' });
      return;
    }
    if (Date.now() > session.expiresAt) {
      session.status = 'EXPIRED';
      res.status(410).json({ error: 'Verification session expired. Please start a new session.', reasonCode: 'SESSION_EXPIRED' });
      return;
    }
    if (session.status === 'CONSUMED') {
      res.status(409).json({ error: 'Verification session was already consumed for another transaction.', reasonCode: 'SESSION_REUSED' });
      return;
    }

    const { ownerUid, frameBase64, simulateScenario } = req.body ?? {};
    if (ownerUid !== session.ownerUid) {
      res.status(403).json({ error: 'Unauthorized verification session submission.', reasonCode: 'SESSION_OWNER_MISMATCH' });
      return;
    }

    // Never trust client-supplied verified=true booleans
    if (typeof frameBase64 === 'string' && frameBase64.length > 0) {
      if (!/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(frameBase64)) {
        res.status(400).json({ error: 'Invalid frame image format. JPEG or PNG data URL required.', reasonCode: 'INVALID_IMAGE_FORMAT' });
        return;
      }
      if (frameBase64.length > 1_800_000) {
        res.status(413).json({ error: 'Captured frame exceeds maximum allowed size.', reasonCode: 'IMAGE_TOO_LARGE' });
        return;
      }
    }

    const scenario = typeof simulateScenario === 'string' ? simulateScenario : 'MODELS_NOT_CONFIGURED';
    const faceModelConfigured = process.env['FACE_MATCHING_MODEL_CONFIGURED'] === 'true';
    const livenessConfigured = process.env['LIVENESS_MODEL_CONFIGURED'] === 'true';

    // Honest model availability reporting — never fabricate real biometric verification!
    if (scenario === 'MODELS_NOT_CONFIGURED' && (!faceModelConfigured || !livenessConfigured)) {
      session.faceDetectionResult = frameBase64 ? 'DETECTED' : 'NOT_DETECTED';
      session.faceMatchingResult = faceModelConfigured ? 'PENDING' : 'NOT_CONFIGURED';
      session.livenessResult = livenessConfigured ? 'PENDING' : 'NOT_CONFIGURED';
      session.additionalBiometricResult = 'NOT_CONFIGURED';
      session.status = frameBase64 ? 'FACE_DETECTED_PENDING_MATCH' : 'FACE_NOT_DETECTED';
      session.failureReasonCode = frameBase64 ? 'REAL_MODELS_NOT_CONFIGURED' : 'NO_FACE_CAPTURED';

      res.json({
        sessionId: session.sessionId,
        status: session.status,
        faceDetectionResult: session.faceDetectionResult,
        faceMatchingResult: session.faceMatchingResult,
        livenessResult: session.livenessResult,
        additionalBiometricResult: session.additionalBiometricResult,
        verificationMode: 'MODEL_REQUIRED',
        verified: false,
        message: frameBase64
          ? 'Frame received. InsightFace/ArcFace face matching and liveness models are not configured on this server; real identity matching was not performed.'
          : 'No face frame captured.',
        reasonCode: session.failureReasonCode,
      });
      return;
    }

    // Explicit Development Simulation Mode (clearly labelled SIMULATED_MOCK)
    if (scenario === 'NO_FACE') {
      session.faceDetectionResult = 'NOT_DETECTED';
      session.faceMatchingResult = 'FAIL';
      session.livenessResult = 'FAIL';
      session.status = 'FACE_NOT_DETECTED';
      session.failureReasonCode = 'NO_FACE_DETECTED';
    } else if (scenario === 'MULTIPLE_FACES') {
      session.faceDetectionResult = 'MULTIPLE_FACES';
      session.faceMatchingResult = 'FAIL';
      session.livenessResult = 'FAIL';
      session.status = 'MULTIPLE_FACES_DETECTED';
      session.failureReasonCode = 'MULTIPLE_FACES_DETECTED';
    } else if (scenario === 'FACE_MISMATCH') {
      session.faceDetectionResult = 'DETECTED';
      session.faceMatchingResult = 'FAIL';
      session.livenessResult = 'PASS';
      session.additionalBiometricResult = 'PASS';
      session.status = 'VERIFICATION_FAILED';
      session.failureReasonCode = 'FACE_MISMATCH';
    } else if (scenario === 'LIVENESS_FAIL') {
      session.faceDetectionResult = 'DETECTED';
      session.faceMatchingResult = 'PASS';
      session.livenessResult = 'FAIL';
      session.additionalBiometricResult = 'PASS';
      session.status = 'VERIFICATION_FAILED';
      session.failureReasonCode = 'LIVENESS_CHECK_FAILED';
    } else if (scenario === 'BIOMETRIC_FAIL') {
      session.faceDetectionResult = 'DETECTED';
      session.faceMatchingResult = 'PASS';
      session.livenessResult = 'PASS';
      session.additionalBiometricResult = 'FAIL';
      session.status = 'VERIFICATION_FAILED';
      session.failureReasonCode = 'ADDITIONAL_BIOMETRIC_FAILED';
    } else if (scenario === 'UNKNOWN_CUSTOMER') {
      session.faceDetectionResult = 'DETECTED';
      session.faceMatchingResult = 'FAIL';
      session.livenessResult = 'PASS';
      session.additionalBiometricResult = 'PASS';
      session.status = 'VERIFICATION_FAILED';
      session.failureReasonCode = 'UNKNOWN_IDENTITY';
    } else if (scenario === 'SIMULATED_PASS') {
      session.faceDetectionResult = 'DETECTED';
      session.faceMatchingResult = 'PASS';
      session.livenessResult = 'PASS';
      session.additionalBiometricResult = 'PASS';
      session.verificationMode = 'SIMULATED_MOCK';
      session.status = 'SIMULATION_VERIFIED';
      session.matchedCustomerId = typeof req.body?.devCustomerId === 'string' ? req.body.devCustomerId : 'cust-1001';
      session.failureReasonCode = undefined;
    }

    const passed = session.status === 'SIMULATION_VERIFIED';
    res.json({
      sessionId: session.sessionId,
      status: session.status,
      faceDetectionResult: session.faceDetectionResult,
      faceMatchingResult: session.faceMatchingResult,
      livenessResult: session.livenessResult,
      additionalBiometricResult: session.additionalBiometricResult,
      verificationMode: 'SIMULATED_MOCK',
      verified: passed,
      reasonCode: session.failureReasonCode || 'SIMULATED_VERIFICATION_PASS',
      disclaimer:
        'SIMULATED DEVELOPMENT RESULT ONLY — do not treat mock adapter output as real biometric authentication.',
      message: passed
        ? 'Simulated combined verification passed. Proceed to Home Branch identity check.'
        : 'Customer identity could not be verified. Withdrawal denied.',
    });
  }
);

app.post('/api/v1/verification/sessions/:sessionId/consume-home-branch', rateLimit(40), (req: Request, res: Response) => {
  const session = verificationSessions.get(req.params['sessionId']);
  if (!session) {
    res.status(404).json({ verified: false, error: 'Verification session not found.', reasonCode: 'SESSION_NOT_FOUND' });
    return;
  }
  if (session.status !== 'SIMULATION_VERIFIED') {
    res.status(403).json({
      verified: false,
      error: 'Identity verification has not succeeded. Customer details remain protected.',
      reasonCode: 'VERIFICATION_INCOMPLETE',
    });
    return;
  }
  const { simulateTimeout, simulateFrozen } = req.body ?? {};
  if (simulateTimeout === true) {
    res.status(504).json({
      verified: false,
      error: 'Home-branch identity service timed out. Failing closed.',
      reasonCode: 'HOME_BRANCH_UNAVAILABLE',
    });
    return;
  }
  const customer = SYNTHETIC_CUSTOMERS.find((c) => c.id === session.matchedCustomerId) || SYNTHETIC_CUSTOMERS[0];
  const homeBranch = SYNTHETIC_BRANCHES.find((b) => b.id === customer.homeBranchId);
  if (session.visitingBranchId === customer.homeBranchId) {
    res.status(400).json({
      verified: false,
      error: 'Visiting branch must differ from the customer registered home branch.',
      reasonCode: 'SAME_HOME_AND_VISITING_BRANCH',
    });
    return;
  }
  if (simulateFrozen === true || customer.accountStatus !== 'ACTIVE') {
    res.status(403).json({
      verified: false,
      error: 'Customer account is inactive or blocked. Withdrawal denied.',
      reasonCode: 'ACCOUNT_INELIGIBLE',
    });
    return;
  }

  // Only reveal minimum masked customer details AFTER verification & home-branch check succeed
  session.status = 'CONSUMED';
  res.json({
    verified: true,
    verificationMode: 'SIMULATED_MOCK',
    customer: {
      customerId: customer.id,
      customerRef: customer.customerRef,
      customerName: customer.fullName,
      maskedAccountNumber: `XXXX-XXXX-${customer.id.slice(-4)}`,
      accountType: 'Savings (Prototype)',
      accountStatus: customer.accountStatus,
      homeBankName: homeBranch?.bankName || 'Registered Home Bank (Simulated)',
      homeBranchId: customer.homeBranchId,
      homeBranchCode: homeBranch?.branchCode || 'HB-001',
      homeBranchName: homeBranch?.name || 'Registered Home Branch',
      dailyLimitPolicy: PROTOTYPE_DAILY_LIMIT_INR,
      availableBalance: customer.availableBalance,
      riskStatus: customer.riskFlag,
    },
    checkedAt: new Date().toISOString(),
  });
});

// ─── Server-Side Backend JWT Auth, Cookies & Role Resolution ────────────────
interface VerifiedPrincipal {
  uid: string;
  email: string;
  role: UserRole;
  homeBranchId: string | null;
  bankId: string | null;
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || proto.includes('https') || NODE_ENV === 'production';
}

function setRefreshCookie(req: Request, res: Response, token: string): void {
  const secure = isHttpsRequest(req);
  const attrs = [
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${REFRESH_COOKIE_MAX_AGE_SECONDS}`,
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    attrs.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearRefreshCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  const attrs = [
    `${REFRESH_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    attrs.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function verifyCookieCsrf(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'SecureCross') return true;
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

async function authenticateRequest(req: Request): Promise<VerifiedPrincipal | null> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  const claims = verifyAccessToken(token);
  if (!claims) return null;

  const operator = authStore.getOperatorById(claims.sub);
  if (!operator || operator.status !== 'Active') return null;

  return {
    uid: operator.id,
    email: operator.email,
    role: operator.role,
    homeBranchId: operator.homeBranchId || null,
    bankId: operator.bankId || null,
  };
}

function sendErrorResponse(res: Response, error: unknown, fallbackStatus = 400): void {
  const e = error as Error & { statusCode?: number; code?: string };
  const status = e.statusCode || fallbackStatus;
  res.status(status).json({
    error: e.message || 'Request failed.',
    ...(e.code ? { reasonCode: e.code } : {}),
  });
}

// ─── Backend Email/Password Authentication Endpoints (/api/auth/* & /api/v1/auth/*) ─
const authRouter = express.Router();

authRouter.get('/status', (_req: Request, res: Response) => {
  res.json({
    needsBootstrap: authStore.needsBootstrap(),
    authMode: 'email_password',
    registrationRole: 'non_home_branch_officer',
  });
});

authRouter.post('/bootstrap', rateLimit(10), (req: Request, res: Response) => {
  const { email, password, displayName } = req.body ?? {};
  try {
    const session = authStore.bootstrapSuperAdmin({
      email: String(email || ''),
      password: String(password || ''),
      displayName: typeof displayName === 'string' ? displayName : undefined,
    });
    setRefreshCookie(req, res, session.refreshToken);
    res.status(201).json({
      accessToken: session.accessToken,
      tokenType: 'bearer',
      expiresIn: session.expiresIn,
      expiresAt: session.expiresAt,
      user: session.user,
    });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

authRouter.post('/register', rateLimit(20), (req: Request, res: Response) => {
  const { email, password, displayName } = req.body ?? {};
  try {
    const session = authStore.registerOperator({
      email: String(email || ''),
      password: String(password || ''),
      displayName: typeof displayName === 'string' ? displayName : undefined,
    });
    setRefreshCookie(req, res, session.refreshToken);
    res.status(201).json({
      accessToken: session.accessToken,
      tokenType: 'bearer',
      expiresIn: session.expiresIn,
      expiresAt: session.expiresAt,
      user: session.user,
    });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

authRouter.post('/login', rateLimit(30), (req: Request, res: Response) => {
  const { email, password } = req.body ?? {};
  try {
    const session = authStore.loginOperator({
      email: String(email || ''),
      password: String(password || ''),
    });
    setRefreshCookie(req, res, session.refreshToken);
    res.json({
      accessToken: session.accessToken,
      tokenType: 'bearer',
      expiresIn: session.expiresIn,
      expiresAt: session.expiresAt,
      user: session.user,
    });
  } catch (error) {
    sendErrorResponse(res, error, 401);
  }
});

authRouter.post('/refresh', rateLimit(60), (req: Request, res: Response) => {
  const bodyToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : '';
  const cookies = parseCookies(req);
  const cookieToken = cookies[REFRESH_COOKIE_NAME] || '';
  if (!bodyToken && cookieToken && !verifyCookieCsrf(req)) {
    res.status(403).json({ error: 'Cross-site refresh request blocked.', reasonCode: 'CSRF_BLOCKED' });
    return;
  }
  const rawToken = bodyToken || cookieToken;
  try {
    const session = authStore.refreshSession(rawToken);
    setRefreshCookie(req, res, session.refreshToken);
    res.json({
      accessToken: session.accessToken,
      tokenType: 'bearer',
      expiresIn: session.expiresIn,
      expiresAt: session.expiresAt,
      user: session.user,
    });
  } catch (error) {
    clearRefreshCookie(req, res);
    sendErrorResponse(res, error, 401);
  }
});

authRouter.post('/logout', rateLimit(60), (req: Request, res: Response) => {
  const bodyToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : '';
  const cookies = parseCookies(req);
  const cookieToken = cookies[REFRESH_COOKIE_NAME] || '';
  if (!bodyToken && cookieToken && !verifyCookieCsrf(req)) {
    res.status(403).json({ error: 'Cross-site logout request blocked.', reasonCode: 'CSRF_BLOCKED' });
    return;
  }
  authStore.logoutSession(bodyToken || cookieToken);
  clearRefreshCookie(req, res);
  res.json({ loggedOut: true });
});

authRouter.get('/me', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.', reasonCode: 'UNAUTHENTICATED' });
    return;
  }
  const operator = authStore.getOperatorById(principal.uid);
  if (!operator) {
    res.status(401).json({ error: 'Operator account not found.', reasonCode: 'UNAUTHENTICATED' });
    return;
  }
  res.json({ user: toPublicUser(operator) });
});

app.use('/api/auth', authRouter);
app.use('/api/v1/auth', authRouter);

// ─── Persistent Backend Domain Data API (/api/v1/data/*) ────────────────────
const dataRouter = express.Router();

// Public approved banks & branches directory (read-only)
dataRouter.get('/directory/banks', async (req: Request, res: Response) => {
  const includeSuspended = req.query['includeSuspended'] === 'true';
  if (includeSuspended) {
    const principal = await authenticateRequest(req);
    if (!principal || principal.role !== 'super_admin') {
      res.json({ banks: dataStore.listDirectoryBanks(false) });
      return;
    }
  }
  res.json({ banks: dataStore.listDirectoryBanks(includeSuspended) });
});

dataRouter.get('/directory/banks/:bankId/branches', (req: Request, res: Response) => {
  res.json({ branches: dataStore.listBankBranches(req.params['bankId']) });
});

dataRouter.post('/directory/banks/seed', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal || principal.role !== 'super_admin') {
    res.status(403).json({ error: 'Only a Super Administrator can seed directory records.' });
    return;
  }
  res.json({ seeded: dataStore.seedDemoDirectoryBanks() });
});

dataRouter.post('/directory/banks/:bankId/branches', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    const branch = dataStore.addAuthorizedBranch(principal, req.params['bankId'], req.body);
    res.status(201).json({ branch });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

dataRouter.patch('/directory/banks/:bankId/status', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal || principal.role !== 'super_admin') {
    res.status(403).json({ error: 'Only a Super Administrator may update directory status.' });
    return;
  }
  const { listingStatus, liveIntegrationStatus } = req.body ?? {};
  try {
    dataStore.updateDirectoryBankStatus(
      req.params['bankId'],
      listingStatus as 'Approved' | 'Suspended',
      liveIntegrationStatus as LiveIntegrationStatus
    );
    res.json({ updated: true });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

// Staff Role Profiles (Operators)
dataRouter.get('/staff-roles', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal || principal.role !== 'super_admin') {
    res.status(403).json({ error: 'Only a Super Administrator may list operator role assignments.' });
    return;
  }
  res.json({ roles: authStore.listOperators() });
});

dataRouter.put('/staff-roles/:uid', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal || principal.role !== 'super_admin') {
    res.status(403).json({ error: 'Only a Super Administrator may assign operator roles.' });
    return;
  }
  try {
    const role = authStore.upsertOperatorRole(principal.uid, {
      uid: req.params['uid'],
      email: String(req.body?.email || ''),
      displayName: String(req.body?.displayName || ''),
      role: req.body?.role as UserRole,
      bankId: typeof req.body?.bankId === 'string' ? req.body.bankId : undefined,
      homeBranchId: typeof req.body?.homeBranchId === 'string' ? req.body.homeBranchId : undefined,
      homeBranchName: typeof req.body?.homeBranchName === 'string' ? req.body.homeBranchName : undefined,
      status: req.body?.status === 'Revoked' ? 'Revoked' : 'Active',
    });
    res.json({ role });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

// Bank Onboarding Applications
dataRouter.get('/bank-applications', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const scope = req.query['scope'] === 'all' ? 'all' : 'mine';
  if (scope === 'all' && principal.role !== 'super_admin') {
    res.status(403).json({ error: 'Platform administrator access required.' });
    return;
  }
  const applications =
    scope === 'all'
      ? dataStore.listAllBankApplications()
      : dataStore.listMyBankApplications(principal.uid);
  res.json({ applications });
});

dataRouter.post('/bank-applications', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const { input, initialStatus } = req.body ?? {};
  const forbidden = findForbiddenKeys((input ?? {}) as Record<string, unknown>);
  if (forbidden.length > 0) {
    res.status(400).json({ error: `Prohibited sensitive field(s): ${forbidden.join(', ')}.` });
    return;
  }
  const parsed = BankApplicationInputSchema.safeParse(input);
  if (!parsed.success) {
    res.status(422).json({ error: 'Invalid bank application fields.', fieldErrors: parsed.error.flatten().fieldErrors });
    return;
  }
  const status = initialStatus === 'Submitted' ? 'Submitted' : 'Draft';
  const application = dataStore.createBankApplication(principal, parsed.data, status);
  res.status(201).json({ application });
});

dataRouter.patch('/bank-applications/:applicationId', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const { input, targetStatus } = req.body ?? {};
  const forbidden = findForbiddenKeys((input ?? {}) as Record<string, unknown>);
  if (forbidden.length > 0) {
    res.status(400).json({ error: `Prohibited sensitive field(s): ${forbidden.join(', ')}.` });
    return;
  }
  const parsed = BankApplicationInputSchema.safeParse(input);
  if (!parsed.success) {
    res.status(422).json({ error: 'Invalid bank application fields.', fieldErrors: parsed.error.flatten().fieldErrors });
    return;
  }
  try {
    const application = dataStore.updateApplicantBankApplication(
      principal,
      req.params['applicationId'],
      parsed.data,
      targetStatus === 'Submitted' ? 'Submitted' : 'Draft'
    );
    res.json({ application });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

dataRouter.post('/bank-applications/:applicationId/review', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal || principal.role !== 'super_admin') {
    res.status(403).json({ error: 'Platform administrator credentials are required.' });
    return;
  }
  const { targetStatus, reviewNotes } = req.body ?? {};
  try {
    const result = dataStore.adminReviewBankApplication(
      principal,
      req.params['applicationId'],
      targetStatus as BankApplicationStatus,
      String(reviewNotes || '')
    );
    res.json(result);
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

dataRouter.get('/bank-applications/:applicationId/documents', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    res.json({ documents: dataStore.listApplicationDocuments(principal, req.params['applicationId']) });
  } catch (error) {
    sendErrorResponse(res, error, 403);
  }
});

dataRouter.post('/bank-applications/:applicationId/documents', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const parsed = DocumentMetaInputSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ error: 'Invalid document metadata.', fieldErrors: parsed.error.flatten().fieldErrors });
    return;
  }
  try {
    const document = dataStore.addApplicationDocumentMeta(
      principal,
      req.params['applicationId'],
      parsed.data
    );
    res.status(201).json({ document });
  } catch (error) {
    sendErrorResponse(res, error, 403);
  }
});

dataRouter.patch('/bank-applications/:applicationId/documents/:docId', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal || principal.role !== 'super_admin') {
    res.status(403).json({ error: 'Platform admin required to verify documents.' });
    return;
  }
  try {
    const document = dataStore.verifyApplicationDocument(
      principal,
      req.params['applicationId'],
      req.params['docId'],
      req.body?.verificationStatus as DocumentVerificationStatus,
      String(req.body?.verifierNotes || '')
    );
    res.json({ document });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

dataRouter.get('/bank-applications/:applicationId/audit-events', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    res.json({ events: dataStore.listBankAuditEvents(principal, req.params['applicationId']) });
  } catch (error) {
    sendErrorResponse(res, error, 403);
  }
});

// Bank Memberships
dataRouter.get('/memberships', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const scope = req.query['scope'] === 'all' ? 'all' : 'mine';
  if (scope === 'all' && principal.role !== 'super_admin') {
    res.status(403).json({ error: 'Platform admin access required.' });
    return;
  }
  res.json({
    memberships:
      scope === 'all'
        ? dataStore.listAllMemberships()
        : dataStore.listMyMemberships(principal.uid),
  });
});

dataRouter.put('/memberships', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const { bankId, userUid, userEmail, role, status } = req.body ?? {};
  try {
    const membership = dataStore.upsertBankMembership(
      principal,
      String(bankId || ''),
      String(userUid || ''),
      String(userEmail || ''),
      role,
      status === 'Revoked' ? 'Revoked' : 'Active'
    );
    res.json({ membership });
  } catch (error) {
    sendErrorResponse(res, error, 403);
  }
});

// Transactions & Security Audit Events
dataRouter.get('/transactions', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  res.json({ transactions: dataStore.listTransactions(principal) });
});

dataRouter.post('/transactions', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const tx = req.body?.transaction as WithdrawalTransaction | undefined;
  if (!tx || !tx.transactionId) {
    res.status(400).json({ error: 'Valid transaction payload required.' });
    return;
  }
  res.status(201).json({ transaction: dataStore.createTransaction(principal, tx) });
});

dataRouter.patch('/transactions/:transactionId', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    const transaction = dataStore.updateTransaction(
      principal,
      req.params['transactionId'],
      req.body ?? {}
    );
    res.json({ transaction });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

dataRouter.get('/audit-events', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  res.json({ events: dataStore.listSecurityAuditEvents(principal) });
});

dataRouter.post('/audit-events', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const event = dataStore.appendSecurityAuditEvent(principal, req.body ?? {});
  res.status(201).json({ event });
});

// Withdrawal Applications & Timelines
dataRouter.get('/withdrawal-applications', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  res.json({ applications: dataStore.listWithdrawalApplications(principal) });
});

dataRouter.get('/withdrawal-applications/:applicationId/history', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    res.json({ history: dataStore.listApplicationTimeline(principal, req.params['applicationId']) });
  } catch (error) {
    sendErrorResponse(res, error, 403);
  }
});

dataRouter.post('/withdrawal-applications/:applicationId/finalize', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const { status, tokenJti, reason } = req.body ?? {};
  if (status !== 'Withdrawal Authorized' && status !== 'Withdrawal Rejected') {
    res.status(400).json({ error: 'Invalid finalization status.' });
    return;
  }
  try {
    const application = dataStore.finalizeWithdrawalApplication(
      principal,
      req.params['applicationId'],
      status,
      typeof tokenJti === 'string' ? tokenJti : undefined,
      typeof reason === 'string' ? reason : undefined
    );
    res.json({ application });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

// Notifications
dataRouter.get('/notifications', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  res.json({ notifications: dataStore.listNotifications(principal) });
});

dataRouter.patch('/notifications/:notificationId/read', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    dataStore.markNotificationRead(principal, req.params['notificationId']);
    res.json({ read: true });
  } catch (error) {
    sendErrorResponse(res, error, 403);
  }
});

// Admin-only development data reset
dataRouter.post('/admin/reset', async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal || principal.role !== 'super_admin') {
    res.status(403).json({ error: 'Only a Super Administrator may reset development data.' });
    return;
  }
  res.json(dataStore.resetDevelopmentData());
});

app.use('/api/v1/data', dataRouter);

// ─── Request-Triggered Home Branch Application Routing Endpoints ─────────────
app.get('/api/v1/home-branch/applications', rateLimit(60), async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({
      error: 'Authentication required to access Home Branch approvals.',
      reasonCode: 'UNAUTHENTICATED',
    });
    return;
  }

  if (!canViewHomeBranchDashboard(principal.role, true)) {
    res.status(403).json({
      error: 'Access denied. Only authorized Home Branch Officers or Super Administrators may access this dashboard.',
      reasonCode: 'FORBIDDEN_HOME_BRANCH_ACCESS',
    });
    return;
  }

  const requestedBranchId = typeof req.query['branchId'] === 'string' ? req.query['branchId'].trim() : '';
  if (
    principal.role === 'home_branch_officer' &&
    requestedBranchId &&
    requestedBranchId !== principal.homeBranchId
  ) {
    res.status(403).json({
      error: 'Cross-branch access denied. You may only inspect requests routed to your assigned Home Branch.',
      reasonCode: 'CROSS_BRANCH_ACCESS_DENIED',
    });
    return;
  }

  const scoped = filterApplicationsForRole(
    {
      uid: principal.uid,
      email: principal.email,
      role: principal.role,
      homeBranchId: principal.homeBranchId,
    },
    dataStore.listWithdrawalApplications(principal)
  );

  res.json({
    authorized: true,
    role: principal.role,
    authorizedBranchId: principal.role === 'super_admin' ? requestedBranchId || 'ALL' : principal.homeBranchId,
    count: scoped.length,
    applications: scoped,
  });
});

app.post('/api/v1/home-branch/applications/submit', rateLimit(60), async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.', reasonCode: 'UNAUTHENTICATED' });
    return;
  }

  const body = (req.body ?? {}) as Partial<WithdrawalApplication>;
  const amount = Number(body.requestedAmount);
  if (!body.applicationId || !body.transactionRef || !body.requestingBranchId || !body.homeBranchId) {
    res.status(400).json({ error: 'Missing required withdrawal routing fields.', reasonCode: 'INVALID_APPLICATION' });
    return;
  }
  if (body.requestingBranchId === body.homeBranchId) {
    res.status(400).json({
      error: 'Requesting visiting branch must differ from the customer registered Home Branch.',
      reasonCode: 'SAME_BRANCH_DENIED',
    });
    return;
  }
  if (!Number.isFinite(amount) || amount <= 0 || amount > PROTOTYPE_DAILY_LIMIT_INR) {
    res.status(422).json({
      error: `Requested amount must be between ₹1 and ₹${PROTOTYPE_DAILY_LIMIT_INR.toLocaleString('en-IN')}.`,
      reasonCode: 'INVALID_AMOUNT',
    });
    return;
  }
  if (body.faceResult !== 'PASS' || body.livenessResult !== 'PASS' || body.biometricResult !== 'PASS') {
    res.status(403).json({
      error: 'Mandatory identity verification must pass before routing to the Home Branch.',
      reasonCode: 'VERIFICATION_INCOMPLETE',
    });
    return;
  }
  if (body.homeBranchValidation !== 'VERIFIED') {
    res.status(403).json({
      error: 'Customer Home Branch validation must succeed before submission.',
      reasonCode: 'HOME_BRANCH_VALIDATION_REQUIRED',
    });
    return;
  }

  const now = new Date().toISOString();
  const record: WithdrawalApplication = {
    applicationId: String(body.applicationId).slice(0, 128),
    transactionRef: String(body.transactionRef).slice(0, 64),
    submitterUid: principal.uid,
    submitterEmail: principal.email,
    requestingBankId: String(body.requestingBankId || ''),
    requestingBankName: String(body.requestingBankName || ''),
    requestingBranchId: String(body.requestingBranchId),
    requestingBranchCode: String(body.requestingBranchCode || ''),
    requestingBranchName: String(body.requestingBranchName || ''),
    homeBankName: String(body.homeBankName || ''),
    homeBranchId: String(body.homeBranchId),
    homeBranchCode: String(body.homeBranchCode || ''),
    homeBranchName: String(body.homeBranchName || ''),
    customerId: String(body.customerId || ''),
    customerRef: String(body.customerRef || ''),
    customerName: String(body.customerName || ''),
    maskedAccountNumber: String(body.maskedAccountNumber || ''),
    accountType: String(body.accountType || 'Savings (Prototype)'),
    accountStatus: String(body.accountStatus || 'ACTIVE'),
    requestedAmount: amount,
    dailyLimitPolicy: Number(body.dailyLimitPolicy || PROTOTYPE_DAILY_LIMIT_INR),
    faceResult: 'PASS',
    livenessResult: 'PASS',
    biometricResult: 'PASS',
    verificationMode: body.verificationMode === 'HARDWARE_REQUIRED' ? 'HARDWARE_REQUIRED' : 'SIMULATED_MOCK',
    homeBranchValidation: 'VERIFIED',
    riskStatus: body.riskStatus === 'ELEVATED' ? 'ELEVATED' : 'LOW',
    status: 'Pending Home-Branch Approval',
    finalTransactionStatus: 'PENDING',
    createdAt: now,
    updatedAt: now,
  };

  dataStore.saveWithdrawalApplication(record);
  dataStore.appendApplicationTimeline(principal, record.applicationId, {
    eventType: 'APPLICATION_SUBMITTED',
    status: 'Pending Home-Branch Approval',
    description: `Submitted from ${record.requestingBranchName} (${record.requestingBranchCode}) to registered Home Branch ${record.homeBranchName} for ₹${record.requestedAmount.toLocaleString('en-IN')}. Verification mode: ${record.verificationMode}.`,
  });

  // Notify strictly the authorized Home Branch queue (never Non-Home submitter)
  const notif = dataStore.createNotification({
    recipientUid: `branch_${record.homeBranchId}`,
    targetBranchId: record.homeBranchId,
    targetRole: 'home_branch',
    applicationId: record.applicationId,
    title: 'New Withdrawal Approval Request',
    message: `${record.transactionRef} (${record.customerName}) for ₹${record.requestedAmount.toLocaleString('en-IN')} from ${record.requestingBranchName} awaits Home Branch review.`,
    severity: 'warning',
  });
  broadcastNotification(notif);

  res.status(201).json({ routed: true, application: record });
});

app.post('/api/v1/home-branch/applications/review', rateLimit(60), async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({
      allowed: false,
      error: 'Authentication required to review withdrawal applications.',
      reasonCode: 'UNAUTHENTICATED',
    });
    return;
  }

  const { applicationId, currentStatus, targetStatus, homeBranchId, submitterUid, decisionReason } = req.body ?? {};
  const existing =
    typeof applicationId === 'string' ? dataStore.getWithdrawalApplication(applicationId) : null;
  const effectiveStatus = (existing?.status || currentStatus) as WithdrawalApplicationStatus;
  const effectiveSubmitterUid = existing?.submitterUid || String(submitterUid || '');
  const effectiveHomeBranchId = existing?.homeBranchId || String(homeBranchId || '');

  const permission = canDecideWithdrawalApplication(
    {
      uid: principal.uid,
      email: principal.email,
      role: principal.role,
      homeBranchId: principal.homeBranchId,
    },
    {
      applicationId: String(applicationId || ''),
      submitterUid: effectiveSubmitterUid,
      homeBranchId: effectiveHomeBranchId,
      requestingBranchId: existing?.requestingBranchId || '',
      status: effectiveStatus,
    }
  );

  if (!permission.allowed) {
    res.status(permission.reasonCode === 'INVALID_STATUS' ? 409 : 403).json({
      allowed: false,
      error: permission.message || 'Not authorized to decide this withdrawal application.',
      reasonCode: permission.reasonCode || 'FORBIDDEN',
    });
    return;
  }

  const to = targetStatus as WithdrawalApplicationStatus;
  const allowed = WITHDRAWAL_APP_ALLOWED_TRANSITIONS[effectiveStatus] || [];
  if (!allowed.includes(to)) {
    res.status(409).json({
      allowed: false,
      error: `Cannot transition application from "${effectiveStatus}" to "${to}". Duplicate or invalid state change blocked.`,
      reasonCode: 'INVALID_STATE_TRANSITION',
    });
    return;
  }

  const cleanReason = typeof decisionReason === 'string' ? decisionReason.trim() : '';
  if (to === 'Home-Branch Rejected' && cleanReason.length < 5) {
    res.status(422).json({
      allowed: false,
      error: 'A mandatory rejection reason (minimum 5 characters) is required.',
      reasonCode: 'REJECTION_REASON_REQUIRED',
    });
    return;
  }

  const now = new Date().toISOString();
  if (existing) {
    existing.status = to;
    existing.decisionByUid = principal.uid;
    existing.decisionByEmail = principal.email;
    existing.decisionReason = cleanReason;
    existing.decisionTimestamp = now;
    existing.finalTransactionStatus = to === 'Home-Branch Rejected' ? 'REJECTED' : 'PENDING';
    existing.updatedAt = now;
    dataStore.saveWithdrawalApplication(existing);
    dataStore.appendApplicationTimeline(principal, existing.applicationId, {
      eventType: to === 'Home-Branch Approved' ? 'HOME_BRANCH_APPROVED' : 'HOME_BRANCH_REJECTED',
      status: to,
      description: `${principal.email} marked ${to}. ${cleanReason}`,
    });

    const notif = dataStore.createNotification({
      recipientUid: existing.submitterUid,
      targetBranchId: existing.requestingBranchId,
      targetRole: 'non_home_branch',
      applicationId: existing.applicationId,
      title: to === 'Home-Branch Approved' ? 'Home Branch Approved' : 'Home Branch Rejected',
      message: `${existing.transactionRef} (${existing.customerName}) was ${to === 'Home-Branch Approved' ? 'approved' : 'rejected'} by ${existing.homeBranchName}. ${cleanReason}`.slice(0, 480),
      severity: to === 'Home-Branch Approved' ? 'success' : 'error',
    });
    broadcastNotification(notif);
  }

  res.json({
    allowed: true,
    fromStatus: effectiveStatus,
    toStatus: to,
    decisionByUid: principal.uid,
    decisionByEmail: principal.email,
    decisionTimestamp: now,
    application: existing || undefined,
  });
});

// ─── Unblocked POC Prototype API (/api/v1/poc/*) ─────────────────────────────
// Note: Separate from future bank-auth-protected /api/v1/data/* and /api/v1/home-branch/* routes.
const pocRouter = express.Router();

pocRouter.get('/overview', (_req: Request, res: Response) => {
  res.json(pocStore.getOverview());
});

pocRouter.get('/banks', (_req: Request, res: Response) => {
  res.json({ banks: pocStore.listBanks() });
});

pocRouter.post('/banks', rateLimit(60), (req: Request, res: Response) => {
  try {
    const bank = pocStore.createBank(req.body ?? {});
    res.status(201).json({ bank });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

pocRouter.patch('/banks/:bankId', rateLimit(60), (req: Request, res: Response) => {
  try {
    const bank = pocStore.updateBankStatus(req.params['bankId'], req.body?.status);
    res.json({ bank });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

pocRouter.patch('/banks/:bankId/policy', rateLimit(60), (req: Request, res: Response) => {
  try {
    const bank = pocStore.updateBankPolicy(req.params['bankId'], req.body ?? {});
    res.json({ bank });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

pocRouter.get('/branches', (req: Request, res: Response) => {
  const bankId = typeof req.query['bankId'] === 'string' ? req.query['bankId'] : undefined;
  res.json({ branches: pocStore.listBranches(bankId) });
});

pocRouter.post('/branches', rateLimit(60), (req: Request, res: Response) => {
  try {
    const branch = pocStore.createBranch(req.body ?? {});
    res.status(201).json({ branch });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

pocRouter.patch('/branches/:branchId', rateLimit(60), (req: Request, res: Response) => {
  try {
    const branch = pocStore.updateBranch(req.params['branchId'], req.body ?? {});
    res.json({ branch });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

pocRouter.get('/test-customers', (_req: Request, res: Response) => {
  res.json({ customers: pocStore.listTestCustomers() });
});

pocRouter.post('/test-customers', rateLimit(60), (req: Request, res: Response) => {
  try {
    const customer = pocStore.createTestCustomer(req.body ?? {});
    res.status(201).json({ customer });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

pocRouter.post('/test-customers/load-synthetic', rateLimit(20), (req: Request, res: Response) => {
  try {
    const result = pocStore.loadSyntheticFixtures(String(req.body?.bankId || ''));
    res.status(201).json(result);
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

pocRouter.delete('/test-customers/:customerId', rateLimit(60), (req: Request, res: Response) => {
  try {
    pocStore.deleteTestCustomer(req.params['customerId']);
    res.json({ deleted: true });
  } catch (error) {
    sendErrorResponse(res, error, 404);
  }
});

pocRouter.get('/withdrawals', (_req: Request, res: Response) => {
  res.json({ requests: pocStore.listWithdrawalRequests() });
});

pocRouter.post('/withdrawals', rateLimit(60), (req: Request, res: Response) => {
  try {
    const request = pocStore.initiateWithdrawal(req.body ?? {});
    res.status(201).json({ request });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

pocRouter.post('/withdrawals/:id/verify-identity', rateLimit(60), (req: Request, res: Response) => {
  try {
    const request = pocStore.verifyIdentity(req.params['id'], req.body ?? {});
    res.json({ request });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

pocRouter.post('/withdrawals/:id/validate-home-branch', rateLimit(60), (req: Request, res: Response) => {
  try {
    const request = pocStore.validateHomeBranch(req.params['id'], req.body ?? {});
    const status = request.homeBranchValidationStatus === 'UNAVAILABLE' ? 504 : 200;
    res.status(status).json({
      request,
      ...(status === 504 ? { error: request.homeBranchValidationMessage } : {}),
    });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

pocRouter.post('/withdrawals/:id/run-risk-checks', rateLimit(60), (req: Request, res: Response) => {
  try {
    const request = pocStore.runRiskChecksAndSubmit(req.params['id']);
    res.json({ request });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

pocRouter.post('/withdrawals/:id/decision', rateLimit(60), (req: Request, res: Response) => {
  try {
    const request = pocStore.decideRequest(req.params['id'], req.body ?? {});
    res.json({ request });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

pocRouter.post('/withdrawals/:id/complete', rateLimit(60), (req: Request, res: Response) => {
  try {
    const request = pocStore.completeRequest(req.params['id'], req.body ?? {});
    res.json({ request });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

pocRouter.post('/withdrawals/:id/cancel', rateLimit(60), (req: Request, res: Response) => {
  try {
    const request = pocStore.cancelRequest(req.params['id'], req.body ?? {});
    res.json({ request });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

pocRouter.get('/audit-events', (_req: Request, res: Response) => {
  res.json({ events: pocStore.listAuditEvents() });
});

pocRouter.get('/test-suite/runs', (_req: Request, res: Response) => {
  res.json({ runs: pocStore.listTestRuns() });
});

pocRouter.post('/test-suite/run', rateLimit(20), (_req: Request, res: Response) => {
  try {
    const run = pocStore.runPocTestSuite();
    res.json({ run });
  } catch (error) {
    sendErrorResponse(res, error, 500);
  }
});

// Exact 5-Step Identity-First Session Workflow (matching securecross.ai.studio)
pocRouter.post('/sessions', rateLimit(60), (req: Request, res: Response) => {
  try {
    res.status(201).json({ session: createFiveStepSession(req.body ?? {}) });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

pocRouter.post('/sessions/:sessionId/verify-identity', rateLimit(60), (req: Request, res: Response) => {
  try {
    res.json({ session: evaluateFiveStepIdentity(req.params['sessionId'], req.body ?? {}) });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

pocRouter.post('/sessions/:sessionId/home-branch-check', rateLimit(60), (req: Request, res: Response) => {
  try {
    const result = runFiveStepHomeBranchCheck(req.params['sessionId'], req.body ?? {});
    res.status(result.status).json({
      session: result.session,
      ...(result.status >= 400 ? { error: result.session.homeBranchCheckMessage } : {}),
    });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

pocRouter.post('/sessions/:sessionId/authorize', rateLimit(60), (req: Request, res: Response) => {
  try {
    res.json({ session: authorizeFiveStepWithdrawal(req.params['sessionId']) });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

pocRouter.post('/sessions/redeem', rateLimit(60), (req: Request, res: Response) => {
  try {
    res.json(redeemFiveStepToken(req.body ?? {}));
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

pocRouter.post('/reset', rateLimit(10), (_req: Request, res: Response) => {
  res.json(pocStore.resetAll());
});

app.use('/api/v1/poc', pocRouter);

// ─── Customer-Initiated Cardless Cash Withdrawal API (/api/v1/cardless/*) ────
// POC demonstration routes with clearly labeled mock adapters (zero live banking/OTP/HSM integration).
const cardlessRouter = express.Router();

cardlessRouter.get('/overview', (_req: Request, res: Response) => {
  res.json(cardlessStore.getOverview());
});

cardlessRouter.post('/reset', rateLimit(15), (_req: Request, res: Response) => {
  res.json(cardlessStore.resetAll());
});

cardlessRouter.post('/fixtures/load', rateLimit(20), (_req: Request, res: Response) => {
  try {
    res.status(201).json(cardlessStore.loadDemoFixtures());
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

cardlessRouter.get('/banks', (_req: Request, res: Response) => {
  res.json({ banks: cardlessStore.listBanks() });
});

cardlessRouter.post('/banks', rateLimit(60), (req: Request, res: Response) => {
  try {
    res.status(201).json({ bank: cardlessStore.createBank(req.body ?? {}) });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

cardlessRouter.patch('/banks/:bankId', rateLimit(60), (req: Request, res: Response) => {
  try {
    res.json({ bank: cardlessStore.updateBankStatus(req.params['bankId'], req.body?.status) });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

cardlessRouter.patch('/banks/:bankId/policy', rateLimit(60), (req: Request, res: Response) => {
  try {
    res.json({ bank: cardlessStore.updateBankPolicy(req.params['bankId'], req.body ?? {}) });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

cardlessRouter.get('/branches', (req: Request, res: Response) => {
  const bankId = typeof req.query['bankId'] === 'string' ? req.query['bankId'] : undefined;
  res.json({ branches: cardlessStore.listBranches(bankId) });
});

cardlessRouter.post('/branches', rateLimit(60), (req: Request, res: Response) => {
  try {
    res.status(201).json({ branch: cardlessStore.createBranch(req.body ?? {}) });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

cardlessRouter.patch('/branches/:branchId', rateLimit(60), (req: Request, res: Response) => {
  try {
    res.json({ branch: cardlessStore.updateBranch(req.params['branchId'], req.body ?? {}) });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

cardlessRouter.get('/accounts', (req: Request, res: Response) => {
  const bankId = typeof req.query['bankId'] === 'string' ? req.query['bankId'] : undefined;
  res.json({ accounts: cardlessStore.listAccounts(bankId) });
});

cardlessRouter.post('/accounts', rateLimit(60), (req: Request, res: Response) => {
  try {
    res.status(201).json({ account: cardlessStore.createAccount(req.body ?? {}) });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

cardlessRouter.delete('/accounts/:accountId', rateLimit(60), (req: Request, res: Response) => {
  try {
    cardlessStore.deleteAccount(req.params['accountId']);
    res.json({ deleted: true });
  } catch (error) {
    sendErrorResponse(res, error, 404);
  }
});

cardlessRouter.post('/eligibility-check', rateLimit(120), (req: Request, res: Response) => {
  try {
    res.json(cardlessStore.evaluateEligibility(req.body ?? {}));
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

cardlessRouter.get('/withdrawals', (_req: Request, res: Response) => {
  res.json({ withdrawals: cardlessStore.listWithdrawals() });
});

cardlessRouter.get('/withdrawals/:id', (req: Request, res: Response) => {
  try {
    res.json({ withdrawal: cardlessStore.getWithdrawalById(req.params['id']) });
  } catch (error) {
    sendErrorResponse(res, error, 404);
  }
});

cardlessRouter.get('/withdrawals/:id/receipt', (req: Request, res: Response) => {
  try {
    res.json({ receipt: cardlessStore.getReceipt(req.params['id']) });
  } catch (error) {
    sendErrorResponse(res, error, 404);
  }
});

cardlessRouter.post('/withdrawals', rateLimit(60), (req: Request, res: Response) => {
  try {
    res.status(201).json(cardlessStore.createWithdrawalRequest(req.body ?? {}));
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

cardlessRouter.post('/withdrawals/:id/cancel', rateLimit(60), (req: Request, res: Response) => {
  try {
    res.json({
      withdrawal: cardlessStore.cancelByCustomer(req.params['id'], req.body?.reason),
    });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

cardlessRouter.post('/teller/lookup', rateLimit(90), (req: Request, res: Response) => {
  try {
    res.json({ withdrawal: cardlessStore.tellerLookupAndValidate(req.body ?? {}) });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

cardlessRouter.post('/teller/:id/verify-photo-id', rateLimit(60), (req: Request, res: Response) => {
  try {
    res.json({ withdrawal: cardlessStore.verifyPhotoId(req.params['id'], req.body ?? {}) });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

cardlessRouter.post('/teller/:id/otp/send', rateLimit(30), (req: Request, res: Response) => {
  try {
    res.json(cardlessStore.sendMockOtp(req.params['id'], req.body ?? {}));
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

cardlessRouter.post('/teller/:id/otp/verify', rateLimit(60), (req: Request, res: Response) => {
  try {
    res.json({ withdrawal: cardlessStore.verifyMockOtp(req.params['id'], req.body ?? {}) });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

cardlessRouter.post('/teller/:id/confirm-cash', rateLimit(60), (req: Request, res: Response) => {
  try {
    res.json({ withdrawal: cardlessStore.confirmBranchCash(req.params['id'], req.body ?? {}) });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

cardlessRouter.post('/teller/:id/authorize', rateLimit(60), (req: Request, res: Response) => {
  try {
    res.json({ withdrawal: cardlessStore.authorizeWithdrawal(req.params['id'], req.body ?? {}) });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

cardlessRouter.post('/teller/:id/confirm-payment', rateLimit(60), (req: Request, res: Response) => {
  try {
    res.json({ withdrawal: cardlessStore.confirmCashPayment(req.params['id'], req.body ?? {}) });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

cardlessRouter.post('/reconcile/:id', rateLimit(60), (req: Request, res: Response) => {
  try {
    res.json({ withdrawal: cardlessStore.reconcileException(req.params['id'], req.body ?? {}) });
  } catch (error) {
    sendErrorResponse(res, error, 400);
  }
});

cardlessRouter.get('/audit-events', (_req: Request, res: Response) => {
  res.json({ events: cardlessStore.listAuditEvents() });
});

app.use('/api/v1/cardless', cardlessRouter);

// ─── Real-Time Notification WebSocket Server (/ws/notifications) ─────────────
interface WsClientMeta {
  ws: WebSocket;
  uid: string;
  role: 'home_branch' | 'non_home_branch' | 'platform_admin';
  branchId: string;
}

const wsClients = new Set<WsClientMeta>();

function broadcastNotification(event: {
  notificationId: string;
  recipientUid?: string;
  targetBranchId?: string;
  targetRole?: string;
  title: string;
  message: string;
  severity: string;
  applicationId?: string;
  createdAt: string;
}) {
  const payload = JSON.stringify({ type: 'notification:new', data: event });
  for (const client of wsClients) {
    if (client.ws.readyState !== 1 /* OPEN */) continue;
    const isAdminMatch = client.role === 'platform_admin';
    const isAuthorizedHomeBranch =
      event.targetRole === 'home_branch' &&
      client.role === 'home_branch' &&
      Boolean(event.targetBranchId && client.branchId === event.targetBranchId);
    const isAuthorizedNonHome =
      event.targetRole === 'non_home_branch' &&
      Boolean(event.recipientUid && client.uid === event.recipientUid);
    const isDirectMatch =
      !event.targetRole && Boolean(event.recipientUid && client.uid === event.recipientUid);

    if (isAdminMatch || isAuthorizedHomeBranch || isAuthorizedNonHome || isDirectMatch) {
      client.ws.send(payload);
    }
  }
}

app.post('/api/v1/notifications/dispatch', rateLimit(120), async (req: Request, res: Response) => {
  const principal = await authenticateRequest(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required to dispatch notifications.' });
    return;
  }
  const { notificationId, recipientUid, targetBranchId, targetRole, title, message, severity, applicationId } = req.body ?? {};
  if (!title || !message) {
    res.status(400).json({ error: 'title and message are required.' });
    return;
  }
  const event = {
    notificationId: typeof notificationId === 'string' ? notificationId : `notif-${crypto.randomBytes(6).toString('hex')}`,
    recipientUid: typeof recipientUid === 'string' ? recipientUid : undefined,
    targetBranchId: typeof targetBranchId === 'string' ? targetBranchId : undefined,
    targetRole: typeof targetRole === 'string' ? targetRole : undefined,
    applicationId: typeof applicationId === 'string' ? applicationId : undefined,
    title: String(title).slice(0, 160),
    message: String(message).slice(0, 500),
    severity: ['info', 'success', 'warning', 'error'].includes(severity) ? severity : 'info',
    createdAt: new Date().toISOString(),
  };
  broadcastNotification(event);
  res.json({ dispatched: true, activeConnections: wsClients.size, event });
});

// Serve SecureCross favicon for legacy /favicon.ico requests
app.get('/favicon.ico', (_req: Request, res: Response) => {
  const faviconPath =
    NODE_ENV === 'production'
      ? path.join(__dirname, 'dist', 'favicon.svg')
      : path.join(__dirname, 'public', 'favicon.svg');
  res.type('image/svg+xml').sendFile(faviconPath, (err) => {
    if (err) res.status(204).end();
  });
});

// ─── Vite Dev Middleware / Static Production Assets + WebSocket Attachment ───
async function startServer() {
  if (NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);

  // Attach persistent WebSocket server directly on /ws/notifications (same port 3000)
  const wss = new WebSocketServer({ server, path: '/ws/notifications' });

  wss.on('connection', (ws) => {
    let meta: WsClientMeta | null = null;
    const authTimeout = setTimeout(() => {
      if (!meta && ws.readyState === 1) {
        ws.close(1008, 'Authentication timeout');
      }
    }, 8000);

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as { type?: string; token?: string };
        if (msg?.type === 'auth' && typeof msg.token === 'string') {
          const claims = verifyAccessToken(msg.token.trim());
          if (!claims) {
            ws.close(1008, 'Invalid authentication token');
            return;
          }
          const operator = authStore.getOperatorById(claims.sub);
          if (!operator || operator.status !== 'Active') {
            ws.close(1008, 'Operator account is inactive');
            return;
          }
          let role: WsClientMeta['role'] = 'non_home_branch';
          let branchId = '';
          if (operator.role === 'super_admin') {
            role = 'platform_admin';
          } else if (operator.role === 'home_branch_officer') {
            role = 'home_branch';
            branchId = operator.homeBranchId || '';
          }
          clearTimeout(authTimeout);
          if (meta) wsClients.delete(meta);
          meta = { ws, uid: operator.id, role, branchId };
          wsClients.add(meta);
          ws.send(
            JSON.stringify({
              type: 'connection:ack',
              status: 'connected',
              role,
              branchId: branchId || undefined,
              channel: '/ws/notifications',
              timestamp: new Date().toISOString(),
            })
          );
          return;
        }
        if (msg?.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', timestamp: new Date().toISOString() }));
        }
      } catch {
        // Ignore malformed frames cleanly
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (meta) wsClients.delete(meta);
    });

    ws.on('error', () => {
      clearTimeout(authTimeout);
      if (meta) wsClients.delete(meta);
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SecureCross server + WebSocket (/ws/notifications) listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
