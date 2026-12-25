import { describe, expect, it } from 'vitest';
import { PocStore } from '../server/pocStore.ts';

describe('SecureCross POC 6-Stage Withdrawal Workflow & 7-Scenario Suite', () => {
  it('starts completely empty with zero preloaded banks, branches, customers, requests, or approvals', () => {
    const store = new PocStore({ persist: false });
    const overview = store.getOverview();
    expect(overview.stats.bankCount).toBe(0);
    expect(overview.stats.branchCount).toBe(0);
    expect(overview.stats.testCustomerCount).toBe(0);
    expect(overview.stats.totalRequests).toBe(0);
    expect(overview.stats.approvedRequests).toBe(0);
    expect(overview.recentActivity).toEqual([]);
  });

  it('executes all 7 required POC scenarios accurately inside an isolated sandbox', () => {
    const store = new PocStore({ persist: false });
    const run = store.runPocTestSuite();
    expect(run.totalCount).toBe(7);
    expect(run.passedCount).toBe(7);
    expect(run.results.every((r) => r.passed)).toBe(true);
    // Sandbox must NOT pollute active bank/branch/request lists
    expect(store.listBanks()).toHaveLength(0);
    expect(store.listBranches()).toHaveLength(0);
    expect(store.listWithdrawalRequests()).toHaveLength(0);
  });

  it('enforces bank-configurable policy limits instead of a hardcoded ₹50,000 limit', () => {
    const store = new PocStore({ persist: false });
    const bank = store.createBank({
      legalName: 'Alpha Regional Bank',
      tradeName: 'Alpha Bank',
      swiftBic: 'ALPHINBBXXX',
      perTransactionLimit: 8000,
      dailyLimit: 12000,
      manualReviewThreshold: 6000,
      maxDailyCount: 2,
    });
    const home = store.createBranch({
      bankId: bank.bankId,
      branchCode: 'A-HOME',
      branchName: 'Alpha Home Branch',
      city: 'Pune',
      routingCode: 'ALPH0000101',
      branchType: 'Home',
    });
    const visit = store.createBranch({
      bankId: bank.bankId,
      branchCode: 'A-VIS',
      branchName: 'Alpha Visiting Branch',
      city: 'Nashik',
      routingCode: 'ALPH0000202',
      branchType: 'Visiting',
    });
    const cust = store.createTestCustomer({
      customerRef: 'ALPHA-C1',
      fullName: 'Alpha Test User',
      bankId: bank.bankId,
      homeBranchId: home.branchId,
      availableBalance: 90000,
    });

    // ₹9,000 is far below ₹50k but exceeds Alpha Bank's configured ₹8,000 per-txn limit
    let req = store.initiateWithdrawal({
      bankId: bank.bankId,
      visitingBranchId: visit.branchId,
      customerRef: cust.customerRef,
      amount: 9000,
    });
    req = store.verifyIdentity(req.requestId, { scenario: 'PASS' });
    req = store.validateHomeBranch(req.requestId);
    req = store.runRiskChecksAndSubmit(req.requestId);
    expect(req.status).toBe('Rejected');
    expect(req.riskChecks.find((c) => c.checkKey === 'per_txn_limit')?.status).toBe('FAIL');

    // Raising the bank policy allows the same amount
    store.updateBankPolicy(bank.bankId, {
      perTransactionLimit: 10000,
      dailyLimit: 20000,
      manualReviewThreshold: 7000,
      maxDailyCount: 3,
      allowCrossBranch: true,
    });
    let req2 = store.initiateWithdrawal({
      bankId: bank.bankId,
      visitingBranchId: visit.branchId,
      customerRef: cust.customerRef,
      amount: 9000,
    });
    req2 = store.verifyIdentity(req2.requestId, { scenario: 'PASS' });
    req2 = store.validateHomeBranch(req2.requestId);
    req2 = store.runRiskChecksAndSubmit(req2.requestId);
    expect(req2.status).toBe('Awaiting approval');
    expect(req2.submittedToHomeBranch).toBe(true);
  });

  it('requires explicit Stage 6 completion after Stage 5 approval and rejects premature completion', () => {
    const store = new PocStore({ persist: false });
    const bank = store.createBank({
      legalName: 'Beta Bank Ltd.',
      tradeName: 'Beta Bank',
      swiftBic: 'BETAINBBXXX',
    });
    const home = store.createBranch({
      bankId: bank.bankId,
      branchCode: 'B-HOME',
      branchName: 'Beta Home',
      city: 'Delhi',
      routingCode: 'BETA0000101',
      branchType: 'Home',
    });
    const visit = store.createBranch({
      bankId: bank.bankId,
      branchCode: 'B-VIS',
      branchName: 'Beta Visit',
      city: 'Jaipur',
      routingCode: 'BETA0000202',
      branchType: 'Visiting',
    });
    const cust = store.createTestCustomer({
      customerRef: 'BETA-01',
      fullName: 'Beta Tester',
      bankId: bank.bankId,
      homeBranchId: home.branchId,
      availableBalance: 50000,
    });

    let req = store.initiateWithdrawal({
      bankId: bank.bankId,
      visitingBranchId: visit.branchId,
      customerRef: cust.customerRef,
      amount: 3000,
    });
    req = store.verifyIdentity(req.requestId, { scenario: 'PASS' });
    req = store.validateHomeBranch(req.requestId);
    req = store.runRiskChecksAndSubmit(req.requestId);

    // Cannot complete before approval
    expect(() => store.completeRequest(req.requestId)).toThrow(/Approved/i);

    req = store.decideRequest(req.requestId, { decision: 'APPROVE', reviewerRef: 'HB-Officer-1' });
    expect(req.status).toBe('Approved');
    expect(req.completedAt).toBeUndefined();

    req = store.completeRequest(req.requestId);
    expect(req.status).toBe('Completed');
    expect(req.disbursementMode).toBe('SIMULATED_ONLY');
    expect(req.completedAt).toBeTruthy();
  });
});
