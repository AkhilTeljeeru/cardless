import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  canAccessRoute,
  canDecideWithdrawalApplication,
  canViewHomeBranchDashboard,
  filterApplicationsForRole,
  getDefaultRouteForRole,
  getNavItemsForRole,
  isSelfApprovalAttempt,
  mapPathToRoute,
  type RoutedApplicationScope,
} from '../src/lib/rbac.ts';

describe('SecureCross Role-Based Access & Home Branch Routing', () => {
  const sampleApps: RoutedApplicationScope[] = [
    {
      applicationId: 'wapp-001',
      submitterUid: 'uid-nonhome-a',
      homeBranchId: 'br-mum-hq',
      requestingBranchId: 'br-hyd-hit',
      status: 'Pending Home-Branch Approval',
    },
    {
      applicationId: 'wapp-002',
      submitterUid: 'uid-nonhome-b',
      homeBranchId: 'br-blr-mg',
      requestingBranchId: 'br-hyd-hit',
      status: 'Pending Home-Branch Approval',
    },
  ];

  // Test 1: Non-Home Branch Officer logs in. Home Branch approval dashboard is not visible.
  it('Test 1: hides Home Branch dashboard and controls from Non-Home Branch Officer', () => {
    const nav = getNavItemsForRole('non_home_branch_officer', true);
    expect(nav.some((n) => n.key.startsWith('home-branch'))).toBe(false);
    expect(canViewHomeBranchDashboard('non_home_branch_officer', true)).toBe(false);
    expect(canAccessRoute('non_home_branch_officer', 'home-branch', true)).toBe(false);
    expect(canAccessRoute('non_home_branch_officer', 'home-branch-pending', true)).toBe(false);
    expect(canAccessRoute('non_home_branch_officer', 'home-branch-history', true)).toBe(false);
    expect(canAccessRoute('non_home_branch_officer', 'withdrawals', true)).toBe(true);
    expect(canAccessRoute('non_home_branch_officer', 'dashboard', true)).toBe(true);
  });

  // Test 2: Home Branch Officer logs in. Only authorized Home Branch dashboard and approval functionality are visible.
  it('Test 2: restricts Home Branch Officer to authorized Home Branch dashboard & assigned branch', () => {
    const nav = getNavItemsForRole('home_branch_officer', true);
    expect(nav.map((n) => n.key)).toEqual([
      'home-branch',
      'home-branch-pending',
      'home-branch-history',
      'audit',
    ]);
    expect(getDefaultRouteForRole('home_branch_officer', true)).toBe('home-branch');
    expect(canAccessRoute('home_branch_officer', 'withdrawals', true)).toBe(false);
    expect(canAccessRoute('home_branch_officer', 'admin-roles', true)).toBe(false);

    const visible = filterApplicationsForRole(
      { uid: 'uid-hb-mum', role: 'home_branch_officer', homeBranchId: 'br-mum-hq' },
      sampleApps
    );
    expect(visible.map((a) => a.applicationId)).toEqual(['wapp-001']);
  });

  // Test 3: Non-Home Branch submits a valid withdrawal application. Request appears only in correct Home Branch pending queue.
  it('Test 3: routes submitted request strictly to matching Home Branch and hides from other branches', () => {
    const mumQueue = filterApplicationsForRole(
      { uid: 'uid-hb-mum', role: 'home_branch_officer', homeBranchId: 'br-mum-hq' },
      sampleApps
    );
    const blrQueue = filterApplicationsForRole(
      { uid: 'uid-hb-blr', role: 'home_branch_officer', homeBranchId: 'br-blr-mg' },
      sampleApps
    );
    expect(mumQueue.map((a) => a.applicationId)).toEqual(['wapp-001']);
    expect(blrQueue.map((a) => a.applicationId)).toEqual(['wapp-002']);
  });

  // Test 4: Home Branch approves the request (non-submitter, matching branch).
  it('Test 4: allows authorized Home Branch Officer (different from submitter) to approve request', () => {
    const result = canDecideWithdrawalApplication(
      { uid: 'uid-hb-mum', role: 'home_branch_officer', homeBranchId: 'br-mum-hq' },
      sampleApps[0]
    );
    expect(result.allowed).toBe(true);
  });

  // Test 5: Blocks self-approval even for super_admin, and blocks cross-branch Home Branch approval.
  it('Test 5: blocks self-approval (including super_admin) and cross-branch decisions', () => {
    expect(isSelfApprovalAttempt({ uid: 'uid-nonhome-a' }, sampleApps[0])).toBe(true);

    const selfAttempt = canDecideWithdrawalApplication(
      { uid: 'uid-nonhome-a', role: 'super_admin' },
      sampleApps[0]
    );
    expect(selfAttempt.allowed).toBe(false);
    expect(selfAttempt.reasonCode).toBe('SELF_APPROVAL_BLOCKED');

    const crossBranch = canDecideWithdrawalApplication(
      { uid: 'uid-hb-blr', role: 'home_branch_officer', homeBranchId: 'br-blr-mg' },
      sampleApps[0]
    );
    expect(crossBranch.allowed).toBe(false);
    expect(crossBranch.reasonCode).toBe('HOME_BRANCH_MISMATCH');

    const nonHomeAttempt = canDecideWithdrawalApplication(
      { uid: 'uid-nonhome-other', role: 'non_home_branch_officer' },
      sampleApps[0]
    );
    expect(nonHomeAttempt.allowed).toBe(false);
    expect(nonHomeAttempt.reasonCode).toBe('FORBIDDEN_ROLE');
  });

  // Test 6: Direct URL access to /home-branch by unauthorized user is denied.
  it('Test 6: maps /home-branch* paths and denies direct URL access for unauthorized roles', () => {
    expect(mapPathToRoute('/home-branch')).toBe('home-branch');
    expect(mapPathToRoute('/home-branch/pending')).toBe('home-branch-pending');
    expect(mapPathToRoute('/home-branch/history')).toBe('home-branch-history');
    expect(mapPathToRoute('/admin/roles')).toBe('admin-roles');

    expect(canAccessRoute('non_home_branch_officer', 'home-branch', true)).toBe(false);
    expect(canAccessRoute('bank_admin', 'home-branch', true)).toBe(false);
    expect(canAccessRoute('non_home_branch_officer', 'home-branch', false)).toBe(false);
  });

  // Test 7: Empty queue returns empty array (no fabricated requests).
  it('Test 7: returns empty array when no withdrawal applications exist', () => {
    expect(
      filterApplicationsForRole(
        { uid: 'uid-hb-mum', role: 'home_branch_officer', homeBranchId: 'br-mum-hq' },
        []
      )
    ).toEqual([]);
  });

  // Test 8: Google Sign-In is completely absent from src/.
  it('Test 8: verifies zero Google Sign-In / OAuth UI references remain in src/', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
      }
    };
    walk(srcRoot);

    const forbidden = /signInWithGoogle|GoogleAuthProvider|googleAuthProvider|Sign In with Google|with Google/i;
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      expect(forbidden.test(content), `Found Google sign-in reference in ${file}`).toBe(false);
    }
  });

  // Test 9: Generic Shield icon placeholder is removed from brand headers in App.tsx & AuthModal.tsx.
  it('Test 9: verifies generic Shield icon placeholder is not used as SecureCross brand mark', () => {
    const appContent = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    const authContent = fs.readFileSync(path.resolve(process.cwd(), 'src/components/AuthModal.tsx'), 'utf8');
    expect(appContent.includes('<Shield ')).toBe(false);
    expect(authContent.includes('<Shield ')).toBe(false);
    expect(appContent.includes('SecureCross')).toBe(true);
    expect(authContent.includes('SecureCross')).toBe(true);
  });
});
