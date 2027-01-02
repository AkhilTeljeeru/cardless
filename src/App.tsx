import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  ClipboardList,
  Database,
  History,
  Landmark,
  Menu,
  RotateCcw,
  Smartphone,
  X,
} from 'lucide-react';
import {
  cardlessClient,
  type CardlessAuditEvent,
  type CardlessBank,
  type CardlessBranch,
  type CardlessOverview,
  type CardlessWithdrawalView,
  type SyntheticAccount,
} from './lib/cardlessClient.ts';
import { SecureCrossLogo } from './components/SecureCrossLogo.tsx';
import {
  CustomerPortalView,
  type ActiveTokenBundle,
} from './components/CustomerPortalView.tsx';
import { TellerDeskView } from './components/TellerDeskView.tsx';
import {
  CardlessAuditLogsView,
  CardlessTransactionsView,
} from './components/CardlessTransactionsAuditViews.tsx';
import { CardlessBankPolicyView } from './components/CardlessBankPolicyView.tsx';

type AppTab = 'customer' | 'teller' | 'transactions' | 'audit' | 'admin';

const TAB_PATHS: Record<AppTab, string> = {
  customer: '/',
  teller: '/teller',
  transactions: '/transactions',
  audit: '/audit',
  admin: '/bank-policy',
};

const NAV_ITEMS: Array<{
  key: AppTab;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'customer', label: 'Customer App', Icon: Smartphone },
  { key: 'teller', label: 'Teller Desk', Icon: Landmark },
  { key: 'transactions', label: 'Transactions', Icon: History },
  { key: 'audit', label: 'Audit Logs', Icon: ClipboardList },
  { key: 'admin', label: 'Bank & Policy', Icon: Building2 },
];

function pathToTab(pathname: string): AppTab {
  if (pathname.startsWith('/teller')) return 'teller';
  if (pathname.startsWith('/transactions')) return 'transactions';
  if (pathname.startsWith('/audit')) return 'audit';
  if (pathname.startsWith('/bank-policy') || pathname.startsWith('/banks')) return 'admin';
  return 'customer';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>(() =>
    typeof window !== 'undefined' ? pathToTab(window.location.pathname) : 'customer'
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [overview, setOverview] = useState<CardlessOverview | null>(null);
  const [banks, setBanks] = useState<CardlessBank[]>([]);
  const [branches, setBranches] = useState<CardlessBranch[]>([]);
  const [accounts, setAccounts] = useState<SyntheticAccount[]>([]);
  const [withdrawals, setWithdrawals] = useState<CardlessWithdrawalView[]>([]);
  const [auditEvents, setAuditEvents] = useState<CardlessAuditEvent[]>([]);

  // Active one-time token kept in React memory only (never stored in browser storage)
  const [activeTokenBundle, setActiveTokenBundle] = useState<ActiveTokenBundle | null>(null);
  const [tellerPrefillBranchId, setTellerPrefillBranchId] = useState('');
  const [tellerPrefillQr, setTellerPrefillQr] = useState('');

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [fixtureBusy, setFixtureBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  const navigate = useCallback((tab: AppTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    const target = TAB_PATHS[tab];
    if (typeof window !== 'undefined' && window.location.pathname !== target) {
      window.history.pushState({}, '', target);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => setActiveTab(pathToTab(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const loadAll = useCallback(async () => {
    try {
      setErrorMsg(null);
      const [ov, bRes, brRes, accRes, wRes, aRes] = await Promise.all([
        cardlessClient.getOverview(),
        cardlessClient.listBanks(),
        cardlessClient.listBranches(),
        cardlessClient.listAccounts(),
        cardlessClient.listWithdrawals(),
        cardlessClient.listAuditEvents(),
      ]);
      setOverview(ov);
      setBanks(bRes.banks);
      setBranches(brRes.branches);
      setAccounts(accRes.accounts);
      setWithdrawals(wRes.withdrawals);
      setAuditEvents(aRes.events);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach SecureCross backend.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleLoadDemoFixtures = useCallback(async () => {
    setFixtureBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await cardlessClient.loadDemoFixtures();
      await loadAll();
      setNoticeMsg(
        `Loaded opt-in demo fixtures: ${res.bank.tradeName}, 1 home branch, ${res.visitingBranches.length} visiting branches, and ${res.createdAccounts} synthetic account${res.createdAccounts === 1 ? '' : 's'}. All values are sample POC configurations.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load demo fixtures.');
    } finally {
      setFixtureBusy(false);
    }
  }, [loadAll]);

  const handleReset = async () => {
    setResetBusy(true);
    setNoticeMsg(null);
    try {
      await cardlessClient.resetAll();
      setActiveTokenBundle(null);
      setTellerPrefillBranchId('');
      setTellerPrefillQr('');
      setConfirmReset(false);
      await loadAll();
      setNoticeMsg('All POC records cleared back to a clean empty workspace.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setResetBusy(false);
    }
  };

  const handleSendToTellerDesk = useCallback(
    (qrOrRef: string, branchId: string) => {
      setTellerPrefillBranchId(branchId);
      setTellerPrefillQr(qrOrRef);
      navigate('teller');
    },
    [navigate]
  );

  return (
    <div className="min-h-screen w-full overflow-x-hidden flex flex-col bg-[#F5F7FB] text-[#172554]">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-40 w-full bg-white border-b border-[#E2E8F0] print:hidden">
        <div className="max-w-[1440px] mx-auto px-4 lg:px-6 h-16 flex items-center justify-between gap-3">
          {/* Brand */}
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => navigate('customer')}
              className="focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-lg cursor-pointer"
            >
              <SecureCrossLogo />
            </button>
          </div>

          {/* 5 Focused Navigation Tabs */}
          <nav
            className="hidden lg:flex items-center gap-1 min-w-0"
            aria-label="Primary Navigation"
          >
            {NAV_ITEMS.map(({ key, label }) => {
              const active = activeTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => navigate(key)}
                  className={`px-3.5 py-2 text-[13px] font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#EFF6FF] text-[#2563EB]'
                      : 'text-[#475569] hover:text-[#172554] hover:bg-[#F8FAFC]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Opt-in Fixtures & Reset */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={fixtureBusy}
              onClick={() => void handleLoadDemoFixtures()}
              className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#2563EB] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <Database className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{fixtureBusy ? 'Loading...' : 'Load Fixtures'}</span>
            </button>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#FEF2F2] hover:border-[#FECACA] text-[#475569] hover:text-[#DC2626] text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Reset</span>
              </button>
            ) : (
              <div className="hidden sm:inline-flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={resetBusy}
                  onClick={() => void handleReset()}
                  className="h-9 px-3 rounded-lg bg-[#DC2626] text-white text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="h-9 px-2.5 rounded-lg border border-[#E2E8F0] bg-white text-[#475569] text-xs font-medium whitespace-nowrap cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-[#475569] hover:text-[#172554] hover:bg-[#F8FAFC] cursor-pointer"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex justify-end">
          <div className="fixed inset-0 bg-[#0F172A]/40" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-72 max-w-[85vw] bg-white h-full border-l border-[#E2E8F0] flex flex-col z-10">
            <div className="h-16 px-4 flex items-center justify-between border-b border-[#E2E8F0]">
              <SecureCrossLogo />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center text-[#64748B] hover:text-[#172554] cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map(({ key, label, Icon }) => {
                const active = activeTab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => navigate(key)}
                    className={`w-full min-h-[44px] flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg cursor-pointer ${
                      active
                        ? 'bg-[#EFF6FF] text-[#2563EB]'
                        : 'text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#172554]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-[#E2E8F0] space-y-2">
              <button
                type="button"
                disabled={fixtureBusy}
                onClick={() => {
                  setMobileMenuOpen(false);
                  void handleLoadDemoFixtures();
                }}
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB] text-xs font-semibold cursor-pointer"
              >
                <Database className="w-4 h-4" aria-hidden="true" />
                Load Fixtures
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  void handleReset();
                }}
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg border border-[#E2E8F0] bg-white text-[#64748B] text-xs font-medium cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                Reset Workspace
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 lg:px-6 py-6 space-y-5">
        {errorMsg && (
          <div
            role="alert"
            className="bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] rounded-xl px-4 py-3 text-sm flex items-center justify-between gap-3 print:hidden"
          >
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-xs font-semibold underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {noticeMsg && (
          <div
            role="status"
            className="bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E3A8A] rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-3 print:hidden"
          >
            <span>{noticeMsg}</span>
            <button
              type="button"
              onClick={() => setNoticeMsg(null)}
              className="text-xs font-semibold text-[#2563EB] underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'customer' && (
          <CustomerPortalView
            banks={banks}
            branches={branches}
            accounts={accounts}
            withdrawals={withdrawals}
            activeTokenBundle={activeTokenBundle}
            onTokenIssued={setActiveTokenBundle}
            onSendToTellerDesk={handleSendToTellerDesk}
            onLoadFixtures={handleLoadDemoFixtures}
            fixtureBusy={fixtureBusy}
            onOpenBankAdmin={() => navigate('admin')}
            onRefresh={loadAll}
          />
        )}

        {activeTab === 'teller' && (
          <TellerDeskView
            banks={banks}
            branches={branches}
            initialBranchId={tellerPrefillBranchId}
            initialQrOrRef={tellerPrefillQr}
            onRefresh={loadAll}
          />
        )}

        {activeTab === 'transactions' && (
          <CardlessTransactionsView
            overview={overview}
            withdrawals={withdrawals}
            loading={loading}
            onStartNew={() => navigate('customer')}
            onRefresh={loadAll}
          />
        )}

        {activeTab === 'audit' && (
          <CardlessAuditLogsView events={auditEvents} loading={loading} />
        )}

        {activeTab === 'admin' && (
          <CardlessBankPolicyView
            banks={banks}
            branches={branches}
            accounts={accounts}
            onLoadFixtures={handleLoadDemoFixtures}
            fixtureBusy={fixtureBusy}
            onRefresh={loadAll}
          />
        )}
      </main>

      <footer className="w-full border-t border-[#E2E8F0] bg-white mt-auto print:hidden">
        <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#64748B]">
          <p>
            SecureCross POC — Customer-Initiated Cardless Cash Withdrawal
            <span className="mx-2" aria-hidden="true">·</span>
            Simulated Adapters (SIMULATED_MOCK / SIMULATED_BRANCH_CASH)
            <span className="mx-2" aria-hidden="true">·</span>
            No live bank, SMS, or payment network integration
          </p>
          <p className="text-[#94A3B8]">Synthetic data only · Printable simulated receipts</p>
        </div>
      </footer>
    </div>
  );
}
