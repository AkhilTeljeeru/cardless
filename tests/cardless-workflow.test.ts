import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { CardlessStore, CardlessError } from '../server/cardlessStore.ts';

function createFixtureStore() {
  const store = new CardlessStore({ persist: false });
  const fixtures = store.loadDemoFixtures();
  const accounts = store.listAccounts(fixtures.bank.bankId);
  const okAcc = accounts.find((a) => a.customerRef === 'DEMO-CUST-OK')!;
  const lowBalAcc = accounts.find((a) => a.customerRef === 'DEMO-CUST-LOWBAL')!;
  const frozenAcc = accounts.find((a) => a.customerRef === 'DEMO-CUST-FROZEN')!;
  const kycAcc = accounts.find((a) => a.customerRef === 'DEMO-CUST-KYC')!;
  const limitAcc = accounts.find((a) => a.customerRef === 'DEMO-CUST-LIMIT')!;
  const visOk = fixtures.visitingBranches.find((b) => b.branchCode === 'PNQ-VIS1')!;
  const visLow = fixtures.visitingBranches.find((b) => b.branchCode === 'BLR-LOW')!;
  return {
    store,
    bank: fixtures.bank,
    homeBranch: fixtures.homeBranch,
    visOk,
    visLow,
    okAcc,
    lowBalAcc,
    frozenAcc,
    kycAcc,
    limitAcc,
  };
}

function advanceThroughVerification(
  store: CardlessStore,
  bankId: string,
  accountId: string,
  visitingBranchId: string,
  amount: number
) {
  const created = store.createWithdrawalRequest({
    bankId,
    accountId,
    visitingBranchId,
    amount,
    customerConfirmed: true,
  });
  const reqId = created.withdrawal.requestId;
  store.tellerLookupAndValidate({
    qrOrReference: created.qrPayload,
    tellerBranchId: visitingBranchId,
    tellerRef: 'Teller-1',
  });
  store.verifyPhotoId(reqId, {
    tellerBranchId: visitingBranchId,
    photoIdMethod: 'Government Photo ID',
    idMatched: true,
    collectorConfirmedAsHolder: true,
  });
  const otpSent = store.sendMockOtp(reqId, { tellerBranchId: visitingBranchId });
  store.verifyMockOtp(reqId, {
    tellerBranchId: visitingBranchId,
    otpCode: otpSent.simulatedOtpForDemoOnly,
  });
  store.confirmBranchCash(reqId, { tellerBranchId: visitingBranchId });
  return { created, reqId, otpCode: otpSent.simulatedOtpForDemoOnly };
}

describe('SecureCross Cardless Cash Withdrawal POC Engine', () => {
  beforeEach(() => {
    vi.useRealTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts completely empty before opt-in fixtures are loaded', () => {
    const store = new CardlessStore({ persist: false });
    const overview = store.getOverview();
    expect(overview.bankCount).toBe(0);
    expect(overview.branchCount).toBe(0);
    expect(overview.accountCount).toBe(0);
    expect(overview.counts.total).toBe(0);
    expect(store.listWithdrawals()).toHaveLength(0);
  });

  it('executes the complete 11-step customer-to-teller withdrawal flow with charges, debit, and receipt', () => {
    const { store, bank, visOk, okAcc } = createFixtureStore();
    const initialAccBalance = okAcc.availableBalance;
    const initialBranchCash = visOk.availableCashBalance;

    // Configure sample bank fee & tax to verify charge breakdown math
    store.updateBankPolicy(bank.bankId, {
      serviceChargeFlat: 25,
      serviceChargePercent: 0,
      taxPercent: 18,
    });

    // Eligibility check
    const elig = store.evaluateEligibility({
      bankId: bank.bankId,
      accountId: okAcc.accountId,
      visitingBranchId: visOk.branchId,
      amount: 5000,
    });
    expect(elig.eligible).toBe(true);
    expect(elig.charges.serviceCharge).toBe(25);
    expect(elig.charges.taxAmount).toBe(4.5);
    expect(elig.charges.totalDebit).toBe(5029.5);

    // Stages 4-5: Token issuance requires explicit confirmation
    const created = store.createWithdrawalRequest({
      bankId: bank.bankId,
      accountId: okAcc.accountId,
      visitingBranchId: visOk.branchId,
      amount: 5000,
      customerConfirmed: true,
    });
    expect(created.withdrawal.status).toBe('Awaiting branch verification');
    expect(created.qrPayload).not.toContain(okAcc.customerDisplayName);
    expect(created.qrPayload).not.toContain(okAcc.maskedAccountNumber);

    // Sensitive fields stripped from public API view
    const rawView = created.withdrawal as unknown as Record<string, unknown>;
    expect(rawView.tokenHash).toBeUndefined();
    expect(rawView.tokenSignature).toBeUndefined();
    expect((created.withdrawal.identityCheck as unknown as Record<string, unknown>).otpHash).toBeUndefined();

    // Stages 6-8: Lookup, Photo ID, Mock OTP, Branch cash confirmation
    const reqId = created.withdrawal.requestId;
    const looked = store.tellerLookupAndValidate({
      qrOrReference: created.qrPayload,
      tellerBranchId: visOk.branchId,
      tellerRef: 'Teller-PNQ',
    });
    expect(looked.tokenCheck.tokenValidated).toBe(true);
    expect(looked.tokenCheck.validationMethod).toBe('QR_CRYPTOGRAPHIC');

    const afterId = store.verifyPhotoId(reqId, {
      tellerBranchId: visOk.branchId,
      photoIdMethod: 'Passport (Original)',
      idMatched: true,
      collectorConfirmedAsHolder: true,
    });
    expect(afterId.identityCheck.photoIdVerified).toBe(true);

    const otpSent = store.sendMockOtp(reqId, { tellerBranchId: visOk.branchId });
    expect(otpSent.simulatedOtpForDemoOnly).toMatch(/^\d{6}$/);

    const afterOtp = store.verifyMockOtp(reqId, {
      tellerBranchId: visOk.branchId,
      otpCode: otpSent.simulatedOtpForDemoOnly,
    });
    expect(afterOtp.status).toBe('Verified');
    expect(afterOtp.identityCheck.otpVerified).toBe(true);

    const afterCash = store.confirmBranchCash(reqId, { tellerBranchId: visOk.branchId });
    expect(afterCash.cashCheck.sufficient).toBe(true);

    // Stage 9: Atomic authorization & simulated debit (separate from cash payout!)
    const authorized = store.authorizeWithdrawal(reqId, {
      tellerBranchId: visOk.branchId,
      tellerRef: 'Teller-PNQ',
      idempotencyKey: 'idem-happy-1',
    });
    expect(authorized.status).toBe('Authorized');
    expect(authorized.tokenConsumed).toBe(true);
    expect(authorized.ledgerDebit?.status).toBe('POSTED');
    expect(authorized.receipt).toBeUndefined();

    // Account balance reduced by totalDebit (principal + fee + tax)
    const updatedAcc = store.listAccounts(bank.bankId).find((a) => a.accountId === okAcc.accountId)!;
    expect(updatedAcc.availableBalance).toBeCloseTo(
      initialAccBalance - authorized.charges.totalDebit,
      2
    );

    // Stage 10-11: Separate cash payment confirmation issues digital receipt & reduces branch cash
    const completed = store.confirmCashPayment(reqId, {
      tellerBranchId: visOk.branchId,
      tellerRef: 'Teller-PNQ',
    });
    expect(completed.status).toBe('Completed');
    expect(completed.receipt?.receiptNumber).toBeTruthy();
    expect(completed.receipt?.disclaimer).toContain('SIMULATED POC RECEIPT');

    const updatedBranch = store.listBranches(bank.bankId).find((b) => b.branchId === visOk.branchId)!;
    expect(updatedBranch.availableCashBalance).toBe(initialBranchCash - 5000);

    // Audit log never contains raw token secret or plaintext 6-digit OTP
    const serializedAudit = JSON.stringify(store.listAuditEvents());
    expect(serializedAudit).not.toContain(created.rawToken);
    expect(serializedAudit).not.toContain(otpSent.simulatedOtpForDemoOnly);
  });

  it('rejects insufficient balance, frozen account, pending KYC, txn limit, increment, daily limit, and daily count', () => {
    const { store, bank, visOk, okAcc, lowBalAcc, frozenAcc, kycAcc, limitAcc } = createFixtureStore();

    // Insufficient balance
    expect(
      store.evaluateEligibility({ bankId: bank.bankId, accountId: lowBalAcc.accountId, visitingBranchId: visOk.branchId, amount: 5000 }).eligible
    ).toBe(false);

    // Frozen account
    expect(
      store.evaluateEligibility({ bankId: bank.bankId, accountId: frozenAcc.accountId, visitingBranchId: visOk.branchId, amount: 5000 }).eligible
    ).toBe(false);

    // Pending KYC
    expect(
      store.evaluateEligibility({ bankId: bank.bankId, accountId: kycAcc.accountId, visitingBranchId: visOk.branchId, amount: 5000 }).eligible
    ).toBe(false);

    // Exceeds per-transaction limit (sample ₹25,000)
    expect(
      store.evaluateEligibility({ bankId: bank.bankId, accountId: okAcc.accountId, visitingBranchId: visOk.branchId, amount: 30000 }).eligible
    ).toBe(false);

    // Invalid amount increment
    expect(
      store.evaluateEligibility({ bankId: bank.bankId, accountId: okAcc.accountId, visitingBranchId: visOk.branchId, amount: 1234 }).eligible
    ).toBe(false);

    // Exceeds remaining daily limit (prior 46,000 of 50,000)
    expect(
      store.evaluateEligibility({ bankId: bank.bankId, accountId: limitAcc.accountId, visitingBranchId: visOk.branchId, amount: 5000 }).eligible
    ).toBe(false);

    // Exceeds max daily count (set maxDailyCount = 2)
    store.updateBankPolicy(bank.bankId, { maxDailyCount: 2 });
    expect(
      store.evaluateEligibility({ bankId: bank.bankId, accountId: limitAcc.accountId, visitingBranchId: visOk.branchId, amount: 1000 }).eligible
    ).toBe(false);
  });

  it('requires explicit customer confirmation and prevents duplicate active pending requests', () => {
    const { store, bank, visOk, okAcc } = createFixtureStore();

    expect(() =>
      store.createWithdrawalRequest({
        bankId: bank.bankId,
        accountId: okAcc.accountId,
        visitingBranchId: visOk.branchId,
        amount: 2000,
        customerConfirmed: false,
      })
    ).toThrow(CardlessError);

    store.createWithdrawalRequest({
      bankId: bank.bankId,
      accountId: okAcc.accountId,
      visitingBranchId: visOk.branchId,
      amount: 2000,
      customerConfirmed: true,
    });

    expect(() =>
      store.createWithdrawalRequest({
        bankId: bank.bankId,
        accountId: okAcc.accountId,
        visitingBranchId: visOk.branchId,
        amount: 2000,
        customerConfirmed: true,
      })
    ).toThrow(CardlessError);
  });

  it('blocks expired tokens, cancelled tokens, wrong branch lookup, and tampered QR/amount', () => {
    const { store, bank, visOk, visLow, okAcc } = createFixtureStore();

    // Wrong branch lookup
    const req1 = store.createWithdrawalRequest({
      bankId: bank.bankId,
      accountId: okAcc.accountId,
      visitingBranchId: visOk.branchId,
      amount: 3000,
      customerConfirmed: true,
    });
    expect(() =>
      store.tellerLookupAndValidate({
        qrOrReference: req1.qrPayload,
        tellerBranchId: visLow.branchId,
      })
    ).toThrow(CardlessError);

    // Tampered QR token
    const tamperedQr = JSON.stringify({ v: 1, ref: req1.withdrawal.transactionRef, tok: 'tampered_token_value_123456' });
    expect(() =>
      store.tellerLookupAndValidate({
        qrOrReference: tamperedQr,
        tellerBranchId: visOk.branchId,
      })
    ).toThrow(CardlessError);

    // Amount mismatch / tamper check
    expect(() =>
      store.tellerLookupAndValidate({
        qrOrReference: req1.qrPayload,
        tellerBranchId: visOk.branchId,
        overrideAmountCheck: 9000,
      })
    ).toThrow(CardlessError);

    // Customer cancellation invalidates token
    const cancelled = store.cancelByCustomer(req1.withdrawal.requestId, 'Changed travel plan');
    expect(cancelled.status).toBe('Cancelled');
    expect(cancelled.tokenInvalidated).toBe(true);
    expect(() =>
      store.tellerLookupAndValidate({
        qrOrReference: req1.qrPayload,
        tellerBranchId: visOk.branchId,
      })
    ).toThrow(CardlessError);

    // Expired token
    vi.useFakeTimers();
    const base = new Date('2027-01-01T10:00:00.000Z');
    vi.setSystemTime(base);
    store.updateBankPolicy(bank.bankId, { tokenExpiryMinutes: 2 });
    const req2 = store.createWithdrawalRequest({
      bankId: bank.bankId,
      accountId: okAcc.accountId,
      visitingBranchId: visOk.branchId,
      amount: 2000,
      customerConfirmed: true,
    });
    vi.setSystemTime(new Date(base.getTime() + 3 * 60 * 1000));
    expect(() =>
      store.tellerLookupAndValidate({
        qrOrReference: req2.qrPayload,
        tellerBranchId: visOk.branchId,
      })
    ).toThrow(CardlessError);
  });

  it('stops and rejects on photo ID failure or collector mismatch and locks OTP after max wrong attempts', () => {
    const { store, bank, visOk, okAcc } = createFixtureStore();

    // Photo ID failure
    const r1 = store.createWithdrawalRequest({
      bankId: bank.bankId,
      accountId: okAcc.accountId,
      visitingBranchId: visOk.branchId,
      amount: 2000,
      customerConfirmed: true,
    });
    store.tellerLookupAndValidate({ qrOrReference: r1.qrPayload, tellerBranchId: visOk.branchId });
    const failedId = store.verifyPhotoId(r1.withdrawal.requestId, {
      tellerBranchId: visOk.branchId,
      photoIdMethod: 'National ID',
      idMatched: false,
      collectorConfirmedAsHolder: false,
      note: 'Photo mismatch',
    });
    expect(failedId.status).toBe('Rejected');
    expect(failedId.tokenInvalidated).toBe(true);

    // OTP lockout after max attempts (set maxAttempts = 2)
    store.updateBankPolicy(bank.bankId, { otpMaxAttempts: 2 });
    const r2 = store.createWithdrawalRequest({
      bankId: bank.bankId,
      accountId: okAcc.accountId,
      visitingBranchId: visOk.branchId,
      amount: 2000,
      customerConfirmed: true,
    });
    store.tellerLookupAndValidate({ qrOrReference: r2.qrPayload, tellerBranchId: visOk.branchId });
    store.verifyPhotoId(r2.withdrawal.requestId, {
      tellerBranchId: visOk.branchId,
      photoIdMethod: 'Passport',
      idMatched: true,
      collectorConfirmedAsHolder: true,
    });
    store.sendMockOtp(r2.withdrawal.requestId, { tellerBranchId: visOk.branchId });
    expect(() =>
      store.verifyMockOtp(r2.withdrawal.requestId, { tellerBranchId: visOk.branchId, otpCode: '000000' })
    ).toThrow(CardlessError);
    expect(() =>
      store.verifyMockOtp(r2.withdrawal.requestId, { tellerBranchId: visOk.branchId, otpCode: '111111' })
    ).toThrow(CardlessError);

    const locked = store.getWithdrawalById(r2.withdrawal.requestId);
    expect(locked.identityCheck.otpOutcome).toBe('LOCKED');
    expect(locked.status).toBe('Rejected');
  });

  it('blocks authorization when branch cash is insufficient or when bank auth switch is unavailable (503 zero debit)', () => {
    const { store, bank, visLow, visOk, okAcc } = createFixtureStore();

    // Insufficient branch cash (BLR-LOW has ₹1,500)
    const r1 = store.createWithdrawalRequest({
      bankId: bank.bankId,
      accountId: okAcc.accountId,
      visitingBranchId: visLow.branchId,
      amount: 5000,
      customerConfirmed: true,
    });
    store.tellerLookupAndValidate({ qrOrReference: r1.qrPayload, tellerBranchId: visLow.branchId });
    store.verifyPhotoId(r1.withdrawal.requestId, {
      tellerBranchId: visLow.branchId,
      photoIdMethod: 'Driving Licence',
      idMatched: true,
      collectorConfirmedAsHolder: true,
    });
    const otp1 = store.sendMockOtp(r1.withdrawal.requestId, { tellerBranchId: visLow.branchId });
    store.verifyMockOtp(r1.withdrawal.requestId, {
      tellerBranchId: visLow.branchId,
      otpCode: otp1.simulatedOtpForDemoOnly,
    });
    expect(() =>
      store.confirmBranchCash(r1.withdrawal.requestId, { tellerBranchId: visLow.branchId })
    ).toThrow(CardlessError);
    expect(() =>
      store.authorizeWithdrawal(r1.withdrawal.requestId, { tellerBranchId: visLow.branchId })
    ).toThrow(CardlessError);

    // Close r1 before creating a second request on the same account
    store.cancelByCustomer(r1.withdrawal.requestId, 'Insufficient cash at visiting branch');

    // Bank auth unavailable (503) — zero debit
    const balBefore = store.listAccounts(bank.bankId).find((a) => a.accountId === okAcc.accountId)!.availableBalance;
    const r2 = advanceThroughVerification(store, bank.bankId, okAcc.accountId, visOk.branchId, 2000);
    expect(() =>
      store.authorizeWithdrawal(r2.reqId, {
        tellerBranchId: visOk.branchId,
        simulateAuthUnavailable: true,
      })
    ).toThrow(CardlessError);
    const balAfter = store.listAccounts(bank.bankId).find((a) => a.accountId === okAcc.accountId)!.availableBalance;
    expect(balAfter).toBe(balBefore);
    expect(store.getWithdrawalById(r2.reqId).ledgerDebit).toBeUndefined();
    expect(store.getWithdrawalById(r2.reqId).status).toBe('Failed');
  });

  it('prevents replay/double-debit on duplicate authorization and safely reconciles idempotency retries', () => {
    const { store, bank, visOk, okAcc } = createFixtureStore();
    const balBefore = okAcc.availableBalance;
    const { reqId } = advanceThroughVerification(store, bank.bankId, okAcc.accountId, visOk.branchId, 4000);

    const auth1 = store.authorizeWithdrawal(reqId, {
      tellerBranchId: visOk.branchId,
      idempotencyKey: 'key-alpha-1',
    });
    // Exact idempotency retry returns existing authorization without a second debit
    const authRetry = store.authorizeWithdrawal(reqId, {
      tellerBranchId: visOk.branchId,
      idempotencyKey: 'key-alpha-1',
    });
    expect(authRetry.ledgerDebit?.ledgerDebitId).toBe(auth1.ledgerDebit?.ledgerDebitId);

    // Different idempotency key / duplicate redemption blocked
    expect(() =>
      store.authorizeWithdrawal(reqId, {
        tellerBranchId: visOk.branchId,
        idempotencyKey: 'key-beta-2',
      })
    ).toThrow(CardlessError);

    const balAfter = store.listAccounts(bank.bankId).find((a) => a.accountId === okAcc.accountId)!.availableBalance;
    expect(balAfter).toBeCloseTo(balBefore - auth1.charges.totalDebit, 2);
  });

  it('handles post-debit cash handover exception via REVERSE_DEBIT and CONFIRM_LATE_PAYOUT without double debiting', () => {
    const { store, bank, visOk, okAcc } = createFixtureStore();
    const balStart = okAcc.availableBalance;

    // Scenario A: Reverse debit restores full balance
    const a = advanceThroughVerification(store, bank.bankId, okAcc.accountId, visOk.branchId, 3000);
    store.authorizeWithdrawal(a.reqId, { tellerBranchId: visOk.branchId });
    const excA = store.confirmCashPayment(a.reqId, {
      tellerBranchId: visOk.branchId,
      simulateCashHandoverFailure: true,
      exceptionNote: 'Drawer jammed before cash handover',
    });
    expect(excA.status).toBe('Exception - Reconciliation Required');

    const revA = store.reconcileException(a.reqId, {
      action: 'REVERSE_DEBIT',
      note: 'Verified no cash handed to customer; reversing simulated debit.',
      actorRef: 'Ops-Supervisor-1',
    });
    expect(revA.ledgerDebit?.status).toBe('REVERSED');
    expect(revA.status).toBe('Failed');
    expect(
      store.listAccounts(bank.bankId).find((x) => x.accountId === okAcc.accountId)!.availableBalance
    ).toBeCloseTo(balStart, 2);

    // Scenario B: Confirm late payout completes without charging a second debit
    const b = advanceThroughVerification(store, bank.bankId, okAcc.accountId, visOk.branchId, 2000);
    const authB = store.authorizeWithdrawal(b.reqId, { tellerBranchId: visOk.branchId });
    const excB = store.confirmCashPayment(b.reqId, {
      tellerBranchId: visOk.branchId,
      simulateCashHandoverFailure: true,
      exceptionNote: 'Printer offline during handover confirmation',
    });
    expect(excB.status).toBe('Exception - Reconciliation Required');

    const lateB = store.reconcileException(b.reqId, {
      action: 'CONFIRM_LATE_PAYOUT',
      note: 'Confirmed signed cash voucher at counter; finalizing payout.',
      actorRef: 'Ops-Supervisor-1',
    });
    expect(lateB.status).toBe('Completed');
    expect(lateB.receipt?.receiptNumber).toBeTruthy();
    expect(
      store.listAccounts(bank.bankId).find((x) => x.accountId === okAcc.accountId)!.availableBalance
    ).toBeCloseTo(balStart - authB.charges.totalDebit, 2);
  });
});
