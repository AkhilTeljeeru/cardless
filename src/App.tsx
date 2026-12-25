import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Building2,
  ClipboardList,
  Database,
  History,
  Landmark,
  LayoutDashboard,
  Menu,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  pocClient,
  type PocAuditEvent,
  type PocOverviewPayload,
  type PocTestCustomer,
  type PocWithdrawalRequest,
} from './lib/pocClient.ts';
import { SecureCrossLogo } from './components/SecureCrossLogo.tsx';
import { PocDashboardView } from './components/PocDashboardView.tsx';
import { PocHomeBranchReviewView } from './components/PocHomeBranchReviewView.tsx';
import { BankBranchManagerView } from './components/BankBranchManagerView.tsx';
import { ReferenceFiveStepWorkflow } from './components/ReferenceFiveStepWorkflow.tsx';
import {
  PocAuditTrailView,
  PocTransactionsView,
} from './components/PocTransactionsAuditViews.tsx';

type AppTab =
  | 'dashboard'
  | 'new_withdrawal'
  | 'home_branch'
  | 'history'
  | 'audit'
  | 'banks';

const TAB_PATHS: Record<AppTab, string> = {
  dashboard: '/',
  new_withdrawal: '/withdrawals',
  home_branch: '/home-branch',
  history: '/transactions',
  audit: '/audit',
  banks: '/banks',
};

const NAV_ITEMS: Array<{
  key: AppTab;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { key: 'new_withdrawal', label: 'New Withdrawal', Icon: ArrowLeftRight },
  { key: 'home_branch', label: 'Home Branch', Icon: Landmark },
  { key: 'history', label: 'Transactions', Icon: History },
  { key: 'audit', label: 'Security Audit', Icon: ClipboardList },
  { key: 'banks', label: 'Banks Directory', Icon: Building2 },
];

function pathToTab(pathname: string): AppTab {
  if (pathname.startsWith('/withdrawals')) return 'new_withdrawal';
  if (pathname.startsWith('/home-branch')) return 'home_branch';
  if (pathname.startsWith('/transactions')) return 'history';
  if (pathname.startsWith('/audit')) return 'audit';
  if (pathname.startsWith('/banks')) return 'banks';
  return 'dashboard';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>(() =>
    typeof window !== 'undefined' ? pathToTab(window.location.pathname) : 'dashboard'
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [overview, setOverview] = useState<PocOverviewPayload | null>(null);
  const [requests, setRequests] = useState<PocWithdrawalRequest[]>([]);
  const [testCustomers, setTestCustomers] = useState<PocTestCustomer[]>([]);
  const [auditEvents, setAuditEvents] = useState<PocAuditEvent[]>([]);
  const [selectedVisitingBranchId, setSelectedVisitingBranchId] = useState('');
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
      const [ov, wRes, cRes, aRes] = await Promise.all([
        pocClient.getOverview(),
        pocClient.listWithdrawals(),
        pocClient.listTestCustomers(),
        pocClient.listAuditEvents(),
      ]);
      setOverview(ov);
      setRequests(wRes.requests);
      setTestCustomers(cRes.customers);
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

  // Clear header branch selection if the branch was removed/reset
  useEffect(() => {
    if (
      selectedVisitingBranchId &&
      !(overview?.branches || []).some((b) => b.branchId === selectedVisitingBranchId)
    ) {
      setSelectedVisitingBranchId('');
    }
  }, [overview?.branches, selectedVisitingBranchId]);

  const activeBranch = useMemo(
    () => (overview?.branches || []).find((b) => b.branchId === selectedVisitingBranchId) || null,
    [overview?.branches, selectedVisitingBranchId]
  );

  // Explicit opt-in fixture loader (never runs automatically on load!)
  const handleLoadDemoFixtures = useCallback(async () => {
    setFixtureBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      let currentBanks = overview?.banks || [];
      let currentBranches = overview?.branches || [];
      let bankId = currentBanks[0]?.bankId || '';

      if (!bankId) {
        const createdBank = await pocClient.createBank({
          legalName: 'Sample Participating Bank Ltd. (POC Fixture)',
          tradeName: 'Sample Bank (Fixture)',
          swiftBic: 'SMPLINBBXXX',
          regulatoryRef: 'POC-FIXTURE-01',
          country: 'India',
          perTransactionLimit: 25000,
          dailyLimit: 50000,
          manualReviewThreshold: 20000,
          maxDailyCount: 3,
          policyLabel: 'Opt-In Fixture Policy',
        });
        bankId = createdBank.bank.bankId;
        currentBanks = [createdBank.bank];
      }

      const existingBankBranches = currentBranches.filter((b) => b.bankId === bankId);
      const hasHome = existingBankBranches.some((b) => b.branchType !== 'Visiting');
      const hasVisiting = existingBankBranches.some((b) => b.branchType !== 'Home');

      if (!hasHome) {
        await pocClient.createBranch({
          bankId,
          branchCode: 'MUM-HQ',
          branchName: 'Mumbai Main Branch (Fixture)',
          city: 'Mumbai',
          routingCode: 'SMPL0000101',
          branchType: 'Home',
        });
      }
      if (!hasVisiting) {
        const vis = await pocClient.createBranch({
          bankId,
          branchCode: 'PNQ-02',
          branchName: 'Pune Shivajinagar Branch (Fixture)',
          city: 'Pune',
          routingCode: 'SMPL0000202',
          branchType: 'Visiting',
        });
        setSelectedVisitingBranchId(vis.branch.branchId);
      }

      const custRes = await pocClient.loadSyntheticFixtures(bankId);
      await loadAll();
      setNoticeMsg(
        `Loaded opt-in test fixtures (${custRes.created.length} synthetic customer record${
          custRes.created.length === 1 ? '' : 's'
        }). All records are clearly labeled as fixtures.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load test fixtures.');
    } finally {
      setFixtureBusy(false);
    }
  }, [overview?.banks, overview?.branches, loadAll]);

  const handleReset = async () => {
    setResetBusy(true);
    setNoticeMsg(null);
    try {
      await pocClient.resetAll();
      setSelectedVisitingBranchId('');
      setConfirmReset(false);
      await loadAll();
      setNoticeMsg('All workspace records cleared to an empty state.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <div className="min-h-screen w-full overflow-x-hidden flex flex-col bg-[#F5F7FB] text-[#172554]">
      {/* Sticky Top Header matching user's reference screenshots */}
      <header className="sticky top-0 z-40 w-full bg-white border-b border-[#E2E8F0]">
        <div className="max-w-[1440px] mx-auto px-4 lg:px-6 h-16 flex items-center justify-between gap-3">
          {/* Left: Logo + Branch Indicator */}
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => navigate('dashboard')}
              className="focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-lg cursor-pointer"
            >
              <SecureCrossLogo />
            </button>

            <button
              type="button"
              onClick={() => navigate('new_withdrawal')}
              className="hidden xl:inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#EFF6FF] hover:border-[#BFDBFE] text-xs font-medium text-[#64748B] hover:text-[#2563EB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Select visiting branch"
            >
              <Building2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="max-w-[140px] truncate">
                {activeBranch ? activeBranch.branchCode : 'No branch selected'}
              </span>
            </button>
          </div>

          {/* Center: 6 Navigation Tabs */}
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
                  className={`px-3 py-2 text-[13px] font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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

          {/* Right: Load Fixtures & Reset */}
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
            className="bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] rounded-xl px-4 py-3 text-sm flex items-center justify-between gap-3"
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
            className="bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E3A8A] rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-3"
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

        {activeTab === 'dashboard' && (
          <PocDashboardView
            overview={overview}
            loading={loading}
            onStartWithdrawal={() => navigate('new_withdrawal')}
            onOpenBanks={() => navigate('banks')}
            onOpenTransactions={() => navigate('history')}
          />
        )}

        {activeTab === 'new_withdrawal' && (
          <ReferenceFiveStepWorkflow
            banks={overview?.banks || []}
            branches={overview?.branches || []}
            selectedVisitingBranchId={selectedVisitingBranchId}
            onSelectVisitingBranch={setSelectedVisitingBranchId}
            onLoadFixtures={handleLoadDemoFixtures}
            fixtureBusy={fixtureBusy}
            onOpenBanksDirectory={() => navigate('banks')}
            onViewAudit={() => navigate('audit')}
            onRefresh={loadAll}
          />
        )}

        {activeTab === 'home_branch' && (
          <PocHomeBranchReviewView requests={requests} onRefresh={loadAll} />
        )}

        {activeTab === 'history' && (
          <PocTransactionsView
            requests={requests}
            loading={loading}
            onStartNew={() => navigate('new_withdrawal')}
          />
        )}

        {activeTab === 'audit' && (
          <PocAuditTrailView events={auditEvents} loading={loading} />
        )}

        {activeTab === 'banks' && (
          <BankBranchManagerView
            banks={overview?.banks || []}
            branches={overview?.branches || []}
            testCustomers={testCustomers}
            onRefresh={loadAll}
          />
        )}
      </main>

      <footer className="w-full border-t border-[#E2E8F0] bg-white mt-auto">
        <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#64748B]">
          <p>
            SecureCross Cross-Branch Cardless Withdrawal
            <span className="mx-2" aria-hidden="true">·</span>
            Simulated Identity Verification (SIMULATED_MOCK)
            <span className="mx-2" aria-hidden="true">·</span>
            No live banking funds moved
          </p>
          <p className="text-[#94A3B8]">Local persistent workspace · Server-authoritative rules</p>
        </div>
      </footer>
    </div>
  );
}
