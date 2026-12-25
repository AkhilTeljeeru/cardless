import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AuthStore,
  createAccessToken,
  hashPassword,
  hashRefreshToken,
  verifyAccessToken,
  verifyPassword,
} from '../server/authStore.ts';

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('Backend Email/Password Authentication & Password Security', () => {
  it('hashes passwords with unique scrypt salts and verifies in constant time', () => {
    const h1 = hashPassword('StrongBank!Pass1');
    const h2 = hashPassword('StrongBank!Pass1');
    expect(h1.startsWith('scrypt$')).toBe(true);
    expect(h1).not.toBe(h2);
    expect(h1).not.toContain('StrongBank!Pass1');
    expect(verifyPassword('StrongBank!Pass1', h1)).toBe(true);
    expect(verifyPassword('WrongPassword123', h1)).toBe(false);
  });

  it('signs and verifies short-lived HS256 JWT access tokens and rejects tampering/expiry', () => {
    const secret = 'test-signing-secret-must-be-at-least-32-chars-long';
    const valid = createAccessToken(
      { id: 'op-123', email: 'officer@bank.example', role: 'home_branch_officer' },
      { secret, expiresInMinutes: 15 }
    );
    const decoded = verifyAccessToken(valid.token, secret);
    expect(decoded).not.toBeNull();
    expect(decoded?.sub).toBe('op-123');
    expect(decoded?.role).toBe('home_branch_officer');

    // Tampered role payload must fail signature check
    const [hdr, payload, sig] = valid.token.split('.');
    const forgedPayload = Buffer.from(
      JSON.stringify({ ...decoded, role: 'super_admin' }),
      'utf8'
    ).toString('base64url');
    expect(verifyAccessToken(`${hdr}.${forgedPayload}.${sig}`, secret)).toBeNull();

    // Wrong signing secret must fail
    expect(verifyAccessToken(valid.token, 'another-secret-with-more-than-32-characters')).toBeNull();

    // Expired token must fail
    const expired = createAccessToken(
      { id: 'op-123', email: 'officer@bank.example', role: 'non_home_branch_officer' },
      { secret, expiresInMinutes: -1 }
    );
    expect(verifyAccessToken(expired.token, secret)).toBeNull();
  });

  it('hashes refresh tokens deterministically with SHA-256 without storing plaintext', () => {
    const raw = 'raw-refresh-token-value';
    const digest = hashRefreshToken(raw);
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(digest).not.toBe(raw);
  });

  it('enforces first-run admin bootstrap lock, default least-privilege registration, refresh rotation, and logout revocation', () => {
    const store = new AuthStore({ persist: false });
    expect(store.needsBootstrap()).toBe(true);

    // One-time bootstrap creates super_admin and locks further bootstrap calls
    const adminSession = store.bootstrapSuperAdmin({
      email: 'admin@bank.example',
      password: 'AdminSecurePassword!1',
      displayName: 'Primary Admin',
    });
    expect(adminSession.user.role).toBe('super_admin');
    expect(store.needsBootstrap()).toBe(false);
    expect(() =>
      store.bootstrapSuperAdmin({
        email: 'attacker@bank.example',
        password: 'AttackerPassword!1',
      })
    ).toThrow(/already been configured/i);

    // Self-registration always defaults to least-privilege non_home_branch_officer
    const reg = store.registerOperator({
      email: '  Officer.One@Bank.Example ',
      password: 'OperatorPassword!1',
      displayName: 'Officer One',
    });
    expect(reg.user.email).toBe('officer.one@bank.example');
    expect(reg.user.role).toBe('non_home_branch_officer');

    // Duplicate email rejected
    expect(() =>
      store.registerOperator({
        email: 'officer.one@bank.example',
        password: 'AnotherPassword!1',
      })
    ).toThrow(/already registered/i);

    // Weak password rejected
    expect(() =>
      store.registerOperator({
        email: 'short@bank.example',
        password: 'short',
      })
    ).toThrow(/8 characters/i);

    // Login succeeds with valid credentials and fails with wrong password
    const login = store.loginOperator({
      email: 'officer.one@bank.example',
      password: 'OperatorPassword!1',
    });
    expect(login.user.uid).toBe(reg.user.uid);
    expect(() =>
      store.loginOperator({
        email: 'officer.one@bank.example',
        password: 'WrongPassword!',
      })
    ).toThrow(/Invalid email address or password/i);

    // Refresh token rotation invalidates previous refresh token
    const rotated = store.refreshSession(login.refreshToken);
    expect(rotated.refreshToken).not.toBe(login.refreshToken);
    expect(() => store.refreshSession(login.refreshToken)).toThrow(/expired or invalidated/i);

    // Logout revokes the active refresh token
    store.logoutSession(rotated.refreshToken);
    expect(() => store.refreshSession(rotated.refreshToken)).toThrow(/expired or invalidated/i);
  });

  it('revokes active refresh tokens immediately when an operator is revoked by super_admin', () => {
    const store = new AuthStore({ persist: false });
    const admin = store.bootstrapSuperAdmin({
      email: 'root@bank.example',
      password: 'RootPassword!123',
    });
    const op = store.registerOperator({
      email: 'teller@bank.example',
      password: 'TellerPassword!1',
      displayName: 'Teller User',
    });

    store.upsertOperatorRole(admin.user.uid, {
      uid: op.user.uid,
      email: op.user.email,
      displayName: op.user.displayName,
      role: 'home_branch_officer',
      homeBranchId: 'br-mum-hq',
      homeBranchName: 'Mumbai HQ',
      status: 'Revoked',
    });

    expect(() => store.refreshSession(op.refreshToken)).toThrow(/expired or invalidated/i);
    expect(() =>
      store.loginOperator({ email: 'teller@bank.example', password: 'TellerPassword!1' })
    ).toThrow(/revoked/i);
  });

  it('contains zero Firebase Auth, Firestore client repo, or Google Sign-In references in runtime code', () => {
    const root = process.cwd();
    const files = [
      ...collectSourceFiles(path.join(root, 'src')),
      ...collectSourceFiles(path.join(root, 'server')),
      path.join(root, 'server.ts'),
    ];
    const forbidden =
      /firebase\/auth|firebase\/app|firebase\/firestore|from\s+['"].*lib\/firebase|firestoreRepo|firebase-applet-config|signInWithGoogle|GoogleAuthProvider/i;

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      expect(forbidden.test(content), `Unexpected Firebase/Google auth reference in ${file}`).toBe(false);
    }
  });

  it('contains zero visible Sign In UI buttons, AuthModal, or Google sign-in controls in src/', () => {
    const files = collectSourceFiles(path.join(process.cwd(), 'src'));
    const forbiddenCopy = /\bSign In\b|\bsign in required\b|\bAuthModal\b|\bonRequireAuth\b|\bhandleSignIn\b|\bSign In with Google\b/i;
    const forbiddenIcon = /\bLogIn\b/;

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      expect(forbiddenCopy.test(content), `Unexpected Sign In UI reference in ${file}`).toBe(false);
      expect(forbiddenIcon.test(content), `Unexpected LogIn icon reference in ${file}`).toBe(false);
    }
  });
});

