import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  GitBranch,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Users,
} from 'lucide-react';
import {
  pocClient,
  type PocBank,
  type PocBranch,
  type PocBranchType,
  type PocTestCustomer,
} from '../lib/pocClient.ts';
import { formatINR } from '../types/domain.ts';

interface BankBranchManagerViewProps {
  banks: PocBank[];
  branches: PocBranch[];
  testCustomers: PocTestCustomer[];
  onRefresh: () => Promise<void>;
}

type ManagerTab = 'banks' | 'branches' | 'customers';

export const BankBranchManagerView: React.FC<BankBranchManagerViewProps> = ({
  banks,
  branches,
  testCustomers,
  onRefresh,
}) => {
  const [tab, setTab] = useState<ManagerTab>('banks');
  const [bankSearch, setBankSearch] = useState('');
  const [bankStatusFilter, setBankStatusFilter] = useState<'ALL' | 'Active' | 'Suspended'>('ALL');
  const [showRegisterForm, setShowRegisterForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Bank creation form
  const [legalName, setLegalName] = useState('');
  const [tradeName, setTradeName] = useState('');
  const [swiftBic, setSwiftBic] = useState('');
  const [regulatoryRef, setRegulatoryRef] = useState('');
  const [country, setCountry] = useState('India');
  const [perTxnLimit, setPerTxnLimit] = useState('20000');
  const [dailyLimit, setDailyLimit] = useState('40000');
  const [reviewThreshold, setReviewThreshold] = useState('15000');
  const [maxDailyCount, setMaxDailyCount] = useState('3');

  // Policy editing state
  const [editingPolicyBankId, setEditingPolicyBankId] = useState<string | null>(null);
  const [policyDraft, setPolicyDraft] = useState({
    perTransactionLimit: '',
    dailyLimit: '',
    manualReviewThreshold: '',
    maxDailyCount: '',
    allowCrossBranch: true,
    policyLabel: '',
  });

  // Branch creation form (no auto-selected bank!)
  const [branchBankId, setBranchBankId] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [branchName, setBranchName] = useState('');
  const [branchCity, setBranchCity] = useState('');
  const [routingCode, setRoutingCode] = useState('');
  const [branchType, setBranchType] = useState<PocBranchType>('Both');

  // Opt-in synthetic test customer form (no auto-selected bank/branch!)
  const [custBankId, setCustBankId] = useState('');
  const [custHomeBranchId, setCustHomeBranchId] = useState('');
  const [custRef, setCustRef] = useState('');
  const [custName, setCustName] = useState('');
  const [custLast4, setCustLast4] = useState('1042');
  const [custStatus, setCustStatus] = useState<'ACTIVE' | 'FROZEN' | 'DORMANT'>('ACTIVE');
  const [custBalance, setCustBalance] = useState('100000');
  const [custPriorUsage, setCustPriorUsage] = useState('0');
  const [custRisk, setCustRisk] = useState<'LOW' | 'ELEVATED'>('LOW');
  const [fixtureBankId, setFixtureBankId] = useState('');

  useEffect(() => {
    if (branchBankId && !banks.some((b) => b.bankId === branchBankId)) setBranchBankId('');
    if (custBankId && !banks.some((b) => b.bankId === custBankId)) {
      setCustBankId('');
      setCustHomeBranchId('');
    }
    if (fixtureBankId && !banks.some((b) => b.bankId === fixtureBankId)) setFixtureBankId('');
  }, [banks, branchBankId, custBankId, fixtureBankId]);

  const homeEligibleBranchesForCust = branches.filter(
    (b) => b.bankId === custBankId && b.branchType !== 'Visiting' && b.status === 'Active'
  );

  const openPolicyEditor = (bank: PocBank) => {
    setEditingPolicyBankId(bank.bankId);
    setPolicyDraft({
      perTransactionLimit: String(bank.withdrawalPolicy.perTransactionLimit),
      dailyLimit: String(bank.withdrawalPolicy.dailyLimit),
      manualReviewThreshold: String(bank.withdrawalPolicy.manualReviewThreshold),
      maxDailyCount: String(bank.withdrawalPolicy.maxDailyCount),
      allowCrossBranch: bank.withdrawalPolicy.allowCrossBranch,
      policyLabel: bank.withdrawalPolicy.policyLabel,
    });
  };

  const handleCreateBank = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await pocClient.createBank({
        legalName,
        tradeName: tradeName || legalName,
        swiftBic,
        regulatoryRef,
        country,
        perTransactionLimit: Number(perTxnLimit),
        dailyLimit: Number(dailyLimit),
        manualReviewThreshold: Number(reviewThreshold),
        maxDailyCount: Number(maxDailyCount),
      });
      setLegalName('');
      setTradeName('');
      setSwiftBic('');
      setRegulatoryRef('');
      setShowRegisterForm(false);
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Participating bank registered with its configured withdrawal policy.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to register bank.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSavePolicy = async (bankId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await pocClient.updateBankPolicy(bankId, {
        perTransactionLimit: Number(policyDraft.perTransactionLimit),
        dailyLimit: Number(policyDraft.dailyLimit),
        manualReviewThreshold: Number(policyDraft.manualReviewThreshold),
        maxDailyCount: Number(policyDraft.maxDailyCount),
        allowCrossBranch: policyDraft.allowCrossBranch,
        policyLabel: policyDraft.policyLabel,
      });
      setEditingPolicyBankId(null);
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Bank withdrawal policy updated.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update policy.' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBankStatus = async (bank: PocBank) => {
    setBusy(true);
    setFeedback(null);
    try {
      await pocClient.updateBankStatus(bank.bankId, bank.status === 'Active' ? 'Suspended' : 'Active');
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update bank status.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await pocClient.createBranch({
        bankId: branchBankId,
        branchCode,
        branchName,
        city: branchCity,
        routingCode,
        branchType,
      });
      setBranchCode('');
      setBranchName('');
      setBranchCity('');
      setRoutingCode('');
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Branch added to participating bank.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to add branch.' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBranchStatus = async (branch: PocBranch) => {
    setBusy(true);
    setFeedback(null);
    try {
      await pocClient.updateBranch(branch.branchId, {
        status: branch.status === 'Active' ? 'Suspended' : 'Active',
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to update branch.' });
    } finally {
      setBusy(false);
    }
  };

  const handleChangeBranchType = async (branch: PocBranch, nextType: PocBranchType) => {
    setBusy(true);
    setFeedback(null);
    try {
      await pocClient.updateBranch(branch.branchId, { branchType: nextType });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to update branch role.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await pocClient.createTestCustomer({
        bankId: custBankId,
        homeBranchId: custHomeBranchId,
        customerRef: custRef,
        fullName: custName,
        accountLast4: custLast4,
        accountStatus: custStatus,
        availableBalance: Number(custBalance),
        priorDailyUsage: Number(custPriorUsage),
        riskFlag: custRisk,
      });
      setCustRef('');
      setCustName('');
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Synthetic test customer record created (explicitly labeled synthetic).' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to add test customer.' });
    } finally {
      setBusy(false);
    }
  };

  const handleLoadFixtures = async () => {
    if (!fixtureBankId) {
      setFeedback({ type: 'err', text: 'Select a bank with at least one Home-eligible branch first.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await pocClient.loadSyntheticFixtures(fixtureBankId);
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: `Loaded ${res.created.length} synthetic test customer record(s)${
          res.skipped > 0 ? ` (${res.skipped} already existed)` : ''
        }.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load synthetic records.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCustomer = async (customerId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await pocClient.deleteTestCustomer(customerId);
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to delete test customer.' });
    } finally {
      setBusy(false);
    }
  };

  const filteredBanks = banks.filter((b) => {
    if (bankStatusFilter !== 'ALL' && b.status !== bankStatusFilter) return false;
    const q = bankSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      b.tradeName.toLowerCase().includes(q) ||
      b.legalName.toLowerCase().includes(q) ||
      b.swiftBic.toLowerCase().includes(q) ||
      (b.regulatoryRef || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      {/* Header matching Screenshot 4 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold tracking-[0.06em] uppercase text-[#2563EB]">
            Federated Banking Directory
            <span className="mx-2 text-[#93C5FD]" aria-hidden="true">·</span>
            Multi-Bank Participating Network
          </p>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#172554]">
            Registered Banking Institutions &amp; Directory
          </h1>
          <p className="text-sm text-[#64748B]">
            Authorized banking institutions permitted to participate in the SecureCross cross-branch
            identity and cash authorization framework.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setTab('banks');
            setShowRegisterForm((v) => !v);
          }}
          className="inline-flex items-center gap-1.5 min-h-[42px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Register a Bank
        </button>
      </div>

      {/* Section tabs with right-aligned federation indicator */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0]">
        <div className="flex flex-wrap gap-2">
          {[
            { key: 'banks' as const, label: `Approved Banks Directory (${banks.length})`, Icon: Building2 },
            { key: 'branches' as const, label: `Branches (${branches.length})`, Icon: GitBranch },
            { key: 'customers' as const, label: `Synthetic Customers (${testCustomers.length})`, Icon: Users },
          ].map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                tab === key
                  ? 'border-[#2563EB] text-[#2563EB]'
                  : 'border-transparent text-[#64748B] hover:text-[#172554]'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#16A34A] pb-2 sm:pb-0">
          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          Core Banking Federation (Simulated)
        </span>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`rounded-xl px-4 py-3 text-sm border flex items-start gap-2.5 ${
            feedback.type === 'ok'
              ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {tab === 'banks' && (
        <div className="space-y-5">
          {/* Search + Category filter row matching Screenshot 4 */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search
                className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={bankSearch}
                onChange={(e) => setBankSearch(e.target.value)}
                placeholder="Search bank name, licence number..."
                className="w-full min-h-[40px] pl-9 pr-3 text-xs bg-white border border-[#E2E8F0] rounded-xl focus:outline-none focus:border-[#2563EB]"
              />
            </div>
            <div className="inline-flex items-center gap-2 text-xs">
              <span className="font-semibold uppercase tracking-[0.04em] text-[#64748B]">Type:</span>
              <select
                aria-label="Filter banks by status"
                value={bankStatusFilter}
                onChange={(e) =>
                  setBankStatusFilter(e.target.value as 'ALL' | 'Active' | 'Suspended')
                }
                className="min-h-[40px] px-3 text-xs bg-white border border-[#E2E8F0] rounded-xl text-[#172554]"
              >
                <option value="ALL">All Categories</option>
                <option value="Active">Active</option>
                <option value="Suspended">Suspended</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {showRegisterForm && (
          <form
            onSubmit={handleCreateBank}
            className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4 h-fit"
          >
            <div className="flex items-center gap-2 text-base font-semibold text-[#172554]">
              <Plus className="w-4 h-4 text-[#2563EB]" />
              Register Participating Bank
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#172554] mb-1">Legal Name</label>
                <input
                  type="text"
                  required
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  placeholder="e.g. Demo Cooperative Bank Ltd."
                  className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172554] mb-1">Short / Trade Name</label>
                <input
                  type="text"
                  required
                  value={tradeName}
                  onChange={(e) => setTradeName(e.target.value)}
                  placeholder="e.g. Demo Bank"
                  className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172554] mb-1">SWIFT / BIC (8–11)</label>
                <input
                  type="text"
                  required
                  value={swiftBic}
                  onChange={(e) => setSwiftBic(e.target.value.toUpperCase())}
                  placeholder="DEMOINBBXXX"
                  className="w-full min-h-[40px] px-3 py-2 text-sm font-mono uppercase border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172554] mb-1">Regulatory Ref (Optional)</label>
                <input
                  type="text"
                  value={regulatoryRef}
                  onChange={(e) => setRegulatoryRef(e.target.value)}
                  placeholder="POC-REF-001"
                  className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172554] mb-1">Country</label>
                <input
                  type="text"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-[#E2E8F0] space-y-3">
              <p className="text-xs font-semibold text-[#172554]">
                Initial Bank-Specific Withdrawal Policy (Configurable)
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#64748B] mb-1">Per-Txn Limit (₹)</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={perTxnLimit}
                    onChange={(e) => setPerTxnLimit(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#64748B] mb-1">Daily Limit (₹)</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={dailyLimit}
                    onChange={(e) => setDailyLimit(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#64748B] mb-1">Manual Review Above (₹)</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={reviewThreshold}
                    onChange={(e) => setReviewThreshold(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#64748B] mb-1">Max Daily Txns</label>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    required
                    value={maxDailyCount}
                    onChange={(e) => setMaxDailyCount(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg tabular-nums"
                  />
                </div>
              </div>
              <p className="text-[11px] text-[#64748B]">
                Limits are configured per bank inside this POC and do not represent a universal or regulatory limit. Live banking integration remains DISABLED.
              </p>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[42px] px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Saving...' : 'Register Bank'}
            </button>
          </form>

          )}

          <div className={`${showRegisterForm ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-4`}>
            {filteredBanks.length === 0 ? (
              <div className="bg-white border border-[#E2E8F0] rounded-2xl p-14 text-center space-y-3">
                <Building2 className="w-9 h-9 text-[#94A3B8] mx-auto" aria-hidden="true" />
                <p className="text-base font-bold text-[#172554]">No banks registered yet.</p>
                <p className="text-xs text-[#64748B] max-w-sm mx-auto">
                  Submit a bank application to register a participating institution, declare
                  regulatory licence, and register authorized branches.
                </p>
                {!showRegisterForm && (
                  <button
                    type="button"
                    onClick={() => setShowRegisterForm(true)}
                    className="mt-1 inline-flex items-center gap-1.5 min-h-[40px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    Register a Bank
                  </button>
                )}
              </div>
            ) : (
              filteredBanks.map((bank) => {
                const bankBranchCount = branches.filter((b) => b.bankId === bank.bankId).length;
                const isEditing = editingPolicyBankId === bank.bankId;
                return (
                  <div
                    key={bank.bankId}
                    className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-base font-semibold text-[#172554]">{bank.tradeName}</h3>
                        <p className="text-xs text-[#64748B] mt-0.5">
                          {bank.legalName} · <span className="font-mono">{bank.swiftBic}</span> · {bank.country}
                        </p>
                        <p className="text-[11px] text-[#64748B] mt-1">
                          {bankBranchCount} branch(es) · Live banking APIs:{' '}
                          <span className="font-mono font-semibold text-[#D97706]">DISABLED</span>
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-xs font-semibold ${
                            bank.status === 'Active' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                          }`}
                        >
                          {bank.status}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleToggleBankStatus(bank)}
                          disabled={busy}
                          className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] cursor-pointer"
                        >
                          {bank.status === 'Active' ? 'Suspend' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => (isEditing ? setEditingPolicyBankId(null) : openPolicyEditor(bank))}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#EFF6FF] text-[#2563EB] hover:bg-[#DBEAFE] cursor-pointer"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          {isEditing ? 'Close' : 'Edit Policy'}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-[#F1F5F9] text-xs">
                      <div>
                        <span className="text-[#64748B]">Per-Txn Cap</span>
                        <p className="font-semibold text-[#172554] tabular-nums mt-0.5">
                          {formatINR(bank.withdrawalPolicy.perTransactionLimit)}
                        </p>
                      </div>
                      <div>
                        <span className="text-[#64748B]">Daily Cap</span>
                        <p className="font-semibold text-[#172554] tabular-nums mt-0.5">
                          {formatINR(bank.withdrawalPolicy.dailyLimit)}
                        </p>
                      </div>
                      <div>
                        <span className="text-[#64748B]">Review Above</span>
                        <p className="font-semibold text-[#172554] tabular-nums mt-0.5">
                          {formatINR(bank.withdrawalPolicy.manualReviewThreshold)}
                        </p>
                      </div>
                      <div>
                        <span className="text-[#64748B]">Max Daily Count</span>
                        <p className="font-semibold text-[#172554] tabular-nums mt-0.5">
                          {bank.withdrawalPolicy.maxDailyCount} / day ·{' '}
                          {bank.withdrawalPolicy.allowCrossBranch ? 'Enabled' : 'Disabled'}
                        </p>
                      </div>
                    </div>

                    {isEditing && (
                      <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-4 space-y-3">
                        <div className="grid grid-cols-2 gap-3 text-xs">
                          <div>
                            <label className="block font-medium text-[#172554] mb-1">Per-Txn Limit (₹)</label>
                            <input
                              type="number"
                              min="1"
                              value={policyDraft.perTransactionLimit}
                              onChange={(e) =>
                                setPolicyDraft((p) => ({ ...p, perTransactionLimit: e.target.value }))
                              }
                              className="w-full min-h-[38px] px-2.5 bg-white border border-[#CBD5E1] rounded-lg tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block font-medium text-[#172554] mb-1">Daily Limit (₹)</label>
                            <input
                              type="number"
                              min="1"
                              value={policyDraft.dailyLimit}
                              onChange={(e) =>
                                setPolicyDraft((p) => ({ ...p, dailyLimit: e.target.value }))
                              }
                              className="w-full min-h-[38px] px-2.5 bg-white border border-[#CBD5E1] rounded-lg tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block font-medium text-[#172554] mb-1">Manual Review Threshold (₹)</label>
                            <input
                              type="number"
                              min="0"
                              value={policyDraft.manualReviewThreshold}
                              onChange={(e) =>
                                setPolicyDraft((p) => ({ ...p, manualReviewThreshold: e.target.value }))
                              }
                              className="w-full min-h-[38px] px-2.5 bg-white border border-[#CBD5E1] rounded-lg tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block font-medium text-[#172554] mb-1">Max Daily Txns</label>
                            <input
                              type="number"
                              min="1"
                              max="50"
                              value={policyDraft.maxDailyCount}
                              onChange={(e) =>
                                setPolicyDraft((p) => ({ ...p, maxDailyCount: e.target.value }))
                              }
                              className="w-full min-h-[38px] px-2.5 bg-white border border-[#CBD5E1] rounded-lg tabular-nums"
                            />
                          </div>
                        </div>
                        <label className="inline-flex items-center gap-2 text-xs text-[#172554]">
                          <input
                            type="checkbox"
                            checked={policyDraft.allowCrossBranch}
                            onChange={(e) =>
                              setPolicyDraft((p) => ({ ...p, allowCrossBranch: e.target.checked }))
                            }
                          />
                          Allow cross-branch cardless cash withdrawals for this bank
                        </label>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingPolicyBankId(null)}
                            className="px-3 py-1.5 text-xs rounded-lg border border-[#E2E8F0] bg-white cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleSavePolicy(bank.bankId)}
                            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] text-white cursor-pointer disabled:opacity-50"
                          >
                            Save Policy
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
          </div>
        </div>
      )}

      {tab === 'branches' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateBranch}
            className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4 h-fit"
          >
            <div className="flex items-center gap-2 text-base font-semibold text-[#172554]">
              <Plus className="w-4 h-4 text-[#2563EB]" />
              Add Branch
            </div>

            <div>
              <label className="block text-xs font-medium text-[#172554] mb-1">Participating Bank</label>
              <select
                required
                value={branchBankId}
                onChange={(e) => setBranchBankId(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg"
              >
                <option value="">Select bank...</option>
                {banks.map((b) => (
                  <option key={b.bankId} value={b.bankId}>
                    {b.tradeName} ({b.swiftBic})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#172554] mb-1">Branch Code</label>
                <input
                  type="text"
                  required
                  value={branchCode}
                  onChange={(e) => setBranchCode(e.target.value.toUpperCase())}
                  placeholder="e.g. MUM-01"
                  className="w-full min-h-[40px] px-3 py-2 text-sm font-mono uppercase border border-[#CBD5E1] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172554] mb-1">Branch Role</label>
                <select
                  value={branchType}
                  onChange={(e) => setBranchType(e.target.value as PocBranchType)}
                  className="w-full min-h-[40px] px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg"
                >
                  <option value="Both">Both (Home &amp; Visiting)</option>
                  <option value="Home">Home Branch Only</option>
                  <option value="Visiting">Visiting Branch Only</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#172554] mb-1">Branch Name</label>
              <input
                type="text"
                required
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                placeholder="e.g. Fort Main Branch"
                className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#172554] mb-1">City</label>
                <input
                  type="text"
                  required
                  value={branchCity}
                  onChange={(e) => setBranchCity(e.target.value)}
                  placeholder="e.g. Mumbai"
                  className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172554] mb-1">Routing / IFSC Code</label>
                <input
                  type="text"
                  required
                  value={routingCode}
                  onChange={(e) => setRoutingCode(e.target.value.toUpperCase())}
                  placeholder="DEMO0000101"
                  className="w-full min-h-[40px] px-3 py-2 text-sm font-mono uppercase border border-[#CBD5E1] rounded-lg"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy || banks.length === 0}
              className="w-full min-h-[42px] px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium cursor-pointer disabled:opacity-50"
            >
              Add Branch
            </button>
          </form>

          <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
            {branches.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <GitBranch className="w-8 h-8 text-[#94A3B8] mx-auto" />
                <p className="text-sm font-semibold text-[#172554]">No branches configured yet</p>
                <p className="text-xs text-[#64748B]">
                  Add at least two branches (for example, one Home branch and one Visiting branch) to test cross-branch withdrawals.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] uppercase tracking-wider text-[#64748B]">
                      <th className="py-3 px-4">Branch</th>
                      <th className="py-3 px-4">Bank</th>
                      <th className="py-3 px-4">Relationship</th>
                      <th className="py-3 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {branches.map((br) => {
                      const bank = banks.find((b) => b.bankId === br.bankId);
                      return (
                        <tr key={br.branchId} className="hover:bg-[#F8FAFC]">
                          <td className="py-3 px-4">
                            <p className="font-semibold text-[#172554]">{br.branchName}</p>
                            <p className="font-mono text-[#64748B] mt-0.5">
                              {br.branchCode} · {br.city} · {br.routingCode}
                            </p>
                          </td>
                          <td className="py-3 px-4 text-[#172554]">{bank?.tradeName || '—'}</td>
                          <td className="py-3 px-4">
                            <select
                              value={br.branchType}
                              onChange={(e) => handleChangeBranchType(br, e.target.value as PocBranchType)}
                              className="px-2 py-1 text-xs bg-white border border-[#CBD5E1] rounded"
                            >
                              <option value="Both">Both</option>
                              <option value="Home">Home</option>
                              <option value="Visiting">Visiting</option>
                            </select>
                          </td>
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              onClick={() => handleToggleBranchStatus(br)}
                              className={`font-semibold cursor-pointer ${
                                br.status === 'Active' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                              }`}
                            >
                              {br.status}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'customers' && (
        <div className="space-y-5">
          <div className="bg-[#EFF6FF] border border-[#BFDBFE] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-[#1E3A8A] space-y-1">
              <p className="font-semibold">Opt-In Synthetic Test Environment</p>
              <p>
                Customer records remain empty by default. Only load or create clearly labeled synthetic records for testing home-branch validation, limits, and frozen-account blocks.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <select
                value={fixtureBankId}
                onChange={(e) => setFixtureBankId(e.target.value)}
                className="min-h-[38px] px-2.5 text-xs bg-white border border-[#BFDBFE] rounded-lg"
              >
                <option value="">Select bank...</option>
                {banks.map((b) => (
                  <option key={b.bankId} value={b.bankId}>
                    {b.tradeName}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy || !fixtureBankId}
                onClick={handleLoadFixtures}
                className="min-h-[38px] px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                Load Synthetic Test Customers
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleCreateCustomer}
              className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-3 h-fit"
            >
              <h3 className="text-base font-semibold text-[#172554]">Add Synthetic Customer</h3>
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-[#172554] mb-1">Bank</label>
                  <select
                    required
                    value={custBankId}
                    onChange={(e) => {
                      setCustBankId(e.target.value);
                      setCustHomeBranchId('');
                    }}
                    className="w-full min-h-[38px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg"
                  >
                    <option value="">Select bank...</option>
                    {banks.map((b) => (
                      <option key={b.bankId} value={b.bankId}>
                        {b.tradeName}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-[#172554] mb-1">Assigned Home Branch</label>
                  <select
                    required
                    value={custHomeBranchId}
                    onChange={(e) => setCustHomeBranchId(e.target.value)}
                    disabled={!custBankId}
                    className="w-full min-h-[38px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg disabled:bg-[#F8FAFC]"
                  >
                    <option value="">Select home branch...</option>
                    {homeEligibleBranchesForCust.map((br) => (
                      <option key={br.branchId} value={br.branchId}>
                        {br.branchName} ({br.branchCode})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#172554] mb-1">Customer Ref ID</label>
                  <input
                    type="text"
                    required
                    value={custRef}
                    onChange={(e) => setCustRef(e.target.value.toUpperCase())}
                    placeholder="SYN-CUST-01"
                    className="w-full min-h-[38px] px-3 text-sm font-mono uppercase border border-[#CBD5E1] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#172554] mb-1">Account Last 4</label>
                  <input
                    type="text"
                    maxLength={4}
                    value={custLast4}
                    onChange={(e) => setCustLast4(e.target.value.replace(/\D/g, ''))}
                    className="w-full min-h-[38px] px-3 text-sm font-mono border border-[#CBD5E1] rounded-lg"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-[#172554] mb-1">Customer Label (Synthetic)</label>
                  <input
                    type="text"
                    required
                    value={custName}
                    onChange={(e) => setCustName(e.target.value)}
                    placeholder="e.g. Test Applicant One"
                    className="w-full min-h-[38px] px-3 text-sm border border-[#CBD5E1] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#172554] mb-1">Account Status</label>
                  <select
                    value={custStatus}
                    onChange={(e) => setCustStatus(e.target.value as 'ACTIVE' | 'FROZEN' | 'DORMANT')}
                    className="w-full min-h-[38px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg"
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="FROZEN">FROZEN</option>
                    <option value="DORMANT">DORMANT</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#172554] mb-1">Risk Flag</label>
                  <select
                    value={custRisk}
                    onChange={(e) => setCustRisk(e.target.value as 'LOW' | 'ELEVATED')}
                    className="w-full min-h-[38px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg"
                  >
                    <option value="LOW">LOW</option>
                    <option value="ELEVATED">ELEVATED</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#172554] mb-1">Available Balance (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={custBalance}
                    onChange={(e) => setCustBalance(e.target.value)}
                    className="w-full min-h-[38px] px-3 text-sm border border-[#CBD5E1] rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#172554] mb-1">Prior Daily Usage (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={custPriorUsage}
                    onChange={(e) => setCustPriorUsage(e.target.value)}
                    className="w-full min-h-[38px] px-3 text-sm border border-[#CBD5E1] rounded-lg tabular-nums"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={busy || !custHomeBranchId}
                className="w-full min-h-[40px] rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium cursor-pointer disabled:opacity-50"
              >
                Add Test Customer
              </button>
            </form>

            <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
              {testCustomers.length === 0 ? (
                <div className="p-10 text-center space-y-2">
                  <Users className="w-8 h-8 text-[#94A3B8] mx-auto" />
                  <p className="text-sm font-semibold text-[#172554]">No synthetic customers loaded</p>
                  <p className="text-xs text-[#64748B]">
                    Entering an unknown customer reference during withdrawal will properly fail Stage 3 home-branch validation.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] uppercase tracking-wider text-[#64748B]">
                        <th className="py-3 px-4">Reference</th>
                        <th className="py-3 px-4">Home Branch</th>
                        <th className="py-3 px-4">Status / Balance</th>
                        <th className="py-3 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {testCustomers.map((c) => {
                        const homeBr = branches.find((b) => b.branchId === c.homeBranchId);
                        return (
                          <tr key={c.customerId} className="hover:bg-[#F8FAFC]">
                            <td className="py-3 px-4">
                              <p className="font-mono font-semibold text-[#172554]">{c.customerRef}</p>
                              <p className="text-[#64748B]">
                                {c.fullName} · {c.maskedAccountNumber}
                              </p>
                            </td>
                            <td className="py-3 px-4 text-[#172554]">
                              {homeBr ? `${homeBr.branchName} (${homeBr.branchCode})` : '—'}
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`font-semibold ${
                                  c.accountStatus === 'ACTIVE' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                                }`}
                              >
                                {c.accountStatus}
                              </span>
                              <p className="text-[#64748B] tabular-nums">
                                Bal: {formatINR(c.availableBalance)} · Used: {formatINR(c.priorDailyUsage)}
                              </p>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => handleDeleteCustomer(c.customerId)}
                                className="p-1.5 text-[#DC2626] hover:bg-[#FEF2F2] rounded cursor-pointer"
                                aria-label={`Delete ${c.customerRef}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
