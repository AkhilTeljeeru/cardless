import { resolveApiBaseUrl } from './notifications.ts';
import type { UserRole } from './rbac.ts';

export interface AuthUser {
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

export interface AuthStatus {
  needsBootstrap: boolean;
  authMode: 'email_password';
  registrationRole: UserRole;
}

interface AuthSessionResponse {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  expiresAt: string;
  user: AuthUser;
}

// Access tokens live strictly in memory — never written to localStorage or sessionStorage.
let currentAccessToken: string | null = null;
let currentUser: AuthUser | null = null;
let refreshInFlight: Promise<AuthUser | null> | null = null;

function authHeaders(includeJson = true, token?: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'SecureCross',
  };
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  const activeToken = token ?? currentAccessToken;
  if (activeToken) {
    headers['Authorization'] = `Bearer ${activeToken}`;
  }
  return headers;
}

async function parseErrorMessage(resp: Response, fallback: string): Promise<string> {
  const data = (await resp.json().catch(() => ({}))) as { error?: string; detail?: string };
  return data.error || data.detail || fallback;
}

export function getAccessToken(): string | null {
  return currentAccessToken;
}

export function getCachedAuthUser(): AuthUser | null {
  return currentUser;
}

export function clearInMemorySession(): void {
  currentAccessToken = null;
  currentUser = null;
}

export async function getAuthStatus(): Promise<AuthStatus> {
  const base = resolveApiBaseUrl();
  const resp = await fetch(`${base}/api/auth/status`, {
    method: 'GET',
    credentials: 'include',
    headers: authHeaders(false, null),
  });
  if (!resp.ok) {
    return {
      needsBootstrap: false,
      authMode: 'email_password',
      registrationRole: 'non_home_branch_officer',
    };
  }
  return (await resp.json()) as AuthStatus;
}

export async function bootstrapAdmin(params: {
  email: string;
  password: string;
  displayName?: string;
}): Promise<AuthUser> {
  const base = resolveApiBaseUrl();
  const resp = await fetch(`${base}/api/auth/bootstrap`, {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(true, null),
    body: JSON.stringify(params),
  });
  if (!resp.ok) {
    throw new Error(await parseErrorMessage(resp, 'Unable to initialize administrator account.'));
  }
  const data = (await resp.json()) as AuthSessionResponse;
  currentAccessToken = data.accessToken;
  currentUser = data.user;
  return data.user;
}

export async function loginWithBackend(email: string, password: string): Promise<AuthUser> {
  const base = resolveApiBaseUrl();
  const resp = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(true, null),
    body: JSON.stringify({ email, password }),
  });
  if (!resp.ok) {
    throw new Error(await parseErrorMessage(resp, 'Invalid email address or password.'));
  }
  const data = (await resp.json()) as AuthSessionResponse;
  currentAccessToken = data.accessToken;
  currentUser = data.user;
  return data.user;
}

export async function registerWithBackend(params: {
  email: string;
  password: string;
  displayName?: string;
}): Promise<AuthUser> {
  const base = resolveApiBaseUrl();
  const resp = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(true, null),
    body: JSON.stringify(params),
  });
  if (!resp.ok) {
    throw new Error(await parseErrorMessage(resp, 'Unable to register operator account.'));
  }
  const data = (await resp.json()) as AuthSessionResponse;
  currentAccessToken = data.accessToken;
  currentUser = data.user;
  return data.user;
}

export async function refreshSession(): Promise<AuthUser | null> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      const base = resolveApiBaseUrl();
      const resp = await fetch(`${base}/api/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(true, null),
        body: JSON.stringify({}),
      });
      if (!resp.ok) {
        clearInMemorySession();
        return null;
      }
      const data = (await resp.json()) as AuthSessionResponse;
      currentAccessToken = data.accessToken;
      currentUser = data.user;
      return data.user;
    } catch {
      clearInMemorySession();
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

export async function fetchCurrentUser(): Promise<AuthUser | null> {
  if (!currentAccessToken) {
    return refreshSession();
  }
  const resp = await authenticatedFetch('/api/auth/me', { method: 'GET' });
  if (!resp.ok) {
    clearInMemorySession();
    return null;
  }
  const data = (await resp.json()) as { user: AuthUser };
  currentUser = data.user;
  return data.user;
}

export async function logoutFromBackend(): Promise<void> {
  const base = resolveApiBaseUrl();
  try {
    await fetch(`${base}/api/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(true),
      body: JSON.stringify({}),
    });
  } finally {
    clearInMemorySession();
  }
}

export async function authenticatedFetch(
  path: string,
  init?: RequestInit
): Promise<Response> {
  const base = resolveApiBaseUrl();
  const url = path.startsWith('http') ? path : `${base}${path}`;
  const isFormData = typeof FormData !== 'undefined' && init?.body instanceof FormData;

  const makeRequest = (token: string | null) => {
    const mergedHeaders: Record<string, string> = {
      ...authHeaders(!isFormData, token),
      ...((init?.headers as Record<string, string> | undefined) || {}),
    };
    return fetch(url, {
      ...init,
      credentials: 'include',
      headers: mergedHeaders,
    });
  };

  let resp = await makeRequest(currentAccessToken);
  if (resp.status === 401) {
    const refreshed = await refreshSession();
    if (refreshed && currentAccessToken) {
      resp = await makeRequest(currentAccessToken);
    }
  }
  return resp;
}
