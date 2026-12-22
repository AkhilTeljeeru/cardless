import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  CheckCircle2,
  Clock,
  FileSearch,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import {
  formatINR,
  type ApplicationTimelineEvent,
  type WithdrawalApplication,
  type WithdrawalTransaction,
} from '../types/domain.ts';
import {
  decideWithdrawalApplication,
  fetchApplicationTimeline,
} from '../lib/apiRepo.ts';
import { StatusText } from './StatusText.tsx';
import { canDecideWithdrawalApplication, isSelfApprovalAttempt, type UserRole } from '../lib/rbac.ts';

interface HomeBranchDashboardViewProps {
  currentUserUid: string;
  userRole: UserRole;
  authorizedHomeBranchId: string | null;
  authorizedHomeBranchName: string | null;
  initialTab?: HomeTab;
  applications: WithdrawalApplication[];
  transactions: WithdrawalTransaction[];
  onRefresh: () => Promise<void>;
}

type HomeTab = 'pending' | 'approved' | 'rejected' | 'transactions';

export const HomeBranchDashboardView: React.FC<HomeBranchDashboardViewProps> = ({
  currentUserUid,
  userRole,
  authorizedHomeBranchId,
  authorizedHomeBranchName,
  initialTab = 'pending',
  applications,
  transactions,
  onRefresh,
}) => {
  const [activeTab, setActiveTab] = useState<HomeTab>(initialTab);
  const [searchTerm, setSearchTerm] = useState('');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest' | 'amount_desc'>('newest');

  React.useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Detail modal state
  const [selectedApp, setSelectedApp] = useState<WithdrawalApplication | null>(null);
  const [timeline, setTimeline] = useState<ApplicationTimelineEvent[]>([]);
  const [timelineLoading, setTimelineLoading] = useState(false);

  // Decision controls
  const [confirmApproveOpen, setConfirmApproveOpen] = useState(false);
  const [approveNotes, setApproveNotes] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectForm, setShowRejectForm] = useState(false);
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const pendingApps = useMemo(
    () => applications.filter((a) => a.status === 'Pending Home-Branch Approval'),
    [applications]
  );
  const approvedApps = useMemo(
    () =>
      applications.filter(
        (a) =>
          a.status === 'Home-Branch Approved' ||
          a.status === 'Final Transaction Authorization Pending' ||
          a.status === 'Withdrawal Authorized'
      ),
    [applications]
  );
  const rejectedApps = useMemo(
    () =>
      applications.filter(
        (a) =>
          a.status === 'Home-Branch Rejected' ||
          a.status === 'Home-Branch Validation Failed' ||
          a.status === 'Withdrawal Rejected' ||
          a.status === 'Cancelled' ||
          a.status === 'Expired'
      ),
    [applications]
  );

  const branchOptions = useMemo(() => {
    const names = new Set<string>();
    applications.forEach((a) => {
      names.add(a.requestingBranchName);
      names.add(a.homeBranchName);
    });
    return Array.from(names).sort();
  }, [applications]);

  const filteredApps = useMemo(() => {
    const source =
      activeTab === 'pending' ? pendingApps : activeTab === 'approved' ? approvedApps : rejectedApps;
    const q = searchTerm.trim().toLowerCase();
    const list = source.filter((a) => {
      const matchesBranch =
        branchFilter === 'ALL' ||
        a.requestingBranchName === branchFilter ||
        a.homeBranchName === branchFilter;
      const matchesQuery =
        !q ||
        a.transactionRef.toLowerCase().includes(q) ||
        a.customerName.toLowerCase().includes(q) ||
        a.requestingBranchName.toLowerCase().includes(q) ||
        a.homeBranchName.toLowerCase().includes(q);
      return matchesBranch && matchesQuery;
    });
    return list.sort((a, b) => {
      if (sortOrder === 'oldest') return a.createdAt.localeCompare(b.createdAt);
      if (sortOrder === 'amount_desc') return b.requestedAmount - a.requestedAmount;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [activeTab, pendingApps, approvedApps, rejectedApps, branchFilter, searchTerm, sortOrder]);

  const filteredTransactions = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return transactions
      .filter((tx) => {
        const matchesBranch = branchFilter === 'ALL' || tx.branchName === branchFilter;
        const matchesQuery =
          !q ||
          tx.transactionRef.toLowerCase().includes(q) ||
          tx.customerName.toLowerCase().includes(q) ||
          tx.branchName.toLowerCase().includes(q) ||
          tx.status.toLowerCase().includes(q);
        return matchesBranch && matchesQuery;
      })
      .sort((a, b) => {
        if (sortOrder === 'oldest') return a.createdAt.localeCompare(b.createdAt);
        if (sortOrder === 'amount_desc') return b.amount - a.amount;
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [transactions, branchFilter, searchTerm, sortOrder]);

  const openApplicationDetail = async (app: WithdrawalApplication) => {
    setSelectedApp(app);
    setConfirmApproveOpen(false);
    setShowRejectForm(false);
    setApproveNotes('');
    setRejectReason('');
    setFeedback(null);
    setTimelineLoading(true);
    try {
      const events = await fetchApplicationTimeline(app.applicationId);
      setTimeline(events);
    } catch {
      setTimeline([]);
    } finally {
      setTimelineLoading(false);
    }
  };

  const handleApprove = async () => {
    if (!selectedApp) return;
    setDecisionBusy(true);
    setFeedback(null);
    try {
      const updated = await decideWithdrawalApplication(
        selectedApp,
        'Home-Branch Approved',
        approveNotes,
        { uid: currentUserUid, role: userRole, homeBranchId: authorizedHomeBranchId }
      );
      setSelectedApp(updated);
      setConfirmApproveOpen(false);
      setFeedback({ type: 'success', text: `Application ${updated.transactionRef} approved.` });
      const events = await fetchApplicationTimeline(updated.applicationId);
      setTimeline(events);
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Approval failed.',
      });
    } finally {
      setDecisionBusy(false);
    }
  };

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApp) return;
    if (rejectReason.trim().length < 5) {
      setFeedback({
        type: 'error',
        text: 'Please provide a rejection reason (minimum 5 characters).',
      });
      return;
    }
    setDecisionBusy(true);
    setFeedback(null);
    try {
      const updated = await decideWithdrawalApplication(
        selectedApp,
        'Home-Branch Rejected',
        rejectReason,
        { uid: currentUserUid, role: userRole, homeBranchId: authorizedHomeBranchId }
      );
      setSelectedApp(updated);
      setShowRejectForm(false);
      setFeedback({ type: 'success', text: `Application ${updated.transactionRef} rejected.` });
      const events = await fetchApplicationTimeline(updated.applicationId);
      setTimeline(events);
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Rejection failed.',
      });
    } finally {
      setDecisionBusy(false);
    }
  };

  const canDecide = (app: WithdrawalApplication) =>
    canDecideWithdrawalApplication(
      { uid: currentUserUid, role: userRole, homeBranchId: authorizedHomeBranchId },
      app
    ).allowed;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#172554]">
          Home Branch Dashboard
        </h1>
        <p className="mt-1 text-sm text-[#64748B]">
          Review verified cross-branch withdrawal requests routed to{' '}
          <strong className="text-[#172554]">
            {userRole === 'super_admin'
              ? 'all authorized Home Branches (Super Administrator scope)'
              : authorizedHomeBranchName || authorizedHomeBranchId || 'your assigned Home Branch'}
          </strong>
          . Approval authorizes final security checks only — it does not complete cash disbursement.
        </p>
      </div>

      {/* Overview KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs">
          <div className="text-xs font-medium text-[#64748B]">Pending Review</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#D97706] tabular-nums">
            {pendingApps.length}
          </div>
          <div className="mt-1 text-xs text-[#64748B]">Awaiting Home Branch decision</div>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs">
          <div className="text-xs font-medium text-[#64748B]">Approved / Authorized</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#16A34A] tabular-nums">
            {approvedApps.length}
          </div>
          <div className="mt-1 text-xs text-[#64748B]">
            {approvedApps.filter((a) => a.status === 'Withdrawal Authorized').length} completed
          </div>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs">
          <div className="text-xs font-medium text-[#64748B]">Rejected Applications</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#DC2626] tabular-nums">
            {rejectedApps.length}
          </div>
          <div className="mt-1 text-xs text-[#64748B]">Includes validation denials</div>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs">
          <div className="text-xs font-medium text-[#64748B]">Recorded Transactions</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#172554] tabular-nums">
            {transactions.length}
          </div>
          <div className="mt-1 text-xs text-[#64748B]">Simulated ledger entries</div>
        </div>
      </div>

      {/* Tabs + Filters */}
      <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-xs">
        <div className="border-b border-[#E2E8F0] px-4 sm:px-5 pt-3 flex flex-wrap gap-2">
          {(
            [
              { id: 'pending', label: `Pending (${pendingApps.length})` },
              { id: 'approved', label: `Approved History (${approvedApps.length})` },
              { id: 'rejected', label: `Rejected History (${rejectedApps.length})` },
              { id: 'transactions', label: `Transaction History (${transactions.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[42px] px-3.5 pb-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === tab.id
                  ? 'border-[#2563EB] text-[#2563EB]'
                  : 'border-transparent text-[#64748B] hover:text-[#172554]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Search / Branch Filter / Sort Bar */}
        <div className="p-4 border-b border-[#E2E8F0] flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search reference, customer, or branch..."
              className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm border border-[#E2E8F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
            />
          </div>
          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="min-h-[40px] px-3 py-2 text-sm border border-[#E2E8F0] rounded-lg bg-white text-[#172554]"
          >
            <option value="ALL">All Branches</option>
            {branchOptions.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <div className="inline-flex items-center gap-1.5 border border-[#E2E8F0] rounded-lg px-2.5 bg-white">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#64748B]" />
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as 'newest' | 'oldest' | 'amount_desc')}
              className="min-h-[38px] py-1.5 text-sm bg-transparent focus:outline-none text-[#172554]"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
              <option value="amount_desc">Highest Amount</option>
            </select>
          </div>
        </div>

        {/* List Content */}
        {activeTab !== 'transactions' ? (
          filteredApps.length === 0 ? (
            <div className="p-10 text-center">
              <FileSearch className="w-8 h-8 text-[#94A3B8] mx-auto mb-2" />
              <div className="text-sm font-medium text-[#172554]">No applications in this queue</div>
              <p className="mt-1 text-xs text-[#64748B]">
                Submitted cross-branch withdrawal requests will appear here in real time.
              </p>
            </div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
                      <th className="py-3 px-5">Ref</th>
                      <th className="py-3 px-4">Customer</th>
                      <th className="py-3 px-4">Requesting → Home</th>
                      <th className="py-3 px-4">Date &amp; Time</th>
                      <th className="py-3 px-4 text-right">Amount</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] text-sm">
                    {filteredApps.map((app) => (
                      <tr key={app.applicationId} className="hover:bg-[#F8FAFC]">
                        <td className="py-3.5 px-5 font-mono text-xs text-[#172554]">{app.transactionRef}</td>
                        <td className="py-3.5 px-4">
                          <div className="font-medium text-[#172554]">{app.customerName}</div>
                          <div className="font-mono text-[11px] text-[#64748B]">{app.maskedAccountNumber}</div>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#64748B]">
                          <div>{app.requestingBranchName}</div>
                          <div className="text-[#172554]">→ {app.homeBranchName}</div>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs text-[#64748B] whitespace-nowrap">
                          {new Date(app.createdAt).toLocaleString()}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#172554]">
                          {formatINR(app.requestedAmount)}
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusText status={app.status} />
                          {app.decisionReason && app.status === 'Home-Branch Rejected' && (
                            <div className="text-[11px] text-[#DC2626] mt-0.5 max-w-[200px] truncate" title={app.decisionReason}>
                              {app.decisionReason}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => openApplicationDetail(app)}
                            className="inline-flex items-center min-h-[34px] px-3 py-1 rounded-lg bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#2563EB] text-xs font-medium cursor-pointer"
                          >
                            Inspect
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="md:hidden divide-y divide-[#E2E8F0]">
                {filteredApps.map((app) => (
                  <div key={app.applicationId} className="p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium text-[#172554]">{app.transactionRef}</span>
                      <StatusText status={app.status} />
                    </div>
                    <div className="text-sm font-medium text-[#172554]">{app.customerName}</div>
                    <div className="text-xs text-[#64748B]">
                      {app.requestingBranchName} → {app.homeBranchName}
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="font-mono text-sm font-semibold text-[#172554] tabular-nums">
                        {formatINR(app.requestedAmount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => openApplicationDetail(app)}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#EFF6FF] text-[#2563EB] text-xs font-medium cursor-pointer"
                      >
                        Inspect
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )
        ) : filteredTransactions.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#64748B]">
            No transactions recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
                  <th className="py-3 px-5">Ref</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Branch</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-5">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] text-sm">
                {filteredTransactions.map((tx) => (
                  <tr key={tx.transactionId} className="hover:bg-[#F8FAFC]">
                    <td className="py-3.5 px-5 font-mono text-xs text-[#172554]">{tx.transactionRef}</td>
                    <td className="py-3.5 px-4 text-[#172554]">{tx.customerName}</td>
                    <td className="py-3.5 px-4 text-xs text-[#64748B]">{tx.branchName}</td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#172554]">
                      {formatINR(tx.amount)}
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusText status={tx.status} />
                    </td>
                    <td className="py-3.5 px-5 font-mono text-xs text-[#64748B] whitespace-nowrap">
                      {new Date(tx.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Detail Review Modal */}
      {selectedApp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white rounded-2xl border border-[#E2E8F0] shadow-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-[#E2E8F0]">
              <div>
                <h2 className="text-lg font-semibold text-[#172554]">
                  Application Review — <span className="font-mono">{selectedApp.transactionRef}</span>
                </h2>
                <div className="mt-1">
                  <StatusText status={selectedApp.status} />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedApp(null)}
                className="p-2 rounded-lg text-[#64748B] hover:bg-[#F1F5F9] cursor-pointer"
                aria-label="Close detail dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6">
              {feedback && (
                <div
                  className={`text-xs rounded-lg px-4 py-3 border ${
                    feedback.type === 'success'
                      ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                      : 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 space-y-1.5">
                  <div className="font-semibold text-[#172554]">Customer &amp; Account</div>
                  <div>Name: <strong>{selectedApp.customerName}</strong></div>
                  <div>Masked Account: <span className="font-mono">{selectedApp.maskedAccountNumber}</span></div>
                  <div>Account Type: {selectedApp.accountType}</div>
                  <div>Status: <StatusText status={selectedApp.accountStatus} /></div>
                  <div>Requested Amount: <strong className="font-mono text-sm">{formatINR(selectedApp.requestedAmount)}</strong></div>
                </div>
                <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 space-y-1.5">
                  <div className="font-semibold text-[#172554]">Routing &amp; Verification</div>
                  <div>From: {selectedApp.requestingBranchName} ({selectedApp.requestingBranchCode})</div>
                  <div>Home Branch: {selectedApp.homeBranchName} ({selectedApp.homeBranchCode})</div>
                  <div>Face / Liveness / Bio: {selectedApp.faceResult} / {selectedApp.livenessResult} / {selectedApp.biometricResult}</div>
                  <div>Mode: <span className="font-mono">{selectedApp.verificationMode}</span></div>
                  <div>Risk Status: <StatusText status={selectedApp.riskStatus} /></div>
                </div>
              </div>

              {/* Immutable Timeline */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-[#172554]">Immutable Status Timeline</h3>
                {timelineLoading ? (
                  <div className="text-xs text-[#64748B]">Loading timeline...</div>
                ) : timeline.length === 0 ? (
                  <div className="text-xs text-[#64748B]">No timeline events found.</div>
                ) : (
                  <ol className="space-y-3 border-l-2 border-[#E2E8F0] pl-4">
                    {timeline.map((ev) => (
                      <li key={ev.eventId} className="text-xs space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Clock className="w-3.5 h-3.5 text-[#2563EB]" />
                          <span className="font-semibold text-[#172554]">{ev.status}</span>
                          <span className="font-mono text-[#64748B]">
                            {new Date(ev.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-[#64748B]">{ev.description}</p>
                        <div className="text-[11px] text-[#94A3B8]">Actor: {ev.actorEmail}</div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              {/* Decision Controls */}
              {canDecide(selectedApp) && !confirmApproveOpen && !showRejectForm && (
                <div className="flex flex-col sm:flex-row gap-3 pt-2 border-t border-[#E2E8F0]">
                  <button
                    type="button"
                    onClick={() => setConfirmApproveOpen(true)}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-medium cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Approve Application
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRejectForm(true)}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-medium cursor-pointer"
                  >
                    <XCircle className="w-4 h-4" />
                    Reject Application
                  </button>
                </div>
              )}

              {selectedApp.status === 'Pending Home-Branch Approval' &&
                !canDecide(selectedApp) && (
                  <div className="text-xs text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-4 py-3">
                    {isSelfApprovalAttempt({ uid: currentUserUid }, selectedApp)
                      ? 'Self-approval blocked: the submitting officer cannot approve or reject their own withdrawal request as the Home Branch.'
                      : 'You are not authorized to decide requests routed to this Home Branch.'}
                  </div>
                )}

              {/* Approve Confirmation Dialog */}
              {confirmApproveOpen && (
                <div className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-xl p-4 space-y-3">
                  <div className="text-sm font-semibold text-[#166534]">
                    Confirm Home-Branch Approval
                  </div>
                  <p className="text-xs text-[#166534]">
                    This records your administrator decision and allows the requesting branch to proceed to final transaction-security authorization checks.
                  </p>
                  <textarea
                    value={approveNotes}
                    onChange={(e) => setApproveNotes(e.target.value)}
                    placeholder="Optional approval note..."
                    rows={2}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#86EFAC] rounded-lg"
                  />
                  <div className="flex gap-2 justify-end">
                    <button
                      type="button"
                      onClick={() => setConfirmApproveOpen(false)}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-xs font-medium text-[#172554] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleApprove}
                      disabled={decisionBusy}
                      className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-medium cursor-pointer"
                    >
                      {decisionBusy ? 'Saving...' : 'Confirm Approval'}
                    </button>
                  </div>
                </div>
              )}

              {/* Reject Mandatory Reason Form */}
              {showRejectForm && (
                <form
                  onSubmit={handleReject}
                  className="bg-[#FEF2F2] border border-[#FECACA] rounded-xl p-4 space-y-3"
                >
                  <div className="text-sm font-semibold text-[#DC2626]">
                    Reject Application (Reason Required)
                  </div>
                  <textarea
                    required
                    minLength={5}
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="Enter reason for rejection (minimum 5 characters)..."
                    rows={3}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#FCA5A5] rounded-lg"
                  />
                  <div className="flex gap-2 justify-end">
                    <button
                      type="button"
                      onClick={() => setShowRejectForm(false)}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-xs font-medium text-[#172554] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={decisionBusy}
                      className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-medium cursor-pointer"
                    >
                      {decisionBusy ? 'Rejecting...' : 'Confirm Rejection'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
