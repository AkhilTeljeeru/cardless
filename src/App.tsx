import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  LayoutDashboard,
  ArrowLeftRight,
  History,
  Building2,
  ClipboardList,
  FlaskConical,
  Menu,
  X,
  LogIn,
  LogOut,
  Shield,
} from 'lucide-react';
import { auth, logOut, signInWithGoogle } from './lib/firebase.ts';
import {
  fetchAllBankApplicationsForAdmin,
  fetchApprovedDirectoryBanks,
  fetchMyBankApplications,
  fetchSecurityAuditEvents,
  fetchTransactions,
  isCurrentUserPlatformAdmin,
} from './lib/firestoreRepo.ts';
import type {
  BankApplication,
  DirectoryBank,
  SecurityAuditEvent,
  WithdrawalTransaction,
} from './types/domain.ts';
import { DashboardView } from './components/DashboardView.tsx';
import { WithdrawalWorkflowView } from './components/WithdrawalWorkflowView.tsx';
import { TransactionsView } from './components/TransactionsView.tsx';
import { BanksDirectoryView } from './components/BanksDirectoryView.tsx';
import { SecurityAuditView } from './components/SecurityAuditView.tsx';
import { SecurityLabView } from './components/SecurityLabView.tsx';

type NavKey = 'dashboard' | 'withdrawals' | 'transactions' | 'banks' | 'audit' | 'security-lab';

const NAV_ITEMS: Array<{ key: NavKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'withdrawals', label: 'New Withdrawal', icon: ArrowLeftRight },
  { key: 'transactions', label: 'Transactions', icon: History },
  { key: 'banks', label: 'Banks Directory', icon: Building2 },
  { key: 'audit', label: 'Security Audit', icon: ClipboardList },
  { key: 'security-lab', label: 'Security Lab', icon: FlaskConical },
];

const NAV_LABELS: Record<NavKey, string> = {
  dashboard: 'Dashboard',
  withdrawals: 'New Withdrawal',
  transactions: 'Transactions',
  banks: 'Banks Directory',
  audit: 'Security Audit',
  'security-lab': 'Security Lab',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<NavKey>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [directoryBanks, setDirectoryBanks] = useState<DirectoryBank[]>([]);
  const [myApplications, setMyApplications] = useState<BankApplication[]>([]);
  const [allApplications, setAllApplications] = useState<BankApplication[]>([]);
  const [transactions, setTransactions] = useState<WithdrawalTransaction[]>([]);
  const [auditEvents, setAuditEvents] = useState<SecurityAuditEvent[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  const isPlatformAdmin = isCurrentUserPlatformAdmin(user?.email, user?.emailVerified);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const loadData = useCallback(async () => {
    setLoadingData(true);
    try {
      const banks = await fetchApprovedDirectoryBanks(isPlatformAdmin);
      setDirectoryBanks(banks);

      if (user) {
        const [txs, events, mine] = await Promise.all([
          fetchTransactions(user.uid, isPlatformAdmin),
          fetchSecurityAuditEvents(user.uid, isPlatformAdmin),
          fetchMyBankApplications(user.uid),
        ]);
        setTransactions(txs);
        setAuditEvents(events);
        setMyApplications(mine);
        if (isPlatformAdmin) {
          const allApps = await fetchAllBankApplicationsForAdmin();
          setAllApplications(allApps);
        } else {
          setAllApplications([]);
        }
      } else {
        setTransactions([]);
        setAuditEvents([]);
        setMyApplications([]);
        setAllApplications([]);
      }
    } catch (err) {
      console.error('Data load error:', err);
    } finally {
      setLoadingData(false);
    }
  }, [user, isPlatformAdmin]);

  useEffect(() => {
    if (!authReady) return;
    loadData();
  }, [authReady, loadData]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in was cancelled or failed.');
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    await logOut();
  };

  const navigate = (tab: string) => {
    if (tab in NAV_LABELS) {
      setActiveTab(tab as NavKey);
      setMobileMenuOpen(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-[#F6F8FA] text-[#0F172A]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-200">
          <div className="w-8 h-8 rounded-md bg-[#0F4C81] text-white flex items-center justify-center shrink-0">
            <Shield className="w-4 h-4" aria-hidden="true" />
          </div>
          <span className="font-semibold tracking-tight text-slate-900 whitespace-nowrap">
            SecureCross
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Primary Navigation">
          {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
            const active = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => navigate(key)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#EFF6FF] text-[#0F4C81]'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-2">
          {user ? (
            <>
              <div className="text-xs">
                <p className="font-medium text-slate-900 truncate">{user.displayName || user.email}</p>
                <p className="text-slate-500 truncate mt-0.5">{user.email}</p>
                <p className="text-slate-500 mt-0.5">
                  {isPlatformAdmin ? 'Role: Platform Admin' : 'Role: Operator / Applicant'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                Sign Out
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleSignIn}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3A63] transition-colors"
            >
              <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
              Sign In with Google
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-64 bg-white h-full border-r border-slate-200 flex flex-col z-50">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="font-semibold text-slate-900">SecureCross</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => navigate(key)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md ${
                    activeTab === key ? 'bg-[#EFF6FF] text-[#0F4C81]' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
            </nav>
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 hidden sm:inline whitespace-nowrap">SecureCross</span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 truncate whitespace-nowrap">
                {NAV_LABELS[activeTab]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <span className="text-xs text-slate-600 hidden sm:inline truncate max-w-[200px]">
                {user.email}
              </span>
            ) : (
              <button
                type="button"
                onClick={handleSignIn}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3A63] transition-colors whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                Sign In
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto space-y-4">
          {authError && (
            <div className="bg-red-50 border border-red-200 text-red-800 rounded-md px-4 py-3 text-sm" role="alert">
              {authError}
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              transactions={transactions}
              directoryBanks={directoryBanks}
              applications={isPlatformAdmin ? allApplications : myApplications}
              isPlatformAdmin={isPlatformAdmin}
              userEmail={user?.email ?? null}
              onNavigate={navigate}
              loading={loadingData}
            />
          )}

          {activeTab === 'withdrawals' && (
            <WithdrawalWorkflowView
              userUid={user?.uid ?? null}
              userEmail={user?.email ?? null}
              existingTransactions={transactions}
              onTransactionChanged={loadData}
              onRequireAuth={handleSignIn}
            />
          )}

          {activeTab === 'transactions' && (
            <TransactionsView
              transactions={transactions}
              loading={loadingData}
              onStartNew={() => navigate('withdrawals')}
            />
          )}

          {activeTab === 'banks' && (
            <BanksDirectoryView
              userUid={user?.uid ?? null}
              userEmail={user?.email ?? null}
              isPlatformAdmin={isPlatformAdmin}
              directoryBanks={directoryBanks}
              myApplications={myApplications}
              allApplications={allApplications}
              onRefresh={loadData}
              onRequireAuth={handleSignIn}
            />
          )}

          {activeTab === 'audit' && (
            <SecurityAuditView events={auditEvents} loading={loadingData} />
          )}

          {activeTab === 'security-lab' && <SecurityLabView />}
        </main>
      </div>
    </div>
  );
}
