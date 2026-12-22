import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { StaffRoleProfile, UserRole } from '../src/types/domain.ts';

export interface OperatorRecord {
  id: string;
  username: string;
  email: string;
  displayName: string;
  passwordHash: string;
  role: UserRole;
  bankId?: string;
  homeBranchId?: string;
  homeBranchName?: string;
  status: 'Active' | 'Revoked';
  assignedByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface RefreshTokenRecord {
  id: string;
  operatorId: string;
  tokenHash: string;
  expiresAt: string;
  revokedAt?: string;
  createdAt: string;
}

interface AuthStoreState {
  operators: OperatorRecord[];
  refreshTokens: RefreshTokenRecord[];
}

export interface PublicOperatorUser {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  bankId: string | null;
  homeBranchId: string | null;
  homeBranchName: string | null;
  status: 'Active' | 'Revoked';
  createdAt: string;
  updatedAt: string;
}

export interface AccessTokenClaims {
  sub: string;
  email: string;
  role: UserRole;
  type: 'access';
  iat: number;
  exp: number;
}

const VALID_ROLES = new Set<UserRole>([
  'non_home_branch_officer',
  'home_branch_officer',
  'bank_admin',
  'super_admin',
]);

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

const ACCESS_TOKEN_EXPIRE_MINUTES = Math.max(
  1,
  Math.min(120, Number(process.env['ACCESS_TOKEN_EXPIRE_MINUTES'] || 15))
);
const REFRESH_TOKEN_EXPIRE_DAYS = Math.max(
  1,
  Math.min(30, Number(process.env['REFRESH_TOKEN_EXPIRE_DAYS'] || 7))
);

const ENV_JWT_SECRET = process.env['JWT_SECRET_KEY'] || '';
const JWT_SIGNING_SECRET =
  ENV_JWT_SECRET.length >= 32
    ? ENV_JWT_SECRET
    : crypto.randomBytes(32).toString('hex');

const DEFAULT_STORE_PATH = path.resolve(process.cwd(), '.data', 'securecross-auth.json');

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

export function hashPassword(password: string): string {
  if (password.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const expected = Buffer.from(hexHash, 'hex');
    const derived = crypto.scryptSync(password, salt, expected.length, {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
    });
    return expected.length === derived.length && crypto.timingSafeEqual(expected, derived);
  } catch {
    return false;
  }
}

export function hashRefreshToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function createAccessToken(
  operator: Pick<OperatorRecord, 'id' | 'email' | 'role'>,
  opts?: { secret?: string; expiresInMinutes?: number }
): { token: string; expiresIn: number; expiresAt: string } {
  const secret = opts?.secret || JWT_SIGNING_SECRET;
  const ttlSec = Math.round((opts?.expiresInMinutes ?? ACCESS_TOKEN_EXPIRE_MINUTES) * 60);
  const nowSec = Math.floor(Date.now() / 1000);
  const claims: AccessTokenClaims = {
    sub: operator.id,
    email: operator.email,
    role: operator.role,
    type: 'access',
    iat: nowSec,
    exp: nowSec + ttlSec,
  };
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' }), 'utf8').toString('base64url');
  const payload = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return {
    token: `${header}.${payload}.${sig}`,
    expiresIn: ttlSec,
    expiresAt: new Date(claims.exp * 1000).toISOString(),
  };
}

export function verifyAccessToken(
  token: string,
  secret: string = JWT_SIGNING_SECRET
): AccessTokenClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;
  try {
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
      alg?: string;
      typ?: string;
    };
    if (header.alg !== 'HS256') return null;

    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(`${headerB64}.${payloadB64}`)
      .digest('base64url');
    const a = Buffer.from(sigB64, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    const claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as Partial<AccessTokenClaims>;
    const nowSec = Math.floor(Date.now() / 1000);
    if (claims.type !== 'access') return null;
    if (!claims.sub || typeof claims.sub !== 'string') return null;
    if (!claims.email || typeof claims.email !== 'string') return null;
    if (!claims.role || !VALID_ROLES.has(claims.role)) return null;
    if (!claims.exp || typeof claims.exp !== 'number' || claims.exp <= nowSec) return null;

    return claims as AccessTokenClaims;
  } catch {
    return null;
  }
}

export function toPublicUser(op: OperatorRecord): PublicOperatorUser {
  return {
    id: op.id,
    uid: op.id,
    email: op.email,
    displayName: op.displayName,
    role: op.role,
    bankId: op.bankId || null,
    homeBranchId: op.homeBranchId || null,
    homeBranchName: op.homeBranchName || null,
    status: op.status,
    createdAt: op.createdAt,
    updatedAt: op.updatedAt,
  };
}

export function toStaffRoleProfile(op: OperatorRecord): StaffRoleProfile {
  return {
    uid: op.id,
    email: op.email,
    displayName: op.displayName,
    role: op.role,
    ...(op.bankId ? { bankId: op.bankId } : {}),
    ...(op.homeBranchId ? { homeBranchId: op.homeBranchId } : {}),
    ...(op.homeBranchName ? { homeBranchName: op.homeBranchName } : {}),
    status: op.status,
    assignedByUid: op.assignedByUid,
    createdAt: op.createdAt,
    updatedAt: op.updatedAt,
  };
}

function generateId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

export class AuthStore {
  private readonly filePath: string;
  private readonly persist: boolean;
  private state: AuthStoreState;

  constructor(options?: { filePath?: string; persist?: boolean }) {
    this.filePath = options?.filePath || DEFAULT_STORE_PATH;
    this.persist = options?.persist ?? true;
    this.state = this.load();
    this.seedInitialAdminFromEnv();
  }

  private load(): AuthStoreState {
    if (!this.persist) {
      return { operators: [], refreshTokens: [] };
    }
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<AuthStoreState>;
        return {
          operators: Array.isArray(parsed.operators) ? parsed.operators : [],
          refreshTokens: Array.isArray(parsed.refreshTokens) ? parsed.refreshTokens : [],
        };
      }
    } catch {
      // Fall back to empty store on unreadable file
    }
    return { operators: [], refreshTokens: [] };
  }

  private save(): void {
    if (!this.persist) return;
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  private seedInitialAdminFromEnv(): void {
    if (this.hasSuperAdmin()) return;
    const envEmail = process.env['INITIAL_ADMIN_EMAIL'] || '';
    const envPassword = process.env['INITIAL_ADMIN_PASSWORD'] || '';
    if (!isValidEmail(envEmail) || envPassword.length < 8) return;

    const cleanEmail = normalizeEmail(envEmail);
    const now = new Date().toISOString();
    const existing = this.state.operators.find((o) => o.email === cleanEmail);
    if (existing) {
      existing.role = 'super_admin';
      existing.status = 'Active';
      existing.updatedAt = now;
      this.save();
      return;
    }

    const id = generateId('op');
    this.state.operators.push({
      id,
      username: cleanEmail,
      email: cleanEmail,
      displayName: 'Platform Super Administrator',
      passwordHash: hashPassword(envPassword),
      role: 'super_admin',
      status: 'Active',
      assignedByUid: 'env-bootstrap',
      createdAt: now,
      updatedAt: now,
    });
    this.save();
  }

  hasSuperAdmin(): boolean {
    return this.state.operators.some((o) => o.role === 'super_admin' && o.status === 'Active');
  }

  needsBootstrap(): boolean {
    return !this.hasSuperAdmin();
  }

  getOperatorById(id: string): OperatorRecord | null {
    return this.state.operators.find((o) => o.id === id) || null;
  }

  getOperatorByEmail(email: string): OperatorRecord | null {
    const clean = normalizeEmail(email);
    return this.state.operators.find((o) => o.email === clean) || null;
  }

  listOperators(): StaffRoleProfile[] {
    return [...this.state.operators]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(toStaffRoleProfile);
  }

  private issueSession(operator: OperatorRecord): {
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    expiresAt: string;
    user: PublicOperatorUser;
  } {
    const access = createAccessToken(operator);
    const rawRefresh = crypto.randomBytes(32).toString('base64url');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + REFRESH_TOKEN_EXPIRE_DAYS * 86_400_000).toISOString();

    this.state.refreshTokens.push({
      id: generateId('rt'),
      operatorId: operator.id,
      tokenHash: hashRefreshToken(rawRefresh),
      expiresAt,
      createdAt: now.toISOString(),
    });
    // Prune stale revoked/expired tokens
    const cutoff = now.toISOString();
    this.state.refreshTokens = this.state.refreshTokens.filter(
      (t) => !t.revokedAt && t.expiresAt > cutoff
    );
    this.save();

    return {
      accessToken: access.token,
      refreshToken: rawRefresh,
      expiresIn: access.expiresIn,
      expiresAt: access.expiresAt,
      user: toPublicUser(operator),
    };
  }

  bootstrapSuperAdmin(input: { email: string; password: string; displayName?: string }) {
    if (this.hasSuperAdmin()) {
      const err = new Error('Initial administrator has already been configured.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 409;
      (err as Error & { statusCode?: number; code?: string }).code = 'BOOTSTRAP_ALREADY_COMPLETED';
      throw err;
    }
    const cleanEmail = normalizeEmail(input.email);
    if (!isValidEmail(cleanEmail)) {
      const err = new Error('Enter a valid administrator email address.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 422;
      (err as Error & { statusCode?: number; code?: string }).code = 'INVALID_EMAIL';
      throw err;
    }
    if (!input.password || input.password.length < 8) {
      const err = new Error('Password must be at least 8 characters long.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 422;
      (err as Error & { statusCode?: number; code?: string }).code = 'WEAK_PASSWORD';
      throw err;
    }
    const existing = this.getOperatorByEmail(cleanEmail);
    const now = new Date().toISOString();
    if (existing) {
      existing.passwordHash = hashPassword(input.password);
      existing.displayName = input.displayName?.trim() || existing.displayName;
      existing.role = 'super_admin';
      existing.status = 'Active';
      existing.assignedByUid = existing.id;
      existing.updatedAt = now;
      this.save();
      return this.issueSession(existing);
    }
    const id = generateId('op');
    const op: OperatorRecord = {
      id,
      username: cleanEmail,
      email: cleanEmail,
      displayName: input.displayName?.trim() || 'Platform Super Administrator',
      passwordHash: hashPassword(input.password),
      role: 'super_admin',
      status: 'Active',
      assignedByUid: id,
      createdAt: now,
      updatedAt: now,
    };
    this.state.operators.push(op);
    this.save();
    return this.issueSession(op);
  }

  registerOperator(input: { email: string; password: string; displayName?: string }) {
    const cleanEmail = normalizeEmail(input.email);
    if (!isValidEmail(cleanEmail)) {
      const err = new Error('Enter a valid institutional email address.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 422;
      (err as Error & { statusCode?: number; code?: string }).code = 'INVALID_EMAIL';
      throw err;
    }
    if (!input.password || input.password.length < 8) {
      const err = new Error('Password must be at least 8 characters long.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 422;
      (err as Error & { statusCode?: number; code?: string }).code = 'WEAK_PASSWORD';
      throw err;
    }
    if (this.getOperatorByEmail(cleanEmail)) {
      const err = new Error('An account with this email address is already registered.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 409;
      (err as Error & { statusCode?: number; code?: string }).code = 'EMAIL_ALREADY_REGISTERED';
      throw err;
    }
    const now = new Date().toISOString();
    const id = generateId('op');
    const fallbackName = cleanEmail.split('@')[0] || 'Branch Operator';
    // Least privilege: self-registration ALWAYS receives non_home_branch_officer.
    const operator: OperatorRecord = {
      id,
      username: cleanEmail,
      email: cleanEmail,
      displayName: input.displayName?.trim().slice(0, 120) || fallbackName,
      passwordHash: hashPassword(input.password),
      role: 'non_home_branch_officer',
      status: 'Active',
      assignedByUid: 'self-register',
      createdAt: now,
      updatedAt: now,
    };
    this.state.operators.push(operator);
    this.save();
    return this.issueSession(operator);
  }

  loginOperator(input: { email: string; password: string }) {
    const cleanEmail = normalizeEmail(input.email || '');
    const op = this.getOperatorByEmail(cleanEmail);
    if (!op || !verifyPassword(input.password || '', op.passwordHash)) {
      const err = new Error('Invalid email address or password.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 401;
      (err as Error & { statusCode?: number; code?: string }).code = 'INVALID_CREDENTIALS';
      throw err;
    }
    if (op.status !== 'Active') {
      const err = new Error('This operator account has been revoked. Contact a platform administrator.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
      (err as Error & { statusCode?: number; code?: string }).code = 'ACCOUNT_REVOKED';
      throw err;
    }
    return this.issueSession(op);
  }

  refreshSession(rawRefreshToken: string) {
    if (!rawRefreshToken || typeof rawRefreshToken !== 'string') {
      const err = new Error('Refresh token is required.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 401;
      (err as Error & { statusCode?: number; code?: string }).code = 'MISSING_REFRESH_TOKEN';
      throw err;
    }
    const tokenHash = hashRefreshToken(rawRefreshToken);
    const nowIso = new Date().toISOString();
    const record = this.state.refreshTokens.find(
      (t) => t.tokenHash === tokenHash && !t.revokedAt && t.expiresAt > nowIso
    );
    if (!record) {
      const err = new Error('Session expired or invalidated. Please sign in again.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 401;
      (err as Error & { statusCode?: number; code?: string }).code = 'INVALID_REFRESH_TOKEN';
      throw err;
    }
    const op = this.getOperatorById(record.operatorId);
    if (!op || op.status !== 'Active') {
      record.revokedAt = nowIso;
      this.save();
      const err = new Error('Operator account is no longer active.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 401;
      (err as Error & { statusCode?: number; code?: string }).code = 'ACCOUNT_INACTIVE';
      throw err;
    }
    // Rotate refresh token (revoke old token, issue a brand-new pair)
    record.revokedAt = nowIso;
    this.save();
    return this.issueSession(op);
  }

  logoutSession(rawRefreshToken?: string): void {
    if (!rawRefreshToken) return;
    const tokenHash = hashRefreshToken(rawRefreshToken);
    const nowIso = new Date().toISOString();
    let changed = false;
    for (const token of this.state.refreshTokens) {
      if (token.tokenHash === tokenHash && !token.revokedAt) {
        token.revokedAt = nowIso;
        changed = true;
      }
    }
    if (changed) this.save();
  }

  upsertOperatorRole(
    actorUid: string,
    input: {
      uid: string;
      email: string;
      displayName: string;
      role: UserRole;
      bankId?: string;
      homeBranchId?: string;
      homeBranchName?: string;
      status: 'Active' | 'Revoked';
    }
  ): StaffRoleProfile {
    if (!VALID_ROLES.has(input.role)) {
      throw new Error('Invalid operator role specified.');
    }
    if (input.role === 'home_branch_officer' && !input.homeBranchId?.trim()) {
      throw new Error('A Home Branch Officer must be assigned to a specific Home Branch.');
    }
    const existing = this.getOperatorById(input.uid.trim()) || this.getOperatorByEmail(input.email);
    if (!existing) {
      const err = new Error(
        'No registered operator found with that ID or email. Ask the operator to register first.'
      );
      (err as Error & { statusCode?: number; code?: string }).statusCode = 404;
      (err as Error & { statusCode?: number; code?: string }).code = 'OPERATOR_NOT_FOUND';
      throw err;
    }
    existing.displayName = input.displayName.trim() || existing.displayName;
    existing.role = input.role;
    existing.bankId = input.bankId?.trim() || undefined;
    existing.homeBranchId = input.homeBranchId?.trim() || undefined;
    existing.homeBranchName = input.homeBranchName?.trim() || undefined;
    existing.status = input.status;
    existing.assignedByUid = actorUid;
    existing.updatedAt = new Date().toISOString();

    if (existing.status === 'Revoked') {
      const nowIso = new Date().toISOString();
      for (const token of this.state.refreshTokens) {
        if (token.operatorId === existing.id && !token.revokedAt) {
          token.revokedAt = nowIso;
        }
      }
    }
    this.save();
    return toStaffRoleProfile(existing);
  }
}

export const authStore = new AuthStore();
export const REFRESH_COOKIE_MAX_AGE_SECONDS = REFRESH_TOKEN_EXPIRE_DAYS * 86_400;
export const REFRESH_COOKIE_NAME = 'scx_refresh';
