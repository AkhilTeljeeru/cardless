import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  KeyRound,
  QrCode,
  ReceiptText,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  cardlessClient,
  type CardlessBank,
  type CardlessBranch,
  type CardlessWithdrawalView,
  type ChargeBreakdown,
  type EligibilityCheckResult,
  type SyntheticAccount,
} from '../lib/cardlessClient.ts';
import { formatINR } from '../types/domain.ts';
import { ReceiptCard } from './ReceiptCard.tsx';

export interface ActiveTokenBundle {
  requestId: string;
  transactionRef: string;
  qrPayload: string;
  rawToken: string;
  tokenDisclaimer: string;
}

interface CustomerPortalViewProps {
  banks: CardlessBank[];
  branches: CardlessBranch[];
  accounts: SyntheticAccount[];
  withdrawals: CardlessWithdrawalView[];
  activeTokenBundle: ActiveTokenBundle | null;
  onTokenIssued: (bundle: ActiveTokenBundle) => void;
  onSendToTellerDesk: (qrOrRef: string, branchId: string) => void;
  onLoadFixtures: () => Promise<void>;
  fixtureBusy: boolean;
  onOpenBankAdmin: () => void;
  onRefresh: () => Promise<void>;
}

const CUSTOMER_STEPS = [
  'Select Account & Branch',
  'Eligibility Check',
  'Charges & Confirmation',
  'One-Time Token & QR',
];

function formatCountdown(expiresAtIso: string, nowMs: number): { text: string; expired: boolean } {
  const diff = Math.max(0, Math.floor((Date.parse(expiresAtIso) - nowMs) / 1000));
  if (diff <= 0) return { text: 'Expired', expired: true };
  const mins = Math.floor(diff / 60);
  const secs = diff % 60;
  return { text: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`, expired: false };
}

export const CustomerPortalView: React.FC<CustomerPortalViewProps> = ({
  banks,
  branches,
  accounts,
  withdrawals,
  activeTokenBundle,
  onTokenIssued,
  onSendToTellerDesk,
  onLoadFixtures,
  fixtureBusy,
  onOpenBankAdmin,
  onRefresh,
}) => {
  const [subView, setSubView] = useState<'initiate' | 'requests'>('initiate');
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

  const [selectedBankId, setSelectedBankId] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [amount, setAmount] = useState('5000');

  const [eligibilityResult, setEligibilityResult] = useState<{
    eligible: boolean;
    checks: EligibilityCheckResult[];
    charges: ChargeBreakdown;
    remainingDailyLimit: number;
    remainingDailyCount: number;
    bank: CardlessBank;
    account: SyntheticAccount;
    homeBranch: CardlessBranch;
    visitingBranch: CardlessBranch;
  } | null>(null);
  const [confirmedConditions, setConfirmedConditions] = useState(false);

  const [issuedWithdrawal, setIssuedWithdrawal] = useState<CardlessWithdrawalView | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [receiptToView, setReceiptToView] = useState<CardlessWithdrawalView | null>(null);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Keep selections valid when fixtures load or workspace resets
  useEffect(() => {
    if (selectedBankId && !banks.some((b) => b.bankId === selectedBankId)) {
      setSelectedBankId('');
      setSelectedAccountId('');
      setSelectedBranchId('');
    }
  }, [banks, selectedBankId]);

  const activeBanks = useMemo(() => banks.filter((b) => b.status === 'Active'), [banks]);
  const bankAccounts = useMemo(
    () => accounts.filter((a) => a.bankId === selectedBankId),
    [accounts, selectedBankId]
  );
  const selectedAccount = useMemo(
    () => bankAccounts.find((a) => a.accountId === selectedAccountId) || null,
    [bankAccounts, selectedAccountId]
  );
  const selectedBank = useMemo(
    () => banks.find((b) => b.bankId === selectedBankId) || null,
    [banks, selectedBankId]
  );
  const nonHomeBranches = useMemo(
    () =>
      branches.filter(
        (br) =>
          br.bankId === selectedBankId &&
          br.status === 'Active' &&
          br.branchRole !== 'Home' &&
          (!selectedAccount || br.branchId !== selectedAccount.homeBranchId)
      ),
    [branches, selectedBankId, selectedAccount]
  );
  const homeBranchOfSelected = useMemo(
    () =>
      selectedAccount
        ? branches.find((b) => b.branchId === selectedAccount.homeBranchId) || null
        : null,
    [branches, selectedAccount]
  );

  // Sync live status of the currently displayed issued withdrawal
  const currentLiveWithdrawal = useMemo(() => {
    if (!issuedWithdrawal) return null;
    return withdrawals.find((w) => w.requestId === issuedWithdrawal.requestId) || issuedWithdrawal;
  }, [issuedWithdrawal, withdrawals]);

  // Render QR code locally when token bundle is available
  useEffect(() => {
    let cancelled = false;
    const payload =
      activeTokenBundle && currentLiveWithdrawal?.requestId === activeTokenBundle.requestId
        ? activeTokenBundle.qrPayload
        : '';
    if (!payload) {
      setQrDataUrl('');
      return;
    }
    void QRCode.toDataURL(payload, { width: 220, margin: 1, errorCorrectionLevel: 'M' })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [activeTokenBundle, currentLiveWithdrawal?.requestId]);

  const handleCheckEligibility = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setConfirmedConditions(false);
    try {
      const res = await cardlessClient.checkEligibility({
        bankId: selectedBankId,
        accountId: selectedAccountId,
        visitingBranchId: selectedBranchId,
        amount: Number(amount),
      });
      setEligibilityResult(res);
      setStep(2);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to evaluate eligibility.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmAndGenerateToken = async () => {
    if (!eligibilityResult || !confirmedConditions) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await cardlessClient.createWithdrawal({
        bankId: eligibilityResult.bank.bankId,
        accountId: eligibilityResult.account.accountId,
        visitingBranchId: eligibilityResult.visitingBranch.branchId,
        amount: eligibilityResult.charges.requestedAmount,
        customerConfirmed: true,
      });
      setIssuedWithdrawal(res.withdrawal);
      onTokenIssued({
        requestId: res.withdrawal.requestId,
        transactionRef: res.withdrawal.transactionRef,
        qrPayload: res.qrPayload,
        rawToken: res.rawToken,
        tokenDisclaimer: res.tokenDisclaimer,
      });
      setStep(4);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate withdrawal token.');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleCancelRequest = async (requestId: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await cardlessClient.cancelWithdrawal(requestId, 'Cancelled by customer in app.');
      if (issuedWithdrawal?.requestId === requestId) {
        setIssuedWithdrawal(res.withdrawal);
      }
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to cancel request.');
    } finally {
      setBusy(false);
    }
  };

  const copyValue = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedText(label);
      window.setTimeout(() => setCopiedText(null), 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  const resetWizard = () => {
    setStep(1);
    setEligibilityResult(null);
    setConfirmedConditions(false);
    setIssuedWithdrawal(null);
    setErrorMsg(null);
  };

  return (
    <div className="space-y-5">
      {/* Header & Demonstration Customer Session Notice */}
      <section className="bg-white border border-[#E2E8F0] rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-[11px] font-semibold tracking-[0.06em] uppercase text-[#2563EB]">
            Customer Mobile Portal · Demonstration Session
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[#172554]">
            Cardless Non-Home Branch Cash Withdrawal
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B]">
            Initiate a withdrawal, verify eligibility and bank-configured charges, and generate a
            single-use QR token for teller-verified collection. Production authentication is not yet
            integrated.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSubView('initiate')}
            className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
              subView === 'initiate'
                ? 'bg-[#2563EB] text-white'
                : 'bg-[#F8FAFC] border border-[#E2E8F0] text-[#475569] hover:text-[#172554]'
            }`}
          >
            New Withdrawal
          </button>
          <button
            type="button"
            onClick={() => {
              setReceiptToView(null);
              setSubView('requests');
            }}
            className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
              subView === 'requests'
                ? 'bg-[#2563EB] text-white'
                : 'bg-[#F8FAFC] border border-[#E2E8F0] text-[#475569] hover:text-[#172554]'
            }`}
          >
            My Requests &amp; Receipts ({withdrawals.length})
          </button>
        </div>
      </section>

      {errorMsg && (
        <div
          role="alert"
          className="bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] rounded-xl px-4 py-3 text-xs flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Empty Setup State */}
      {banks.length === 0 && (
        <section className="bg-white border border-[#E2E8F0] rounded-2xl p-10 text-center space-y-3">
          <Building2 className="w-9 h-9 text-[#94A3B8] mx-auto" aria-hidden="true" />
          <h2 className="text-base font-bold text-[#172554]">No Participating Banks Configured Yet</h2>
          <p className="text-xs text-[#64748B] max-w-md mx-auto">
            Register a participating bank, home/visiting branches, and synthetic accounts under Bank
            &amp; Policy—or load clearly labelled demo fixtures to test the complete customer and
            teller workflow immediately.
          </p>
          <div className="flex flex-wrap justify-center gap-2.5 pt-2">
            <button
              type="button"
              disabled={fixtureBusy}
              onClick={() => void onLoadFixtures()}
              className="inline-flex items-center gap-2 min-h-[40px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              <Database className="w-4 h-4" aria-hidden="true" />
              {fixtureBusy ? 'Loading Demo Fixtures...' : 'Load Demo Fixtures (Synthetic)'}
            </button>
            <button
              type="button"
              onClick={onOpenBankAdmin}
              className="min-h-[40px] px-5 rounded-xl border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs font-medium text-[#172554] cursor-pointer"
            >
              Configure Manually
            </button>
          </div>
        </section>
      )}

      {/* INITIATE WITHDRAWAL FLOW */}
      {banks.length > 0 && subView === 'initiate' && (
        <div className="space-y-5">
          {/* 4-Step Progress Bar */}
          <div className="bg-white border border-[#E2E8F0] rounded-2xl p-3.5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {CUSTOMER_STEPS.map((label, i) => {
                const n = (i + 1) as 1 | 2 | 3 | 4;
                const done = step > n;
                const active = step === n;
                return (
                  <div
                    key={label}
                    className={`px-3 py-2 rounded-xl border flex items-center gap-2.5 ${
                      done
                        ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                        : active
                        ? 'bg-[#EFF6FF] border-[#93C5FD] text-[#2563EB]'
                        : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B]'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                        done
                          ? 'bg-[#16A34A] text-white'
                          : active
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-[#E2E8F0] text-[#64748B]'
                      }`}
                    >
                      {done ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : n}
                    </span>
                    <span className="text-xs font-medium truncate">{label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Step 1: Select Bank, Account, Non-Home Branch & Amount */}
          {step === 1 && (
            <form
              onSubmit={(e) => void handleCheckEligibility(e)}
              className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch"
            >
              <section className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-4">
                <h2 className="text-sm font-bold text-[#172554]">
                  1. Choose Participating Bank, Account &amp; Collecting Branch
                </h2>

                <div>
                  <label htmlFor="c-bank" className="block text-xs font-medium text-[#172554] mb-1.5">
                    Participating Bank
                  </label>
                  <select
                    id="c-bank"
                    required
                    value={selectedBankId}
                    onChange={(e) => {
                      setSelectedBankId(e.target.value);
                      setSelectedAccountId('');
                      setSelectedBranchId('');
                    }}
                    className="w-full min-h-[42px] px-3 text-sm bg-white border border-[#E2E8F0] rounded-xl"
                  >
                    <option value="">Select bank...</option>
                    {activeBanks.map((b) => (
                      <option key={b.bankId} value={b.bankId}>
                        {b.tradeName} ({b.swiftBic})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="c-acct" className="block text-xs font-medium text-[#172554] mb-1.5">
                    Synthetic Account (Demo Customer Session)
                  </label>
                  <select
                    id="c-acct"
                    required
                    disabled={!selectedBankId}
                    value={selectedAccountId}
                    onChange={(e) => {
                      setSelectedAccountId(e.target.value);
                      setSelectedBranchId('');
                    }}
                    className="w-full min-h-[42px] px-3 text-sm bg-white border border-[#E2E8F0] rounded-xl disabled:bg-[#F8FAFC]"
                  >
                    <option value="">
                      {selectedBankId ? 'Select account...' : 'Select bank first'}
                    </option>
                    {bankAccounts.map((a) => (
                      <option key={a.accountId} value={a.accountId}>
                        {a.customerDisplayName} · {a.maskedAccountNumber} ({a.accountType},{' '}
                        {a.accountStatus}, Bal {formatINR(a.availableBalance)})
                      </option>
                    ))}
                  </select>
                </div>

                {selectedAccount && (
                  <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <span className="text-[#64748B]">Home Branch</span>
                      <p className="font-semibold text-[#172554] mt-0.5">
                        {homeBranchOfSelected ? homeBranchOfSelected.branchCode : '—'}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#64748B]">Status / KYC</span>
                      <p className="font-semibold text-[#172554] mt-0.5">
                        {selectedAccount.accountStatus} · {selectedAccount.kycStatus}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#64748B]">Available Balance</span>
                      <p className="font-mono font-semibold text-[#172554] tabular-nums mt-0.5">
                        {formatINR(selectedAccount.availableBalance)}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#64748B]">Prior Daily Used</span>
                      <p className="font-mono text-[#172554] tabular-nums mt-0.5">
                        {formatINR(selectedAccount.priorDailyUsage)} ({selectedAccount.priorDailyCount})
                      </p>
                    </div>
                  </div>
                )}

                <div>
                  <label htmlFor="c-branch" className="block text-xs font-medium text-[#172554] mb-1.5">
                    Collecting Non-Home Branch
                  </label>
                  {selectedBankId && nonHomeBranches.length === 0 ? (
                    <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-3 text-xs text-[#92400E]">
                      No eligible non-home branch is active for this bank. Add a Visiting or Both
                      branch under Bank &amp; Policy.
                    </div>
                  ) : (
                    <select
                      id="c-branch"
                      required
                      disabled={!selectedAccountId}
                      value={selectedBranchId}
                      onChange={(e) => setSelectedBranchId(e.target.value)}
                      className="w-full min-h-[42px] px-3 text-sm bg-white border border-[#E2E8F0] rounded-xl disabled:bg-[#F8FAFC]"
                    >
                      <option value="">
                        {selectedAccountId
                          ? 'Select participating non-home branch...'
                          : 'Select account first'}
                      </option>
                      {nonHomeBranches.map((br) => (
                        <option key={br.branchId} value={br.branchId}>
                          {br.branchName} ({br.branchCode}) · {br.city}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </section>

              <section className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-2xl p-6 flex flex-col gap-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-[#172554] inline-flex items-center gap-2">
                    <Wallet className="w-4 h-4 text-[#16A34A]" aria-hidden="true" />
                    2. Withdrawal Amount
                  </h2>
                </div>

                <div>
                  <label htmlFor="c-amt" className="block text-xs font-medium text-[#64748B] mb-1.5">
                    Enter Amount (INR)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-semibold text-[#64748B]">
                      ₹
                    </span>
                    <input
                      id="c-amt"
                      type="number"
                      min="1"
                      step="1"
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      className="w-full min-h-[48px] pl-8 pr-4 text-lg font-bold font-mono tabular-nums border border-[#E2E8F0] rounded-xl"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {[2000, 5000, 10000, 15000, 20000, 25000].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setAmount(String(val))}
                      className={`min-h-[38px] rounded-xl border text-xs font-mono font-semibold tabular-nums cursor-pointer ${
                        Number(amount) === val
                          ? 'bg-[#EFF6FF] border-[#2563EB] text-[#2563EB]'
                          : 'bg-white border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      ₹{val.toLocaleString('en-IN')}
                    </button>
                  ))}
                </div>

                {selectedBank && (
                  <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 text-xs space-y-1.5">
                    <p className="font-semibold text-[#172554]">
                      Configured Policy ({selectedBank.policy.isSampleConfig ? 'Sample Config' : 'Custom'})
                    </p>
                    <p className="text-[#64748B]">
                      Range: {formatINR(selectedBank.policy.minimumWithdrawalAmount)} –{' '}
                      {formatINR(selectedBank.policy.perTransactionLimit)} / txn · multiples of ₹
                      {selectedBank.policy.amountIncrement}
                    </p>
                    <p className="text-[#64748B]">
                      Daily cap: {formatINR(selectedBank.policy.dailyLimit)} · Max{' '}
                      {selectedBank.policy.maxDailyCount} txns/day
                    </p>
                    <p className="text-[#64748B]">
                      Token validity: {selectedBank.policy.tokenExpiryMinutes} minutes
                    </p>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy || !selectedBankId || !selectedAccountId || !selectedBranchId}
                  className="mt-auto w-full inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold disabled:opacity-45 cursor-pointer"
                >
                  <span>{busy ? 'Checking Eligibility...' : 'Check Withdrawal Eligibility'}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </section>
            </form>
          )}

          {/* Step 2: 9-Rule Eligibility Checks */}
          {step === 2 && eligibilityResult && (
            <section className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] pb-4">
                <div>
                  <h2 className="text-lg font-bold text-[#172554]">
                    Withdrawal Eligibility Check Results
                  </h2>
                  <p className="text-xs text-[#64748B] mt-1">
                    {eligibilityResult.account.maskedAccountNumber} · Visiting{' '}
                    {eligibilityResult.visitingBranch.branchName} (
                    {eligibilityResult.visitingBranch.branchCode}) · Home{' '}
                    {eligibilityResult.homeBranch.branchCode}
                  </p>
                </div>
                <span
                  className={`text-xs font-bold ${
                    eligibilityResult.eligible ? 'text-[#16A34A]' : 'text-[#DC2626]'
                  }`}
                >
                  {eligibilityResult.eligible ? 'ELIGIBLE — PROCEED' : 'BLOCKED — NOT ELIGIBLE'}
                </span>
              </div>

              <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-xl overflow-hidden text-xs">
                {eligibilityResult.checks.map((c) => (
                  <div key={c.ruleKey} className="px-4 py-3 flex items-start justify-between gap-4">
                    <div>
                      <p className="font-semibold text-[#172554]">{c.label}</p>
                      <p className="text-[#64748B] mt-0.5">{c.detail}</p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 font-mono font-semibold shrink-0 ${
                        c.status === 'PASS' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                      }`}
                    >
                      {c.status === 'PASS' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      {c.status}
                    </span>
                  </div>
                ))}
              </div>

              <p className="text-[11px] text-[#64748B]">
                Note: This preliminary balance check does not guarantee funds will remain available
                until final teller-submitted bank authorization.
              </p>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl border border-[#E2E8F0] bg-white text-xs font-medium text-[#475569] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  Edit Request
                </button>
                <button
                  type="button"
                  disabled={!eligibilityResult.eligible}
                  onClick={() => setStep(3)}
                  className="inline-flex items-center gap-2 min-h-[40px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Review Charges &amp; Confirm
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </section>
          )}

          {/* Step 3: Charges & Explicit Customer Confirmation */}
          {step === 3 && eligibilityResult && (
            <section className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-5 max-w-3xl">
              <div className="border-b border-[#E2E8F0] pb-4">
                <h2 className="text-lg font-bold text-[#172554]">
                  Review Charges &amp; Confirm Withdrawal
                </h2>
                <p className="text-xs text-[#64748B] mt-1">
                  Charges reflect the selected bank&apos;s configured policy ({eligibilityResult.charges.chargeBasis}).
                </p>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4">
                  <dt className="text-[#64748B]">Account (Masked)</dt>
                  <dd className="font-mono font-semibold text-[#172554] mt-1">
                    {eligibilityResult.account.maskedAccountNumber} ·{' '}
                    {eligibilityResult.account.accountType}
                  </dd>
                </div>
                <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4">
                  <dt className="text-[#64748B]">Selected Non-Home Branch</dt>
                  <dd className="font-semibold text-[#172554] mt-1">
                    {eligibilityResult.visitingBranch.branchName} (
                    {eligibilityResult.visitingBranch.branchCode})
                  </dd>
                </div>
                <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4">
                  <dt className="text-[#64748B]">Remaining Daily Limit</dt>
                  <dd className="font-mono font-semibold text-[#172554] tabular-nums mt-1">
                    {formatINR(eligibilityResult.remainingDailyLimit)} ({eligibilityResult.remainingDailyCount} txns left)
                  </dd>
                </div>
                <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4">
                  <dt className="text-[#64748B]">Token Validity Window</dt>
                  <dd className="font-mono font-semibold text-[#D97706] mt-1">
                    {eligibilityResult.bank.policy.tokenExpiryMinutes} Minutes (Single-Use)
                  </dd>
                </div>
              </dl>

              <div className="border border-[#E2E8F0] rounded-xl p-4 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#64748B]">Requested Cash Amount</span>
                  <span className="font-mono font-semibold text-[#172554] tabular-nums">
                    {formatINR(eligibilityResult.charges.requestedAmount)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#64748B]">Service Charge (Bank-Configured)</span>
                  <span className="font-mono text-[#172554] tabular-nums">
                    {formatINR(eligibilityResult.charges.serviceCharge)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#64748B]">Applicable Tax (Bank-Configured)</span>
                  <span className="font-mono text-[#172554] tabular-nums">
                    {formatINR(eligibilityResult.charges.taxAmount)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#E2E8F0] text-sm">
                  <span className="font-bold text-[#172554]">Total Amount to Be Debited</span>
                  <span className="font-mono font-bold text-[#172554] tabular-nums">
                    {formatINR(eligibilityResult.charges.totalDebit)}
                  </span>
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-[#172554] bg-[#EFF6FF] border border-[#BFDBFE] rounded-xl p-4 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmedConditions}
                  onChange={(e) => setConfirmedConditions(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  I confirm this simulated withdrawal request, charges, and branch selection. I
                  understand I must present valid photo ID and complete OTP verification at{' '}
                  <strong>{eligibilityResult.visitingBranch.branchName}</strong> before any cash is
                  released.
                </span>
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl border border-[#E2E8F0] bg-white text-xs font-medium text-[#475569] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  Back
                </button>
                <button
                  type="button"
                  disabled={busy || !confirmedConditions}
                  onClick={() => void handleConfirmAndGenerateToken()}
                  className="inline-flex items-center gap-2 min-h-[42px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold disabled:opacity-45 cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" aria-hidden="true" />
                  {busy ? 'Generating Token...' : 'Confirm & Generate One-Time Token'}
                </button>
              </div>
            </section>
          )}

          {/* Step 4: One-Time Token & Scannable QR Code */}
          {step === 4 && currentLiveWithdrawal && (
            <section className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] pb-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#2563EB]">
                    Mock Token Service · Single-Use &amp; Branch-Bound
                  </p>
                  <h2 className="text-xl font-bold text-[#172554] mt-0.5">
                    One-Time Withdrawal Token Ready
                  </h2>
                </div>
                <span className="font-mono text-xs font-bold text-[#172554]">
                  Status: {currentLiveWithdrawal.status}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
                <div className="md:col-span-5 flex flex-col items-center gap-3 p-5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl">
                  {qrDataUrl &&
                  currentLiveWithdrawal.status === 'Awaiting branch verification' ? (
                    <img
                      src={qrDataUrl}
                      alt={`One-time withdrawal QR code for ${currentLiveWithdrawal.transactionRef}`}
                      className="w-52 h-52 rounded-xl bg-white p-2 border border-[#E2E8F0]"
                    />
                  ) : (
                    <div className="w-52 h-52 rounded-xl bg-white border border-dashed border-[#CBD5E1] flex flex-col items-center justify-center text-center p-4 text-xs text-[#64748B]">
                      <QrCode className="w-10 h-10 text-[#94A3B8] mb-2" aria-hidden="true" />
                      {currentLiveWithdrawal.status === 'Awaiting branch verification'
                        ? 'Generating QR...'
                        : `QR inactive (${currentLiveWithdrawal.status})`}
                    </div>
                  )}

                  {(() => {
                    const cd = formatCountdown(currentLiveWithdrawal.tokenExpiresAt, nowMs);
                    return (
                      <div className="text-center">
                        <p className="text-[11px] text-[#64748B] inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          Token Expiry Countdown
                        </p>
                        <p
                          className={`text-lg font-mono font-bold tabular-nums ${
                            cd.expired ? 'text-[#DC2626]' : 'text-[#D97706]'
                          }`}
                        >
                          {currentLiveWithdrawal.tokenConsumed ? 'Consumed' : cd.text}
                        </p>
                      </div>
                    );
                  })()}
                </div>

                <div className="md:col-span-7 space-y-4 text-xs">
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5">
                      <dt className="text-[#64748B]">Transaction Reference</dt>
                      <dd className="font-mono font-bold text-[#172554] mt-1 flex items-center justify-between gap-2">
                        <span>{currentLiveWithdrawal.transactionRef}</span>
                        <button
                          type="button"
                          onClick={() => void copyValue('ref', currentLiveWithdrawal.transactionRef)}
                          className="text-[#2563EB] hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" aria-hidden="true" />
                          {copiedText === 'ref' ? 'Copied' : 'Copy'}
                        </button>
                      </dd>
                    </div>
                    <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5">
                      <dt className="text-[#64748B]">Token Preview</dt>
                      <dd className="font-mono font-semibold text-[#172554] mt-1">
                        {currentLiveWithdrawal.tokenPreview}
                      </dd>
                    </div>
                    <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5">
                      <dt className="text-[#64748B]">Locked Amount (Total Debit)</dt>
                      <dd className="font-mono font-bold text-[#172554] tabular-nums mt-1">
                        {formatINR(currentLiveWithdrawal.requestedAmount)} (
                        {formatINR(currentLiveWithdrawal.charges.totalDebit)})
                      </dd>
                    </div>
                    <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5">
                      <dt className="text-[#64748B]">Collecting Branch</dt>
                      <dd className="font-semibold text-[#172554] mt-1">
                        {currentLiveWithdrawal.visitingBranchName} (
                        {currentLiveWithdrawal.visitingBranchCode})
                      </dd>
                    </div>
                  </dl>

                  <p className="text-[11px] text-[#64748B] bg-[#FFFBEB] border border-[#FDE68A] rounded-xl px-3.5 py-2.5 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      The QR payload contains only the transaction reference and an opaque single-use
                      token—never your full account number, OTP, or personal information.
                    </span>
                  </p>

                  <div className="flex flex-wrap gap-2.5 pt-1">
                    {activeTokenBundle &&
                      currentLiveWithdrawal.requestId === activeTokenBundle.requestId && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              onSendToTellerDesk(
                                activeTokenBundle.qrPayload,
                                currentLiveWithdrawal.visitingBranchId
                              )
                            }
                            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer"
                          >
                            Present Token at Teller Desk
                            <ArrowRight className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void copyValue('qr', activeTokenBundle.qrPayload)}
                            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs font-medium text-[#172554] cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            {copiedText === 'qr' ? 'QR Payload Copied' : 'Copy QR Payload'}
                          </button>
                        </>
                      )}

                    {['Created', 'Awaiting branch verification', 'Verified'].includes(
                      currentLiveWithdrawal.status
                    ) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCancelRequest(currentLiveWithdrawal.requestId)}
                        className="min-h-[40px] px-4 rounded-xl border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Cancel &amp; Invalidate Token
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={resetWizard}
                      className="min-h-[40px] px-4 rounded-xl border border-[#E2E8F0] bg-white text-xs font-medium text-[#475569] cursor-pointer"
                    >
                      Start New Request
                    </button>
                  </div>
                </div>
              </div>

              {currentLiveWithdrawal.receipt && (
                <ReceiptCard receipt={currentLiveWithdrawal.receipt} />
              )}
            </section>
          )}
        </div>
      )}

      {/* CUSTOMER REQUESTS & RECEIPTS */}
      {subView === 'requests' && (
        <div className="space-y-4">
          {receiptToView?.receipt && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setReceiptToView(null)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Back to requests
              </button>
              <ReceiptCard receipt={receiptToView.receipt} />
            </div>
          )}

          {!receiptToView && (
            <section className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden">
              {withdrawals.length === 0 ? (
                <div className="p-12 text-center space-y-2">
                  <ReceiptText className="w-8 h-8 text-[#94A3B8] mx-auto" aria-hidden="true" />
                  <p className="text-sm font-semibold text-[#172554]">No withdrawal requests yet</p>
                  <p className="text-xs text-[#64748B]">
                    Requests you initiate will appear here with live token status and receipts.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#64748B] font-medium">
                        <th className="py-3 px-4">Reference</th>
                        <th className="py-3 px-4">Account / Branch</th>
                        <th className="py-3 px-4 text-right">Amount</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9]">
                      {withdrawals.map((w) => (
                        <tr key={w.requestId} className="hover:bg-[#F8FAFC]">
                          <td className="py-3 px-4 font-mono font-semibold text-[#172554] whitespace-nowrap">
                            {w.transactionRef}
                            <p className="text-[11px] text-[#64748B] font-normal">
                              {w.tokenPreview}
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-mono text-[#172554]">{w.maskedAccountNumber}</p>
                            <p className="text-[#64748B]">
                              {w.visitingBranchName} ({w.visitingBranchCode})
                            </p>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-[#172554] tabular-nums whitespace-nowrap">
                            {formatINR(w.requestedAmount)}
                          </td>
                          <td className="py-3 px-4 font-semibold whitespace-nowrap text-[#172554]">
                            {w.status}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                            {w.receipt && (
                              <button
                                type="button"
                                onClick={() => setReceiptToView(w)}
                                className="text-[#2563EB] font-semibold hover:underline cursor-pointer"
                              >
                                View Receipt
                              </button>
                            )}
                            {['Created', 'Awaiting branch verification', 'Verified'].includes(
                              w.status
                            ) && (
                              <button
                                type="button"
                                onClick={() => void handleCancelRequest(w.requestId)}
                                className="text-[#DC2626] font-semibold hover:underline cursor-pointer"
                              >
                                Cancel
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
};
