import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, Mail, UserRound, X } from 'lucide-react';
import {
  bootstrapAdmin,
  getAuthStatus,
  loginWithBackend,
  registerWithBackend,
  type AuthUser,
} from '../lib/authClient.ts';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (user: AuthUser) => void;
}

type AuthMode = 'signin' | 'register' | 'bootstrap';

export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, onAuthenticated }) => {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      const status = await getAuthStatus();
      if (!cancelled) {
        setNeedsBootstrap(status.needsBootstrap);
        setMode(status.needsBootstrap ? 'bootstrap' : 'signin');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const resetMessages = () => {
    setError(null);
    setNotice(null);
  };

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setPassword('');
    setConfirmPassword('');
    resetMessages();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();

    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setError('Enter a valid institutional email address.');
      return;
    }

    if (mode === 'register' || mode === 'bootstrap') {
      if (password.length < 8) {
        setError('Use at least 8 characters for banking operator passwords.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Password and confirmation do not match.');
        return;
      }
    }

    setBusy(true);
    try {
      let authenticatedUser: AuthUser;
      if (mode === 'signin') {
        authenticatedUser = await loginWithBackend(cleanEmail, password);
      } else if (mode === 'bootstrap') {
        authenticatedUser = await bootstrapAdmin({
          email: cleanEmail,
          password,
          displayName: displayName.trim() || 'Platform Super Administrator',
        });
        setNeedsBootstrap(false);
      } else {
        if (!displayName.trim()) {
          setError('Enter your full name to register an operator account.');
          setBusy(false);
          return;
        }
        authenticatedUser = await registerWithBackend({
          email: cleanEmail,
          password,
          displayName: displayName.trim(),
        });
      }
      setPassword('');
      setConfirmPassword('');
      onAuthenticated(authenticatedUser);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication request failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md bg-white border border-[#E2E8F0] rounded-2xl shadow-xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-5 border-b border-[#E2E8F0] flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#2563EB]">
              SecureCross
            </div>
            <h2 id="auth-modal-title" className="text-base font-semibold text-[#172554]">
              {mode === 'signin' && 'Authorized Staff Sign In'}
              {mode === 'register' && 'Register Operator Account'}
              {mode === 'bootstrap' && 'Initial Administrator Setup'}
            </h2>
            <p className="text-xs text-[#64748B]">
              Backend Institutional Access Portal
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#F1F5F9] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-3.5 py-2.5 text-[11px] text-[#64748B]">
            {mode === 'bootstrap'
              ? 'No platform administrator is configured yet. Create the one-time Super Administrator account to lock initial setup.'
              : mode === 'register'
              ? 'New self-registered operator accounts start with Non-Home Branch Officer permissions until assigned by a Super Administrator.'
              : 'Sign in with your SecureCross email and password. Sessions use short-lived access tokens and rotated HttpOnly refresh cookies.'}
          </div>

          {error && (
            <div
              role="alert"
              className="bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] rounded-lg px-3.5 py-2.5 text-xs"
            >
              {error}
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="bg-[#F0FDF4] border border-[#BBF7D0] text-[#166534] rounded-lg px-3.5 py-2.5 text-xs"
            >
              {notice}
            </div>
          )}

          {(mode === 'register' || mode === 'bootstrap') && (
            <div>
              <label
                htmlFor="auth-fullname"
                className="block text-xs font-medium text-[#172554] mb-1.5"
              >
                Full Name
              </label>
              <div className="relative">
                <UserRound className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-fullname"
                  type="text"
                  required={mode === 'register'}
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={mode === 'bootstrap' ? 'Platform Super Administrator' : 'Enter full name'}
                  className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
                />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="block text-xs font-medium text-[#172554] mb-1.5"
            >
              Institutional Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@bank.example"
                className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="block text-xs font-medium text-[#172554] mb-1.5"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={mode === 'signin' ? 1 : 8}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'signin' ? 'Enter password' : 'Minimum 8 characters'}
                className="w-full min-h-[42px] pl-9 pr-10 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-[#172554] cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {(mode === 'register' || mode === 'bootstrap') && (
            <div>
              <label
                htmlFor="auth-confirm-password"
                className="block text-xs font-medium text-[#172554] mb-1.5"
              >
                Confirm Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
          >
            {busy
              ? 'Authenticating...'
              : mode === 'signin'
              ? 'Sign In'
              : mode === 'bootstrap'
              ? 'Create Super Administrator'
              : 'Create Operator Account'}
          </button>

          <div className="pt-2 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-xs">
            {mode === 'signin' && (
              <>
                {needsBootstrap ? (
                  <button
                    type="button"
                    onClick={() => switchMode('bootstrap')}
                    className="font-medium text-[#2563EB] hover:text-[#1D4ED8] cursor-pointer"
                  >
                    Initial Admin Setup
                  </button>
                ) : (
                  <span className="text-[#64748B]">Email &amp; password only</span>
                )}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="font-medium text-[#2563EB] hover:text-[#1D4ED8] cursor-pointer"
                >
                  Register Account
                </button>
              </>
            )}
            {mode !== 'signin' && (
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className="font-medium text-[#2563EB] hover:text-[#1D4ED8] cursor-pointer"
              >
                Back to Sign In
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
