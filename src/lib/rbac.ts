export type UserRole =
  | 'non_home_branch_officer'
  | 'home_branch_officer'
  | 'bank_admin'
  | 'super_admin';

export type AppRouteKey =
  | 'dashboard'
  | 'withdrawals'
  | 'home-branch'
  | 'home-branch-pending'
  | 'home-branch-history'
  | 'transactions'
  | 'banks'
  | 'audit'
  | 'admin-roles';

export interface RoleActor {
  uid: string;
  email?: string | null;
  role: UserRole;
  homeBranchId?: string | null;
  bankId?: string | null;
}

export interface RoutedApplicationScope {
  applicationId: string;
  submitterUid: string;
  homeBranchId: string;
  requestingBranchId: string;
  status: string;
}

export interface NavItemConfig {
  key: AppRouteKey;
  label: string;
  path: string;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  non_home_branch_officer: 'Non-Home Branch Officer',
  home_branch_officer: 'Home Branch Officer',
  bank_admin: 'Bank Administrator',
  super_admin: 'Super Administrator',
};

export const ROUTE_PATHS: Record<AppRouteKey, string> = {
  dashboard: '/',
  withdrawals: '/withdrawals',
  'home-branch': '/home-branch',
  'home-branch-pending': '/home-branch/pending',
  'home-branch-history': '/home-branch/history',
  transactions: '/transactions',
  banks: '/banks',
  audit: '/audit',
  'admin-roles': '/admin/roles',
};

export function mapPathToRoute(pathname: string): AppRouteKey {
  const clean = pathname.replace(/\/+$/, '') || '/';
  switch (clean) {
    case '/':
    case '/dashboard':
      return 'dashboard';
    case '/withdrawals':
      return 'withdrawals';
    case '/home-branch':
      return 'home-branch';
    case '/home-branch/pending':
      return 'home-branch-pending';
    case '/home-branch/history':
      return 'home-branch-history';
    case '/transactions':
      return 'transactions';
    case '/banks':
      return 'banks';
    case '/audit':
      return 'audit';
    case '/admin/roles':
      return 'admin-roles';
    default:
      return 'dashboard';
  }
}

export function getDefaultRouteForRole(role: UserRole, signedIn: boolean): AppRouteKey {
  if (!signedIn) return 'dashboard';
  if (role === 'home_branch_officer') return 'home-branch';
  return 'dashboard';
}

export function canViewHomeBranchDashboard(role: UserRole, signedIn: boolean): boolean {
  if (!signedIn) return false;
  return role === 'home_branch_officer' || role === 'super_admin';
}

export function canAccessRoute(role: UserRole, route: AppRouteKey, signedIn: boolean): boolean {
  if (!signedIn) {
    return route === 'dashboard' || route === 'banks';
  }

  switch (route) {
    case 'home-branch':
    case 'home-branch-pending':
    case 'home-branch-history':
      return canViewHomeBranchDashboard(role, true);

    case 'admin-roles':
      return role === 'super_admin';

    case 'withdrawals':
      return role === 'non_home_branch_officer' || role === 'super_admin';

    case 'transactions':
      return role === 'non_home_branch_officer' || role === 'bank_admin' || role === 'super_admin';

    case 'dashboard':
      return role !== 'home_branch_officer';

    case 'banks':
      return role === 'non_home_branch_officer' || role === 'bank_admin' || role === 'super_admin';

    case 'audit':
      return true;

    default:
      return false;
  }
}

export function getNavItemsForRole(role: UserRole, signedIn: boolean): NavItemConfig[] {
  if (!signedIn) {
    return [
      { key: 'dashboard', label: 'Dashboard', path: ROUTE_PATHS.dashboard },
      { key: 'banks', label: 'Banks Directory', path: ROUTE_PATHS.banks },
    ];
  }

  switch (role) {
    case 'home_branch_officer':
      return [
        { key: 'home-branch', label: 'Home Branch Dashboard', path: ROUTE_PATHS['home-branch'] },
        { key: 'home-branch-pending', label: 'Pending Requests', path: ROUTE_PATHS['home-branch-pending'] },
        { key: 'home-branch-history', label: 'Approval History', path: ROUTE_PATHS['home-branch-history'] },
        { key: 'audit', label: 'Security Audit', path: ROUTE_PATHS.audit },
      ];

    case 'bank_admin':
      return [
        { key: 'dashboard', label: 'Bank Dashboard', path: ROUTE_PATHS.dashboard },
        { key: 'banks', label: 'Branch & Bank Directory', path: ROUTE_PATHS.banks },
        { key: 'transactions', label: 'Withdrawal Monitoring', path: ROUTE_PATHS.transactions },
        { key: 'audit', label: 'Audit Reports', path: ROUTE_PATHS.audit },
      ];

    case 'super_admin':
      return [
        { key: 'dashboard', label: 'Platform Dashboard', path: ROUTE_PATHS.dashboard },
        { key: 'home-branch', label: 'Home Branch Dashboard', path: ROUTE_PATHS['home-branch'] },
        { key: 'home-branch-pending', label: 'Pending Requests', path: ROUTE_PATHS['home-branch-pending'] },
        { key: 'home-branch-history', label: 'Approval History', path: ROUTE_PATHS['home-branch-history'] },
        { key: 'withdrawals', label: 'New Withdrawal', path: ROUTE_PATHS.withdrawals },
        { key: 'transactions', label: 'Transactions', path: ROUTE_PATHS.transactions },
        { key: 'banks', label: 'Bank Management', path: ROUTE_PATHS.banks },
        { key: 'admin-roles', label: 'User & Role Management', path: ROUTE_PATHS['admin-roles'] },
        { key: 'audit', label: 'Audit Monitoring', path: ROUTE_PATHS.audit },
      ];

    case 'non_home_branch_officer':
    default:
      return [
        { key: 'dashboard', label: 'Dashboard', path: ROUTE_PATHS.dashboard },
        { key: 'withdrawals', label: 'New Withdrawal', path: ROUTE_PATHS.withdrawals },
        { key: 'transactions', label: 'Transactions', path: ROUTE_PATHS.transactions },
        { key: 'banks', label: 'Banks Directory', path: ROUTE_PATHS.banks },
        { key: 'audit', label: 'Security Audit', path: ROUTE_PATHS.audit },
      ];
  }
}

export function isSelfApprovalAttempt(
  actor: Pick<RoleActor, 'uid'>,
  app: Pick<RoutedApplicationScope, 'submitterUid'>
): boolean {
  return Boolean(actor.uid && app.submitterUid && actor.uid === app.submitterUid);
}

export function canDecideWithdrawalApplication(
  actor: RoleActor,
  app: RoutedApplicationScope
): { allowed: boolean; reasonCode?: string; message?: string } {
  if (app.status !== 'Pending Home-Branch Approval') {
    return {
      allowed: false,
      reasonCode: 'INVALID_STATUS',
      message: 'Only applications pending Home-Branch approval can be decided.',
    };
  }

  if (actor.role !== 'home_branch_officer' && actor.role !== 'super_admin') {
    return {
      allowed: false,
      reasonCode: 'FORBIDDEN_ROLE',
      message: 'Only authorized Home Branch Officers may approve or reject requests.',
    };
  }

  // Strictly block self-approval across ALL roles including administrators.
  if (isSelfApprovalAttempt(actor, app)) {
    return {
      allowed: false,
      reasonCode: 'SELF_APPROVAL_BLOCKED',
      message: 'The submitting officer cannot approve or reject their own withdrawal application.',
    };
  }

  if (actor.role === 'home_branch_officer') {
    if (!actor.homeBranchId || actor.homeBranchId !== app.homeBranchId) {
      return {
        allowed: false,
        reasonCode: 'HOME_BRANCH_MISMATCH',
        message: 'You are not authorized to decide requests routed to a different Home Branch.',
      };
    }
  }

  return { allowed: true };
}

export function filterApplicationsForRole<T extends RoutedApplicationScope>(
  actor: RoleActor,
  applications: T[]
): T[] {
  if (actor.role === 'super_admin') {
    return applications;
  }
  if (actor.role === 'home_branch_officer') {
    if (!actor.homeBranchId) return [];
    return applications.filter((a) => a.homeBranchId === actor.homeBranchId);
  }
  if (actor.role === 'non_home_branch_officer') {
    return applications.filter((a) => a.submitterUid === actor.uid);
  }
  return [];
}

export function mapRoleToWsRole(
  role: UserRole
): 'home_branch' | 'non_home_branch' | 'platform_admin' {
  if (role === 'super_admin') return 'platform_admin';
  if (role === 'home_branch_officer') return 'home_branch';
  return 'non_home_branch';
}
