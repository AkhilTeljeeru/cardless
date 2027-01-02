import React, { useEffect, useState } from 'react';
import {
  Building2,
  Landmark,
  Plus,
  Save,
  SlidersHorizontal,
  Trash2,
  Users,
} from 'lucide-react';
import {
  cardlessClient,
  type AccountStatus,
  type AccountType,
  type BankPolicyConfig,
  type BranchRole,
  type CardlessBank,
  type CardlessBranch,
  type KycStatus,
  type SyntheticAccount,
} from '../lib/cardlessClient.ts';
import { formatINR } from '../types/domain.ts';

interface CardlessBankPolicyViewProps {
  banks: CardlessBank[];
  branches: CardlessBranch[];
  accounts: SyntheticAccount[];
  onLoadFixtures: () => Promise<void>;
  fixtureBusy: boolean;
  onRefresh: () => Promise<void>;
}

type AdminSubTab = 'policies' | 'branches' | 'accounts';

const ACCOUNT_TYPES: AccountType[] = ['Savings', 'Current', 'Salary'];

export const CardlessBankPolicyView: React.FC<CardlessBankPolicyViewProps> = ({
  banks,
  branches,
  accounts,
  onLoadFixtures,
  fixtureBusy,
  onRefresh,
}) => {
  const [subTab, setSubTab] = useState<AdminSubTab>('policies');
  const [selectedBankId, setSelectedBankId] = useState(banks[0]?.bankId || '');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create bank form
  const [bankForm, setBankForm] = useState({
    legalName: '',
    tradeName: '',
    swiftBic: '',
    licenceRef: '',
    country: 'India',
  });

  // Policy draft
  const [policyDraft, setPolicyDraft] = useState<BankPolicyConfig | null>(null);

  // Create branch form
  const [branchForm, setBranchForm] = useState({
    branchCode: '',
    branchName: '',
    city: '',
    routingCode: '',
    branchRole: 'Visiting' as BranchRole,
    availableCashBalance: '100000',
  });

  // Create synthetic account form
  const [accountForm, setAccountForm] = useState({
    homeBranchId: '',
    customerRef: '',
    customerDisplayName: '',
    accountLast4: '1234',
    accountType: 'Savings' as AccountType,
    accountStatus: 'ACTIVE' as AccountStatus,
    kycStatus: 'VERIFIED' as KycStatus,
    cardlessEnabled: true,
    availableBalance: '50000',
    priorDailyUsage: '0',
    priorDailyCount: '0',
  });

  // Inline branch cash edits
  const [cashDrafts, setCashDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!selectedBankId && banks[0]) {
      setSelectedBankId(banks[0].bankId);
    } else if (selectedBankId && !banks.some((b) => b.bankId === selectedBankId)) {
      setSelectedBankId(banks[0]?.bankId || '');
    }
  }, [banks, selectedBankId]);

  const activeBank = banks.find((b) => b.bankId === selectedBankId) || null;
  const bankBranches = branches.filter((b) => b.bankId === selectedBankId);
  const bankAccounts = accounts.filter((a) => a.bankId === selectedBankId);

  useEffect(() => {
    setPolicyDraft(activeBank ? { ...activeBank.policy, eligibleAccountTypes: [...activeBank.policy.eligibleAccountTypes] } : null);
  }, [activeBank]);

  useEffect(() => {
    if (bankBranches.length > 0 && !bankBranches.some((b) => b.branchId === accountForm.homeBranchId)) {
      setAccountForm((prev) => ({ ...prev, homeBranchId: bankBranches[0].branchId }));
    }
  }, [bankBranches, accountForm.homeBranchId]);

  const handleCreateBank = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await cardlessClient.createBank({
        legalName: bankForm.legalName,
        tradeName: bankForm.tradeName || bankForm.legalName,
        swiftBic: bankForm.swiftBic,
        licenceRef: bankForm.licenceRef,
        country: bankForm.country,
      });
      setBankForm({ legalName: '', tradeName: '', swiftBic: '', licenceRef: '', country: 'India' });
      setSelectedBankId(res.bank.bankId);
      await onRefresh();
      setFeedback({ type: 'ok', text: `Registered participating bank ${res.bank.tradeName}.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to create bank.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBank || !policyDraft) return;
    setBusy(true);
    setFeedback(null);
    try {
      await cardlessClient.updateBankPolicy(activeBank.bankId, {
        ...policyDraft,
        isSampleConfig: false,
      });
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: `Policy saved for ${activeBank.tradeName}. New withdrawal requests will immediately enforce these thresholds.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save policy.' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAccountType = (type: AccountType) => {
    if (!policyDraft) return;
    const exists = policyDraft.eligibleAccountTypes.includes(type);
    const next = exists
      ? policyDraft.eligibleAccountTypes.filter((t) => t !== type)
      : [...policyDraft.eligibleAccountTypes, type];
    setPolicyDraft({ ...policyDraft, eligibleAccountTypes: next });
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBank) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await cardlessClient.createBranch({
        bankId: activeBank.bankId,
        branchCode: branchForm.branchCode,
        branchName: branchForm.branchName,
        city: branchForm.city,
        routingCode: branchForm.routingCode,
        branchRole: branchForm.branchRole,
        availableCashBalance: Number(branchForm.availableCashBalance) || 0,
      });
      setBranchForm({
        branchCode: '',
        branchName: '',
        city: '',
        routingCode: '',
        branchRole: 'Visiting',
        availableCashBalance: '100000',
      });
      await onRefresh();
      setFeedback({ type: 'ok', text: `Added branch ${res.branch.branchCode} (${res.branch.branchName}).` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to create branch.' });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateBranchCash = async (branch: CardlessBranch) => {
    const raw = cashDrafts[branch.branchId];
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) {
      setFeedback({ type: 'err', text: 'Enter a valid non-negative cash balance.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      await cardlessClient.updateBranch(branch.branchId, { availableCashBalance: value });
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: `Updated simulated cash balance for ${branch.branchCode} to ${formatINR(value)}.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBranchStatus = async (branch: CardlessBranch) => {
    setBusy(true);
    setFeedback(null);
    try {
      const next = branch.status === 'Active' ? 'Suspended' : 'Active';
      await cardlessClient.updateBranch(branch.branchId, { status: next });
      await onRefresh();
      setFeedback({ type: 'ok', text: `Branch ${branch.branchCode} status changed to ${next}.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBank) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await cardlessClient.createAccount({
        bankId: activeBank.bankId,
        homeBranchId: accountForm.homeBranchId,
        customerRef: accountForm.customerRef,
        customerDisplayName: accountForm.customerDisplayName,
        accountLast4: accountForm.accountLast4,
        accountType: accountForm.accountType,
        accountStatus: accountForm.accountStatus,
        kycStatus: accountForm.kycStatus,
        cardlessEnabled: accountForm.cardlessEnabled,
        availableBalance: Number(accountForm.availableBalance) || 0,
        priorDailyUsage: Number(accountForm.priorDailyUsage) || 0,
        priorDailyCount: Number(accountForm.priorDailyCount) || 0,
      });
      setAccountForm((prev) => ({
        ...prev,
        customerRef: '',
        customerDisplayName: '',
        accountLast4: '1234',
      }));
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: `Created synthetic account ${res.account.customerRef} (${res.account.maskedAccountNumber}).`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to create account.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async (accountId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await cardlessClient.deleteAccount(accountId);
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Synthetic account removed.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#2563EB]">
            Configurable Bank Rules &amp; Synthetic Data
          </p>
          <h1 className="text-2xl font-bold text-[#172554] tracking-tight">Bank &amp; Policy</h1>
          <p className="text-sm text-[#64748B]">
            Register participating banks, configure every limit, charge, tax, token expiry, and OTP parameter per bank, manage branch cash balances, and create synthetic test accounts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {banks.length > 0 && (
            <select
              value={selectedBankId}
              onChange={(e) => setSelectedBankId(e.target.value)}
              aria-label="Select participating bank"
              className="h-10 px-3 rounded-xl border border-[#E2E8F0] bg-white text-sm text-[#172554] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            >
              {banks.map((b) => (
                <option key={b.bankId} value={b.bankId}>
                  {b.tradeName} ({b.status})
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            disabled={fixtureBusy}
            onClick={() => void onLoadFixtures()}
            className="h-10 px-4 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#2563EB] text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            {fixtureBusy ? 'Loading...' : 'Load Demo Fixtures'}
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#E2E8F0] pb-2">
        {(
          [
            { key: 'policies', label: 'Banks & Policies', Icon: SlidersHorizontal },
            { key: 'branches', label: 'Branches & Cash', Icon: Landmark },
            { key: 'accounts', label: 'Synthetic Accounts', Icon: Users },
          ] as const
        ).map(({ key, label, Icon }) => {
          const active = subTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                active
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-white border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </div>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`rounded-xl px-4 py-3 text-xs border flex items-center justify-between gap-3 ${
            feedback.type === 'err'
              ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
              : 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline font-semibold cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Sub-Tab 1: Banks & Policies */}
      {subTab === 'policies' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
          {/* Register bank */}
          <form
            onSubmit={handleCreateBank}
            className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4 h-fit"
          >
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
              <h2 className="text-sm font-bold text-[#172554]">Register Participating Bank</h2>
            </div>

            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-medium text-[#475569]">Legal Name</span>
                <input
                  required
                  value={bankForm.legalName}
                  onChange={(e) => setBankForm((p) => ({ ...p, legalName: e.target.value }))}
                  placeholder="e.g. Regional Bank POC Ltd."
                  className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-sm text-[#172554]"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-[#475569]">Display / Trade Name</span>
                <input
                  value={bankForm.tradeName}
                  onChange={(e) => setBankForm((p) => ({ ...p, tradeName: e.target.value }))}
                  placeholder="e.g. Regional Bank"
                  className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-sm text-[#172554]"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-[#475569]">SWIFT / BIC</span>
                <input
                  required
                  value={bankForm.swiftBic}
                  onChange={(e) => setBankForm((p) => ({ ...p, swiftBic: e.target.value.toUpperCase() }))}
                  placeholder="SMPLINBBXXX"
                  className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-[#475569]">Licence Reference (POC)</span>
                <input
                  value={bankForm.licenceRef}
                  onChange={(e) => setBankForm((p) => ({ ...p, licenceRef: e.target.value }))}
                  placeholder="POC-LIC-001"
                  className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full h-10 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Register Bank
            </button>
          </form>

          {/* Policy editor */}
          <div className="xl:col-span-2 bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4">
            {!activeBank || !policyDraft ? (
              <div className="p-8 text-center space-y-2">
                <SlidersHorizontal className="w-7 h-7 text-[#94A3B8] mx-auto" aria-hidden="true" />
                <p className="text-sm font-semibold text-[#172554]">No bank selected</p>
                <p className="text-xs text-[#64748B]">
                  Register a bank or click Load Demo Fixtures to configure withdrawal limits, fees, taxes, token expiry, and OTP rules.
                </p>
              </div>
            ) : (
              <form onSubmit={handleSavePolicy} className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E2E8F0] pb-3">
                  <div>
                    <h2 className="text-base font-bold text-[#172554]">
                      Configurable Policy Engine — {activeBank.tradeName}
                    </h2>
                    <p className="text-xs text-[#64748B]">
                      {policyDraft.isSampleConfig
                        ? 'Currently using clearly marked sample fixture values (not a universal banking rule). Adjust and save to customize.'
                        : 'Custom bank-configured policy active for all new withdrawal requests.'}
                    </p>
                  </div>
                  <span className="text-[11px] font-mono text-[#64748B]">
                    Live Integration: {activeBank.liveIntegrationStatus}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="font-medium text-[#475569]">Policy Label</span>
                    <input
                      value={policyDraft.policyLabel}
                      onChange={(e) => setPolicyDraft({ ...policyDraft, policyLabel: e.target.value })}
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-sm text-[#172554]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[#475569]">Per-Txn Limit (INR)</span>
                    <input
                      type="number"
                      min={1}
                      value={policyDraft.perTransactionLimit}
                      onChange={(e) =>
                        setPolicyDraft({ ...policyDraft, perTransactionLimit: Number(e.target.value) })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[#475569]">Daily Limit (INR)</span>
                    <input
                      type="number"
                      min={1}
                      value={policyDraft.dailyLimit}
                      onChange={(e) =>
                        setPolicyDraft({ ...policyDraft, dailyLimit: Number(e.target.value) })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[#475569]">Max Daily Count</span>
                    <input
                      type="number"
                      min={1}
                      value={policyDraft.maxDailyCount}
                      onChange={(e) =>
                        setPolicyDraft({ ...policyDraft, maxDailyCount: Number(e.target.value) })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[#475569]">Minimum Amount (INR)</span>
                    <input
                      type="number"
                      min={1}
                      value={policyDraft.minimumWithdrawalAmount}
                      onChange={(e) =>
                        setPolicyDraft({
                          ...policyDraft,
                          minimumWithdrawalAmount: Number(e.target.value),
                        })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[#475569]">Amount Increment (INR)</span>
                    <input
                      type="number"
                      min={1}
                      value={policyDraft.amountIncrement}
                      onChange={(e) =>
                        setPolicyDraft({ ...policyDraft, amountIncrement: Number(e.target.value) })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[#475569]">Flat Service Charge (INR)</span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={policyDraft.serviceChargeFlat}
                      onChange={(e) =>
                        setPolicyDraft({ ...policyDraft, serviceChargeFlat: Number(e.target.value) })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[#475569]">Service Charge (%)</span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={policyDraft.serviceChargePercent}
                      onChange={(e) =>
                        setPolicyDraft({
                          ...policyDraft,
                          serviceChargePercent: Number(e.target.value),
                        })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[#475569]">Tax on Charge (%)</span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={policyDraft.taxPercent}
                      onChange={(e) =>
                        setPolicyDraft({ ...policyDraft, taxPercent: Number(e.target.value) })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[#475569]">Token Expiry (minutes)</span>
                    <input
                      type="number"
                      min={1}
                      value={policyDraft.tokenExpiryMinutes}
                      onChange={(e) =>
                        setPolicyDraft({ ...policyDraft, tokenExpiryMinutes: Number(e.target.value) })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[#475569]">OTP Expiry (minutes)</span>
                    <input
                      type="number"
                      min={1}
                      value={policyDraft.otpExpiryMinutes}
                      onChange={(e) =>
                        setPolicyDraft({ ...policyDraft, otpExpiryMinutes: Number(e.target.value) })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[#475569]">OTP Max Attempts</span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={policyDraft.otpMaxAttempts}
                      onChange={(e) =>
                        setPolicyDraft({ ...policyDraft, otpMaxAttempts: Number(e.target.value) })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[#475569]">OTP Resend Cooldown (sec)</span>
                    <input
                      type="number"
                      min={0}
                      value={policyDraft.otpResendCooldownSeconds}
                      onChange={(e) =>
                        setPolicyDraft({
                          ...policyDraft,
                          otpResendCooldownSeconds: Number(e.target.value),
                        })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[#475569]">OTP Max Resends</span>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      value={policyDraft.otpMaxResends}
                      onChange={(e) =>
                        setPolicyDraft({ ...policyDraft, otpMaxResends: Number(e.target.value) })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[#475569]">Risk Auto-Approval Max (INR)</span>
                    <input
                      type="number"
                      min={1}
                      value={policyDraft.riskMaxAutoAmount}
                      onChange={(e) =>
                        setPolicyDraft({ ...policyDraft, riskMaxAutoAmount: Number(e.target.value) })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-[#E2E8F0] text-xs">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="font-semibold text-[#475569]">Eligible Account Types:</span>
                    {ACCOUNT_TYPES.map((type) => (
                      <label key={type} className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={policyDraft.eligibleAccountTypes.includes(type)}
                          onChange={() => handleToggleAccountType(type)}
                          className="rounded border-[#CBD5E1] text-[#2563EB]"
                        />
                        <span className="text-[#172554]">{type}</span>
                      </label>
                    ))}
                  </div>

                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={policyDraft.allowCrossBranch}
                      onChange={(e) =>
                        setPolicyDraft({ ...policyDraft, allowCrossBranch: e.target.checked })
                      }
                      className="rounded border-[#CBD5E1] text-[#2563EB]"
                    />
                    <span className="font-medium text-[#172554]">Allow Cross-Branch Withdrawal</span>
                  </label>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={busy || policyDraft.eligibleAccountTypes.length === 0}
                    className="h-10 px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    Save Policy Configuration
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Sub-Tab 2: Branches & Simulated Cash */}
      {subTab === 'branches' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
          <form
            onSubmit={handleCreateBranch}
            className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-3 text-xs h-fit"
          >
            <h2 className="text-sm font-bold text-[#172554]">Add Branch</h2>
            {!activeBank ? (
              <p className="text-[#64748B]">Register or select a bank first.</p>
            ) : (
              <>
                <label className="block space-y-1">
                  <span className="font-medium text-[#475569]">Branch Code</span>
                  <input
                    required
                    value={branchForm.branchCode}
                    onChange={(e) =>
                      setBranchForm((p) => ({ ...p, branchCode: e.target.value.toUpperCase() }))
                    }
                    placeholder="DEL-VIS1"
                    className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-[#475569]">Branch Name</span>
                  <input
                    required
                    value={branchForm.branchName}
                    onChange={(e) => setBranchForm((p) => ({ ...p, branchName: e.target.value }))}
                    placeholder="Connaught Place Branch"
                    className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-sm text-[#172554]"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="font-medium text-[#475569]">City</span>
                    <input
                      required
                      value={branchForm.city}
                      onChange={(e) => setBranchForm((p) => ({ ...p, city: e.target.value }))}
                      placeholder="New Delhi"
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-sm text-[#172554]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-medium text-[#475569]">Routing Code</span>
                    <input
                      required
                      value={branchForm.routingCode}
                      onChange={(e) =>
                        setBranchForm((p) => ({ ...p, routingCode: e.target.value.toUpperCase() }))
                      }
                      placeholder="SMPL0000303"
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="font-medium text-[#475569]">Role</span>
                    <select
                      value={branchForm.branchRole}
                      onChange={(e) =>
                        setBranchForm((p) => ({ ...p, branchRole: e.target.value as BranchRole }))
                      }
                      className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] bg-white text-sm text-[#172554]"
                    >
                      <option value="Home">Home</option>
                      <option value="Visiting">Visiting</option>
                      <option value="Both">Both</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="font-medium text-[#475569]">Simulated Cash (INR)</span>
                    <input
                      type="number"
                      min={0}
                      value={branchForm.availableCashBalance}
                      onChange={(e) =>
                        setBranchForm((p) => ({ ...p, availableCashBalance: e.target.value }))
                      }
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full h-10 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Add Branch
                </button>
              </>
            )}
          </form>

          <div className="xl:col-span-2 bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden">
            {bankBranches.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#64748B]">
                No branches configured for this bank yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                      <th className="px-4 py-3">Branch</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Simulated Cash Balance</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {bankBranches.map((br) => (
                      <tr key={br.branchId}>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#172554]">{br.branchName}</div>
                          <div className="font-mono text-[#64748B]">
                            {br.branchCode} · {br.city}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[#475569]">{br.branchRole}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`font-semibold ${
                              br.status === 'Active' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                            }`}
                          >
                            {br.status}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min={0}
                              value={
                                cashDrafts[br.branchId] ?? String(br.availableCashBalance)
                              }
                              onChange={(e) =>
                                setCashDrafts((prev) => ({
                                  ...prev,
                                  [br.branchId]: e.target.value,
                                }))
                              }
                              className="w-28 h-8 px-2 rounded-lg border border-[#E2E8F0] font-mono text-xs text-[#172554]"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleUpdateBranchCash(br)}
                              className="h-8 px-2.5 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] font-semibold cursor-pointer"
                            >
                              Update
                            </button>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleBranchStatus(br)}
                            className="h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#475569] font-medium cursor-pointer"
                          >
                            {br.status === 'Active' ? 'Suspend' : 'Activate'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-Tab 3: Synthetic Accounts */}
      {subTab === 'accounts' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
          <form
            onSubmit={handleCreateAccount}
            className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-3 text-xs h-fit"
          >
            <h2 className="text-sm font-bold text-[#172554]">Create Synthetic Account</h2>
            {!activeBank || bankBranches.length === 0 ? (
              <p className="text-[#64748B]">Add a bank and at least one home branch first.</p>
            ) : (
              <>
                <label className="block space-y-1">
                  <span className="font-medium text-[#475569]">Home Branch</span>
                  <select
                    value={accountForm.homeBranchId}
                    onChange={(e) =>
                      setAccountForm((p) => ({ ...p, homeBranchId: e.target.value }))
                    }
                    className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] bg-white text-sm text-[#172554]"
                  >
                    {bankBranches.map((br) => (
                      <option key={br.branchId} value={br.branchId}>
                        {br.branchCode} — {br.branchName}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="font-medium text-[#475569]">Customer Ref</span>
                    <input
                      required
                      value={accountForm.customerRef}
                      onChange={(e) =>
                        setAccountForm((p) => ({ ...p, customerRef: e.target.value.toUpperCase() }))
                      }
                      placeholder="TEST-CUST-01"
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-medium text-[#475569]">Last 4 Digits</span>
                    <input
                      maxLength={4}
                      value={accountForm.accountLast4}
                      onChange={(e) =>
                        setAccountForm((p) => ({ ...p, accountLast4: e.target.value }))
                      }
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] font-mono text-sm text-[#172554]"
                    />
                  </label>
                </div>
                <label className="block space-y-1">
                  <span className="font-medium text-[#475569]">Display Name (Synthetic)</span>
                  <input
                    required
                    value={accountForm.customerDisplayName}
                    onChange={(e) =>
                      setAccountForm((p) => ({ ...p, customerDisplayName: e.target.value }))
                    }
                    placeholder="Test Customer One"
                    className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-sm text-[#172554]"
                  />
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <label className="block space-y-1">
                    <span className="font-medium text-[#475569]">Type</span>
                    <select
                      value={accountForm.accountType}
                      onChange={(e) =>
                        setAccountForm((p) => ({
                          ...p,
                          accountType: e.target.value as AccountType,
                        }))
                      }
                      className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] bg-white text-xs text-[#172554]"
                    >
                      {ACCOUNT_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="font-medium text-[#475569]">Status</span>
                    <select
                      value={accountForm.accountStatus}
                      onChange={(e) =>
                        setAccountForm((p) => ({
                          ...p,
                          accountStatus: e.target.value as AccountStatus,
                        }))
                      }
                      className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] bg-white text-xs text-[#172554]"
                    >
                      <option value="ACTIVE">ACTIVE</option>
                      <option value="FROZEN">FROZEN</option>
                      <option value="DORMANT">DORMANT</option>
                      <option value="CLOSED">CLOSED</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="font-medium text-[#475569]">KYC</span>
                    <select
                      value={accountForm.kycStatus}
                      onChange={(e) =>
                        setAccountForm((p) => ({ ...p, kycStatus: e.target.value as KycStatus }))
                      }
                      className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] bg-white text-xs text-[#172554]"
                    >
                      <option value="VERIFIED">VERIFIED</option>
                      <option value="PENDING">PENDING</option>
                      <option value="EXPIRED">EXPIRED</option>
                    </select>
                  </label>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <label className="block space-y-1">
                    <span className="font-medium text-[#475569]">Balance</span>
                    <input
                      type="number"
                      min={0}
                      value={accountForm.availableBalance}
                      onChange={(e) =>
                        setAccountForm((p) => ({ ...p, availableBalance: e.target.value }))
                      }
                      className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] font-mono text-xs text-[#172554]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-medium text-[#475569]">Used Today</span>
                    <input
                      type="number"
                      min={0}
                      value={accountForm.priorDailyUsage}
                      onChange={(e) =>
                        setAccountForm((p) => ({ ...p, priorDailyUsage: e.target.value }))
                      }
                      className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] font-mono text-xs text-[#172554]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-medium text-[#475569]">Count Today</span>
                    <input
                      type="number"
                      min={0}
                      value={accountForm.priorDailyCount}
                      onChange={(e) =>
                        setAccountForm((p) => ({ ...p, priorDailyCount: e.target.value }))
                      }
                      className="w-full h-9 px-2 rounded-lg border border-[#E2E8F0] font-mono text-xs text-[#172554]"
                    />
                  </label>
                </div>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={accountForm.cardlessEnabled}
                    onChange={(e) =>
                      setAccountForm((p) => ({ ...p, cardlessEnabled: e.target.checked }))
                    }
                    className="rounded border-[#CBD5E1] text-[#2563EB]"
                  />
                  <span className="font-medium text-[#172554]">Cardless Channel Enabled</span>
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full h-10 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Create Synthetic Account
                </button>
              </>
            )}
          </form>

          <div className="xl:col-span-2 bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden">
            {bankAccounts.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#64748B]">
                No synthetic accounts created yet. Create one manually or click Load Demo Fixtures.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Account</th>
                      <th className="px-4 py-3">Status / KYC</th>
                      <th className="px-4 py-3 text-right">Balance</th>
                      <th className="px-4 py-3 text-right">Prior Daily</th>
                      <th className="px-4 py-3 text-right">Delete</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {bankAccounts.map((acc) => (
                      <tr key={acc.accountId}>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#172554]">
                            {acc.customerDisplayName}
                          </div>
                          <div className="font-mono text-[#64748B]">{acc.customerRef}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-mono text-[#172554]">{acc.maskedAccountNumber}</div>
                          <div className="text-[#64748B]">
                            {acc.accountType} · {acc.cardlessEnabled ? 'Enabled' : 'Disabled'}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div
                            className={`font-semibold ${
                              acc.accountStatus === 'ACTIVE' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                            }`}
                          >
                            {acc.accountStatus}
                          </div>
                          <div
                            className={
                              acc.kycStatus === 'VERIFIED' ? 'text-[#64748B]' : 'text-[#D97706]'
                            }
                          >
                            KYC: {acc.kycStatus}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#172554]">
                          {formatINR(acc.availableBalance)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#64748B]">
                          {formatINR(acc.priorDailyUsage)} ({acc.priorDailyCount})
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDeleteAccount(acc.accountId)}
                            aria-label={`Delete ${acc.customerRef}`}
                            className="w-8 h-8 rounded-lg border border-[#E2E8F0] hover:bg-[#FEF2F2] hover:border-[#FECACA] text-[#64748B] hover:text-[#DC2626] inline-flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
