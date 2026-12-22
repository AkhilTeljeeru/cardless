import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Bell,
  Building2,
  ClipboardCheck,
  ClipboardList,
  Database,
  History,
  Landmark,
  LayoutDashboard,
  Lock,
  LogIn,
  LogOut,
  Menu,
  Trash2,
  UserCog,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  authenticatedFetch,
  getAccessToken,
  logoutFromBackend,
  refreshSession,
  type AuthUser,
} from './lib/authClient.ts';
import {
  fetchAllBankApplicationsForAdmin,
  fetchAllBankBranches,
  fetchAllStaffRoles,
  fetchApprovedDirectoryBanks,
  fetchMyBankApplications,
  fetchMyMemberships,
  fetchNotifications,
  fetchSecurityAuditEvents,
  fetchTransactions,
  fetchWithdrawalApplications,
  markNotificationRead,
  resetDevelopmentData,
  resolveEffectiveUserRole,
  seedDemoDirectoryBanks,
} from './lib/apiRepo.ts';
import {
  NotificationStreamClient,
  type NotificationConnectionState,
} from './lib/notifications.ts';
import {
  ROLE_LABELS,
  ROUTE_PATHS,
  canAccessRoute,
  canViewHomeBranchDashboard,
  getDefaultRouteForRole,
  getNavItemsForRole,
  mapPathToRoute,
  mapRoleToWsRole,
  type AppRouteKey,
  type UserRole,
} from './lib/rbac.ts';
import type {
  AppNotification,
  BankApplication,
  BankMembership,
  DirectoryBank,
  SecurityAuditEvent,
  StaffRoleProfile,
  WithdrawalApplication,
  WithdrawalTransaction,
} from './types/domain.ts';
import { DashboardView } from './components/DashboardView.tsx';
import {
  WithdrawalWorkflowView,
  type DynamicBranchOption,
} from './components/WithdrawalWorkflowView.tsx';
import { HomeBranchDashboardView } from './components/HomeBranchDashboardView.tsx';
import { TransactionsView } from './components/TransactionsView.tsx';
import { BanksDirectoryView } from './components/BanksDirectoryView.tsx';
import { SecurityAuditView } from './components/SecurityAuditView.tsx';
import { RoleManagementView } from './components/RoleManagementView.tsx';
import { AuthModal } from './components/AuthModal.tsx';

const ROUTE_ICONS: Record<AppRouteKey, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  withdrawals: ArrowLeftRight,
  'home-branch': Landmark,
  'home-branch-pending': ClipboardCheck,
  'home-branch-history': History,
  transactions: History,
  banks: Building2,
  audit: ClipboardList,
  'admin-roles': UserCog,
};

const ROUTE_LABELS: Record<AppRouteKey, string> = {
  dashboard: 'Dashboard',
  withdrawals: 'New Withdrawal',
  'home-branch': 'Home Branch Dashboard',
  'home-branch-pending': 'Pending Requests',
  'home-branch-history': 'Approval History',
  transactions: 'Transactions',
  banks: 'Banks Directory',
  audit: 'Security Audit',
  'admin-roles': 'User & Role Management',
};

export default function App() {
  const [activeRoute, setActiveRoute] = useState<AppRouteKey>(() =>
    typeof window !== 'undefined' ? mapPathToRoute(window.location.pathname) : 'dashboard'
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [roleReady, setRoleReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  // Authenticated role context
  const [memberships, setMemberships] = useState<BankMembership[]>([]);
  const [allStaffRoles, setAllStaffRoles] = useState<StaffRoleProfile[]>([]);

  // Backend direct-URL guard feedback for /home-branch*
  const [homeBranchBackendDenied, setHomeBranchBackendDenied] = useState<string | null>(null);

  const [directoryBanks, setDirectoryBanks] = useState<DirectoryBank[]>([]);
  const [availableBranches, setAvailableBranches] = useState<DynamicBranchOption[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(true);
  const [branchesError, setBranchesError] = useState<string | null>(null);
  const [selectedBranchId, setSelectedBranchId] = useState('');

  const [myApplications, setMyApplications] = useState<BankApplication[]>([]);
  const [allApplications, setAllApplications] = useState<BankApplication[]>([]);
  const [withdrawalApplications, setWithdrawalApplications] = useState<WithdrawalApplication[]>([]);
  const [transactions, setTransactions] = useState<WithdrawalTransaction[]>([]);
  const [auditEvents, setAuditEvents] = useState<SecurityAuditEvent[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  const [notifOpen, setNotifOpen] = useState(false);
  const [wsState, setWsState] = useState<NotificationConnectionState>('offline');
  const notifContainerRef = useRef<HTMLDivElement | null>(null);

  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [adminBusy, setAdminBusy] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const resolvedAccess = useMemo(
    () =>
      resolveEffectiveUserRole({
        user,
        memberships,
      }),
    [user, memberships]
  );

  const effectiveRole: UserRole = resolvedAccess.role;
  const isSuperAdmin = Boolean(user) && effectiveRole === 'super_admin';
  const authorizedHomeBranchId = resolvedAccess.homeBranchId;
  const authorizedHomeBranchName = resolvedAccess.homeBranchName;
  const canViewHomeBranch = canViewHomeBranchDashboard(effectiveRole, Boolean(user));

  const navItems = useMemo(
    () => getNavItemsForRole(effectiveRole, Boolean(user)),
    [effectiveRole, user]
  );

  const selectedBranch = useMemo(
    () => availableBranches.find((b) => b.branchId === selectedBranchId) || null,
    [availableBranches, selectedBranchId]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const pendingHomeApprovalsCount = useMemo(
    () =>
      canViewHomeBranch
        ? withdrawalApplications.filter((a) => a.status === 'Pending Home-Branch Approval').length
        : 0,
    [canViewHomeBranch, withdrawalApplications]
  );

  // Sync browser back/forward navigation with activeRoute
  useEffect(() => {
    const onPopState = () => {
      setActiveRoute(mapPathToRoute(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((route: AppRouteKey) => {
    setActiveRoute(route);
    setMobileMenuOpen(false);
    const targetPath = ROUTE_PATHS[route];
    if (typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const restored = await refreshSession();
      if (cancelled) return;
      setUser(restored);
      if (!restored) {
        setMemberships([]);
        setAllStaffRoles([]);
        setRoleReady(true);
      } else {
        setRoleReady(false);
      }
      setAuthReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleOutside = (ev: MouseEvent) => {
      if (notifContainerRef.current && !notifContainerRef.current.contains(ev.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Load user memberships whenever signed-in user changes
  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;
    (async () => {
      try {
        const memberList = await fetchMyMemberships().catch(() => []);
        if (!cancelled) {
          setMemberships(memberList);
        }
      } finally {
        if (!cancelled) setRoleReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  // Redirect Home Branch Officer from root '/' directly to their Home Branch dashboard
  useEffect(() => {
    if (!roleReady || !user) return;
    if (effectiveRole === 'home_branch_officer' && activeRoute === 'dashboard') {
      navigate('home-branch');
    }
  }, [roleReady, user, effectiveRole, activeRoute, navigate]);

  const isHomeBranchRoute =
    activeRoute === 'home-branch' ||
    activeRoute === 'home-branch-pending' ||
    activeRoute === 'home-branch-history';

  // Enforce backend authorization when accessing any Home Branch route directly via URL
  useEffect(() => {
    if (!authReady || !roleReady || !isHomeBranchRoute) {
      setHomeBranchBackendDenied(null);
      return;
    }
    if (!user) {
      setHomeBranchBackendDenied('Authentication required. Sign in as an authorized Home Branch Officer.');
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const resp = await authenticatedFetch('/api/v1/home-branch/applications', {
          method: 'GET',
        });
        if (!resp.ok) {
          const json = (await resp.json().catch(() => ({}))) as { error?: string };
          if (!cancelled) {
            setHomeBranchBackendDenied(
              json.error ||
                'Access denied by server. Only authorized Home Branch Officers may access this route.'
            );
          }
        } else if (!cancelled) {
          setHomeBranchBackendDenied(null);
        }
      } catch {
        if (!cancelled && !canViewHomeBranch) {
          setHomeBranchBackendDenied(
            'Access denied. Only authorized Home Branch Officers may access this route.'
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, roleReady, isHomeBranchRoute, user, canViewHomeBranch]);

  const loadData = useCallback(async () => {
    setLoadingData(true);
    setBranchesLoading(true);
    setBranchesError(null);
    try {
      const banks = await fetchApprovedDirectoryBanks(isSuperAdmin);
      setDirectoryBanks(banks);

      try {
        const branchList = await fetchAllBankBranches(banks);
        setAvailableBranches(branchList);
        setSelectedBranchId((prev) =>
          prev && branchList.some((b) => b.branchId === prev) ? prev : ''
        );
      } catch (brErr) {
        setAvailableBranches([]);
        setBranchesError(
          brErr instanceof Error ? brErr.message : 'Unable to load approved branches.'
        );
      } finally {
        setBranchesLoading(false);
      }

      if (user) {
        const [txs, events, mine, wApps, notifs] = await Promise.all([
          fetchTransactions(),
          fetchSecurityAuditEvents(),
          fetchMyBankApplications(),
          fetchWithdrawalApplications(),
          fetchNotifications(),
        ]);
        setTransactions(txs);
        setAuditEvents(events);
        setMyApplications(mine);
        setWithdrawalApplications(wApps);
        setNotifications(notifs);
        if (isSuperAdmin) {
          const [allApps, roles] = await Promise.all([
            fetchAllBankApplicationsForAdmin(),
            fetchAllStaffRoles().catch(() => []),
          ]);
          setAllApplications(allApps);
          setAllStaffRoles(roles);
        } else {
          setAllApplications([]);
          setAllStaffRoles([]);
        }
      } else {
        setTransactions([]);
        setAuditEvents([]);
        setMyApplications([]);
        setAllApplications([]);
        setWithdrawalApplications([]);
        setNotifications([]);
        setAllStaffRoles([]);
      }
    } catch (err) {
      console.error('Data load error:', err);
    } finally {
      setLoadingData(false);
    }
  }, [user, effectiveRole, isSuperAdmin, authorizedHomeBranchId]);

  useEffect(() => {
    if (!authReady || !roleReady) return;
    void loadData();
  }, [authReady, roleReady, loadData]);

  // Persistent authenticated WebSocket notifications with polling fallback
  useEffect(() => {
    if (!user || !roleReady) {
      setWsState('offline');
      return;
    }

    const client = new NotificationStreamClient({
      uid: user.uid,
      role: mapRoleToWsRole(effectiveRole),
      branchId:
        effectiveRole === 'home_branch_officer'
          ? authorizedHomeBranchId || ''
          : selectedBranchId || 'unassigned',
      getAuthToken: async () => getAccessToken(),
      onStateChange: setWsState,
      onEvent: (event) => {
        setNotifications((prev) => {
          if (prev.some((n) => n.notificationId === event.notificationId)) return prev;
          return [event, ...prev];
        });
        void loadData();
      },
      onPollFallback: async () => {
        try {
          const [notifs, wApps] = await Promise.all([
            fetchNotifications(),
            fetchWithdrawalApplications(),
          ]);
          setNotifications(notifs);
          setWithdrawalApplications(wApps);
        } catch {
          // Ignore transient poll errors
        }
      },
    });

    client.start();
    return () => client.stop();
  }, [user, roleReady, effectiveRole, authorizedHomeBranchId, selectedBranchId, loadData]);

  const handleSignIn = () => {
    setAuthError(null);
    setAuthModalOpen(true);
  };

  const handleSignOut = async () => {
    setAuthError(null);
    await logoutFromBackend();
    setUser(null);
    setMemberships([]);
    setAllStaffRoles([]);
    setSelectedBranchId('');
    navigate('dashboard');
  };

  const handleMarkNotificationRead = async (notificationId: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.notificationId === notificationId ? { ...n, read: true } : n))
    );
    try {
      await markNotificationRead(notificationId);
    } catch {
      // Keep UI optimistic
    }
  };

  const handleSeedDevData = async () => {
    setAdminBusy(true);
    setBannerMessage(null);
    try {
      const count = await seedDemoDirectoryBanks();
      await loadData();
      setBannerMessage({
        type: 'ok',
        text: `Seeded ${count} reference banks into the directory (live banking APIs remain DISABLED).`,
      });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to seed reference data.',
      });
    } finally {
      setAdminBusy(false);
    }
  };

  const handleResetData = async () => {
    setAdminBusy(true);
    setBannerMessage(null);
    try {
      const result = await resetDevelopmentData();
      setSelectedBranchId('');
      setConfirmResetOpen(false);
      await loadData();
      setBannerMessage({
        type: 'ok',
        text: `Reset complete: removed ${result.deletedBanks} bank(s) and ${result.deletedApps} application(s).`,
      });
    } catch (err) {
      setBannerMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Reset failed.',
      });
    } finally {
      setAdminBusy(false);
    }
  };

  const renderBrandWordmark = () => (
    <span className="font-semibold text-base tracking-tight text-[#172554] whitespace-nowrap">
      SecureCross
    </span>
  );

  const renderSidebarFooter = () => (
    <div className="p-4 border-t border-[#E2E8F0] space-y-2.5">
      {user ? (
        <>
          <div className="text-xs">
            <p className="font-semibold text-[#172554] truncate">
              {user.displayName || user.email}
            </p>
            <p className="text-[#64748B] truncate mt-0.5">{user.email}</p>
            <p className="text-[#2563EB] font-medium mt-0.5">
              {ROLE_LABELS[effectiveRole]}
            </p>
            {effectiveRole === 'home_branch_officer' && (
              <p className="text-[#64748B] truncate mt-0.5">
                Branch: {authorizedHomeBranchName || authorizedHomeBranchId || 'Unassigned'}
              </p>
            )}
          </div>

          {isSuperAdmin && (
            <div className="pt-2 border-t border-[#E2E8F0] space-y-1.5">
              <button
                type="button"
                disabled={adminBusy}
                onClick={handleSeedDevData}
                className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#2563EB] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                <Database className="w-3.5 h-3.5" />
                Seed Dev Test Data
              </button>
              {!confirmResetOpen ? (
                <button
                  type="button"
                  disabled={adminBusy}
                  onClick={() => setConfirmResetOpen(true)}
                  className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Reset Data
                </button>
              ) : (
                <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-2.5 space-y-2 text-[11px] text-[#991B1B]">
                  <p>Delete directory banks and onboarding applications?</p>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={adminBusy}
                      onClick={handleResetData}
                      className="flex-1 py-1.5 rounded bg-[#DC2626] text-white font-medium cursor-pointer"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetOpen(false)}
                      className="flex-1 py-1.5 rounded bg-white border border-[#FCA5A5] text-[#172554] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleSignOut}
            className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#172554] bg-white border border-[#E2E8F0] rounded-lg hover:bg-[#F8FAFC] transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            Sign Out
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={handleSignIn}
          className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-lg hover:bg-[#1D4ED8] transition-colors cursor-pointer"
        >
          <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
          Sign In
        </button>
      )}
    </div>
  );

  const renderAccessDenied = (reason: string) => {
    const safeDefault = getDefaultRouteForRole(effectiveRole, Boolean(user));
    return (
      <div className="bg-white border border-[#FECACA] rounded-xl p-10 text-center space-y-4 max-w-lg mx-auto">
        <div className="w-12 h-12 rounded-full bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-semibold text-[#172554]">Access Denied</h2>
        <p className="text-sm text-[#64748B]">{reason}</p>
        <div className="flex flex-wrap justify-center gap-2 pt-2">
          {!user ? (
            <button
              type="button"
              onClick={handleSignIn}
              className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              Sign In
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate(safeDefault)}
              className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium cursor-pointer"
            >
              Return to {ROUTE_LABELS[safeDefault]}
            </button>
          )}
        </div>
      </div>
    );
  };

  const isRouteAllowed = canAccessRoute(effectiveRole, activeRoute, Boolean(user));

  return (
    <div className="min-h-screen w-full overflow-x-hidden flex bg-[#F5F7FB] text-[#172554]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-white border-r border-[#E2E8F0] sticky top-0 h-screen">
        <div className="h-16 px-5 flex items-center border-b border-[#E2E8F0]">
          {renderBrandWordmark()}
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Primary Navigation">
          {navItems.map(({ key, label }) => {
            const Icon = ROUTE_ICONS[key];
            const active = activeRoute === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => navigate(key)}
                className={`w-full min-h-[42px] flex items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#EFF6FF] text-[#2563EB]'
                    : 'text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#172554]'
                }`}
              >
                <span className="inline-flex items-center gap-3">
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </span>
                {(key === 'home-branch' || key === 'home-branch-pending') &&
                  pendingHomeApprovalsCount > 0 && (
                    <span className="font-mono text-[11px] font-semibold text-[#D97706]">
                      {pendingHomeApprovalsCount}
                    </span>
                  )}
              </button>
            );
          })}
        </nav>

        {renderSidebarFooter()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0F172A]/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-white h-full border-r border-[#E2E8F0] flex flex-col z-50">
            <div className="h-16 px-5 flex items-center justify-between border-b border-[#E2E8F0]">
              {renderBrandWordmark()}
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 text-[#64748B] hover:text-[#172554]"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems.map(({ key, label }) => {
                const Icon = ROUTE_ICONS[key];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => navigate(key)}
                    className={`w-full min-h-[44px] flex items-center justify-between gap-3 px-3 py-2.5 text-sm font-medium rounded-lg ${
                      activeRoute === key
                        ? 'bg-[#EFF6FF] text-[#2563EB]'
                        : 'text-[#64748B] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-3">
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{label}</span>
                    </span>
                    {(key === 'home-branch' || key === 'home-branch-pending') &&
                      pendingHomeApprovalsCount > 0 && (
                        <span className="font-mono text-xs font-semibold text-[#D97706]">
                          {pendingHomeApprovalsCount}
                        </span>
                      )}
                  </button>
                );
              })}
            </nav>
            {renderSidebarFooter()}
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-[#E2E8F0] px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-[#64748B] hover:text-[#172554] min-w-[44px] min-h-[44px] inline-flex items-center justify-center"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#64748B] hidden sm:inline whitespace-nowrap">SecureCross</span>
              <span className="text-[#CBD5E1] hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-semibold text-[#172554] truncate whitespace-nowrap">
                {ROUTE_LABELS[activeRoute]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-4 shrink-0">
            <div className="hidden md:flex items-center gap-1.5 text-xs text-[#64748B] max-w-[260px] truncate">
              <Building2 className="w-3.5 h-3.5 shrink-0 text-[#2563EB]" />
              <span className="truncate">
                {effectiveRole === 'home_branch_officer' && user
                  ? authorizedHomeBranchName || authorizedHomeBranchId || 'Unassigned Home Branch'
                  : selectedBranch
                  ? `${selectedBranch.branchName} (${selectedBranch.branchCode})`
                  : 'No branch selected'}
              </span>
            </div>

            {user && (
              <div className="relative" ref={notifContainerRef}>
                <button
                  type="button"
                  onClick={() => setNotifOpen((o) => !o)}
                  aria-label="Notifications"
                  className="relative min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#172554] cursor-pointer"
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#DC2626] text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="fixed sm:absolute right-3 sm:right-0 left-3 sm:left-auto top-16 sm:top-12 sm:w-80 bg-white border border-[#E2E8F0] rounded-xl shadow-xl z-40 overflow-hidden">
                    <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#172554]">Notifications</span>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                          wsState === 'live'
                            ? 'text-[#16A34A]'
                            : wsState === 'polling'
                            ? 'text-[#D97706]'
                            : 'text-[#64748B]'
                        }`}
                      >
                        {wsState === 'live' ? (
                          <Wifi className="w-3 h-3" />
                        ) : (
                          <WifiOff className="w-3 h-3" />
                        )}
                        {wsState === 'live'
                          ? 'Live'
                          : wsState === 'polling'
                          ? 'Polling'
                          : wsState === 'connecting'
                          ? 'Connecting'
                          : 'Offline'}
                      </span>
                    </div>

                    <div className="max-h-80 overflow-y-auto divide-y divide-[#F1F5F9]">
                      {notifications.length === 0 ? (
                        <div className="p-6 text-center text-xs text-[#64748B]">
                          No notifications yet.
                        </div>
                      ) : (
                        notifications.slice(0, 20).map((n) => (
                          <button
                            key={n.notificationId}
                            type="button"
                            onClick={() => {
                              void handleMarkNotificationRead(n.notificationId);
                              if (n.applicationId) {
                                if (canViewHomeBranch) {
                                  navigate('home-branch');
                                } else {
                                  navigate('withdrawals');
                                }
                                setNotifOpen(false);
                              }
                            }}
                            className={`w-full text-left px-4 py-3 hover:bg-[#F8FAFC] transition-colors cursor-pointer ${
                              !n.read ? 'bg-[#EFF6FF]/60' : ''
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-xs font-semibold text-[#172554]">{n.title}</span>
                              {!n.read && (
                                <span className="w-2 h-2 rounded-full bg-[#2563EB] shrink-0 mt-1" />
                              )}
                            </div>
                            <p className="text-xs text-[#64748B] mt-0.5 line-clamp-2">
                              {n.message}
                            </p>
                            <div className="font-mono text-[10px] text-[#94A3B8] mt-1">
                              {new Date(n.createdAt).toLocaleString()}
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {user ? (
              <span className="text-xs text-[#64748B] hidden xl:inline truncate max-w-[180px]">
                {user.email}
              </span>
            ) : (
              <button
                type="button"
                onClick={handleSignIn}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-lg hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                Sign In
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto space-y-5">
          {authError && (
            <div
              className="bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] rounded-lg px-4 py-3 text-sm"
              role="alert"
            >
              {authError}
            </div>
          )}

          {bannerMessage && (
            <div
              className={`rounded-lg px-4 py-3 text-sm border flex items-center justify-between gap-2 ${
                bannerMessage.type === 'ok'
                  ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
              }`}
              role="status"
            >
              <span>{bannerMessage.text}</span>
              <button
                type="button"
                onClick={() => setBannerMessage(null)}
                className="p-1 cursor-pointer"
                aria-label="Dismiss notice"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activeRoute === 'dashboard' &&
            (isRouteAllowed ? (
              <DashboardView
                userRole={effectiveRole}
                signedIn={Boolean(user)}
                canViewHomeBranch={canViewHomeBranch}
                transactions={transactions}
                approvedBanks={directoryBanks}
                bankApplications={isSuperAdmin ? allApplications : myApplications}
                withdrawalApplications={withdrawalApplications}
                onStartWithdrawal={() => navigate('withdrawals')}
                onOpenBanksDirectory={() => navigate('banks')}
                onOpenHomeBranch={() => navigate('home-branch')}
                onOpenTransactions={() => navigate('transactions')}
              />
            ) : (
              renderAccessDenied(
                'Home Branch Officers are routed to their dedicated Home Branch Approval Dashboard.'
              )
            ))}

          {activeRoute === 'withdrawals' &&
            (!user ? (
              <div className="bg-white border border-[#E2E8F0] rounded-xl p-10 text-center space-y-3">
                <h2 className="text-lg font-semibold text-[#172554]">Sign in required</h2>
                <p className="text-sm text-[#64748B] max-w-md mx-auto">
                  Sign in with your institutional email and password to start a cross-branch withdrawal session and submit verification requests.
                </p>
                <button
                  type="button"
                  onClick={handleSignIn}
                  className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  Sign In
                </button>
              </div>
            ) : isRouteAllowed ? (
              <WithdrawalWorkflowView
                operatorUid={user.uid}
                operatorEmail={user.email || ''}
                isAdmin={isSuperAdmin}
                branches={availableBranches}
                branchesLoading={branchesLoading}
                branchesError={branchesError}
                selectedBranchId={selectedBranchId}
                onSelectBranch={setSelectedBranchId}
                onOpenBanksDirectory={() => navigate('banks')}
                withdrawalApplications={withdrawalApplications}
                onRefreshData={loadData}
              />
            ) : (
              renderAccessDenied(
                'Only Non-Home Branch Officers (or Super Administrators) may initiate cross-branch withdrawal requests.'
              )
            ))}

          {isHomeBranchRoute &&
            (!canViewHomeBranch || homeBranchBackendDenied
              ? renderAccessDenied(
                  homeBranchBackendDenied ||
                    'Access denied. The Home Branch Approval Dashboard is restricted to authorized Home Branch Officers and Super Administrators.'
                )
              : (
                <HomeBranchDashboardView
                  currentUserUid={user?.uid || ''}
                  userRole={effectiveRole}
                  authorizedHomeBranchId={authorizedHomeBranchId}
                  authorizedHomeBranchName={authorizedHomeBranchName}
                  initialTab={activeRoute === 'home-branch-history' ? 'approved' : 'pending'}
                  applications={withdrawalApplications}
                  transactions={transactions}
                  onRefresh={loadData}
                />
              ))}

          {activeRoute === 'transactions' &&
            (isRouteAllowed ? (
              <TransactionsView
                transactions={transactions}
                loading={loadingData}
                onStartNew={() => navigate('withdrawals')}
              />
            ) : (
              renderAccessDenied('You do not have permission to view this ledger.')
            ))}

          {activeRoute === 'banks' &&
            (isRouteAllowed ? (
              <BanksDirectoryView
                userUid={user?.uid ?? null}
                userEmail={user?.email ?? null}
                isPlatformAdmin={isSuperAdmin}
                directoryBanks={directoryBanks}
                myApplications={myApplications}
                allApplications={allApplications}
                onRefresh={loadData}
                onRequireAuth={handleSignIn}
              />
            ) : (
              renderAccessDenied('Bank Directory access is restricted for your current role.')
            ))}

          {activeRoute === 'admin-roles' &&
            (isSuperAdmin ? (
              <RoleManagementView
                staffRoles={allStaffRoles}
                directoryBranches={availableBranches}
                onRefresh={loadData}
              />
            ) : (
              renderAccessDenied('User & Role Management is restricted to Super Administrators.')
            ))}

          {activeRoute === 'audit' &&
            (user ? (
              <SecurityAuditView events={auditEvents} loading={loadingData} />
            ) : (
              renderAccessDenied('Sign in with your institutional credentials to view security audit records.')
            ))}
        </main>
      </div>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(authenticatedUser) => {
          setUser(authenticatedUser);
          setRoleReady(false);
          setAuthReady(true);
        }}
      />
    </div>
  );
}
