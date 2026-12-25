import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Landmark,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { pocClient, type PocWithdrawalRequest } from '../lib/pocClient.ts';
import { formatINR } from '../types/domain.ts';

interface PocHomeBranchReviewViewProps {
  requests: PocWithdrawalRequest[];
  onRefresh: () => Promise<void>;
}

type RoleMode = 'OPERATOR' | 'MANAGER';
type QueueFilter = 'ALL' | 'PENDING' | 'APPROVED' | 'DISPENSED' | 'REJECTED';

export const PocHomeBranchReviewView: React.FC<PocHomeBranchReviewViewProps> = ({
  requests,
  onRefresh,
}) => {
  const [roleMode, setRoleMode] = useState<RoleMode>('OPERATOR');
  const [filter, setFilter] = useState<QueueFilter>('ALL');
  const [search, setSearch] = useState('');
  const [reasonDrafts, setReasonDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const counts = useMemo(() => {
    const pending = requests.filter((r) => r.status === 'Awaiting approval').length;
    const approved = requests.filter((r) => r.status === 'Approved').length;
    const dispensed = requests.filter((r) => r.status === 'Completed').length;
    const rejected = requests.filter(
      (r) => r.status === 'Rejected' || r.status === 'Identity verification failed'
    ).length;
    return { all: requests.length, pending, approved, dispensed, rejected };
  }, [requests]);

  const visibleList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      if (filter === 'PENDING' && r.status !== 'Awaiting approval') return false;
      if (filter === 'APPROVED' && r.status !== 'Approved') return false;
      if (filter === 'DISPENSED' && r.status !== 'Completed') return false;
      if (
        filter === 'REJECTED' &&
        r.status !== 'Rejected' &&
        r.status !== 'Identity verification failed'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        r.transactionRef.toLowerCase().includes(q) ||
        (r.customerNameMasked || '').toLowerCase().includes(q) ||
        (r.homeBranchName || '').toLowerCase().includes(q) ||
        (r.visitingBranchName || '').toLowerCase().includes(q) ||
        r.bankName.toLowerCase().includes(q)
      );
    });
  }, [requests, filter, search]);

  const handleRefreshClick = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleDecision = async (req: PocWithdrawalRequest, decision: 'APPROVE' | 'REJECT') => {
    if (roleMode !== 'MANAGER') {
      setFeedback({
        type: 'err',
        text: 'Switch to Home Branch Manager view before recording an approval or rejection.',
      });
      return;
    }
    const reason = (reasonDrafts[req.requestId] || '').trim();
    if (decision === 'REJECT' && reason.length < 5) {
      setFeedback({
        type: 'err',
        text: 'Enter a mandatory rejection reason (at least 5 characters) before rejecting.',
      });
      return;
    }
    setBusyId(req.requestId);
    setFeedback(null);
    try {
      await pocClient.decideRequest(req.requestId, {
        decision,
        reviewerRef: 'Home Branch Manager (POC)',
        reason,
      });
      setReasonDrafts((prev) => ({ ...prev, [req.requestId]: '' }));
      await onRefresh();
      setFeedback({
        type: 'ok',
        text:
          decision === 'APPROVE'
            ? `Approved ${req.transactionRef}. Cleared for visiting-branch payout.`
            : `Declined ${req.transactionRef}. Decision logged to Security Audit.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to record decision.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const filterTabs: Array<{ key: QueueFilter; label: string; count: number }> = [
    { key: 'ALL', label: 'All', count: counts.all },
    { key: 'PENDING', label: 'Pending', count: counts.pending },
    { key: 'APPROVED', label: 'Approved', count: counts.approved },
    { key: 'DISPENSED', label: 'Dispensed', count: counts.dispensed },
    { key: 'REJECTED', label: 'Rejected', count: counts.rejected },
  ];

  return (
    <div className="space-y-5">
      {/* Hero Banner Card matching Screenshot 3 */}
      <section className="bg-white border border-[#E2E8F0] rounded-2xl p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="space-y-2 max-w-2xl">
          <p className="text-[11px] font-semibold tracking-[0.06em] uppercase text-[#2563EB] flex items-center gap-2 flex-wrap">
            <Landmark className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Registered Home Branch Authorization Desk</span>
            <span className="text-[#93C5FD]" aria-hidden="true">·</span>
            <span>RBAC &amp; Segregation of Duties Enforced</span>
          </p>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#172554]">
            Home Branch Withdrawal Applications
          </h1>
          <p className="text-sm text-[#64748B] leading-relaxed">
            Review cross-branch withdrawal requests sent by visiting branches, inspect verified
            biometric status and account eligibility, and authorize or decline disbursements.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setRoleMode((m) => (m === 'OPERATOR' ? 'MANAGER' : 'OPERATOR'))}
          className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <UserCheck className="w-4 h-4" aria-hidden="true" />
          {roleMode === 'OPERATOR' ? 'Switch to Home Manager' : 'Return to Operator View'}
        </button>
      </section>

      {/* Read-Only Preview Banner (Operator Mode) */}
      {roleMode === 'OPERATOR' && (
        <section className="bg-[#FFFBEB] border border-[#FDE68A] rounded-2xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs">
              <p className="font-bold text-[#92400E]">Read-Only Preview (OPERATOR Role)</p>
              <p className="text-[#92400E]/90 mt-0.5">
                Only a registered Home Branch Manager (<span className="font-mono font-semibold">MANAGER</span>)
                can approve or reject incoming withdrawal applications.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRoleMode('MANAGER')}
            className="min-h-[36px] px-4 rounded-xl border border-[#F59E0B] bg-white hover:bg-[#FEF3C7] text-[#B45309] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            Assume Home Branch Manager
          </button>
        </section>
      )}

      {/* 4 KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs font-medium text-[#64748B]">Pending Home Approval</p>
            <span className="w-8 h-8 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4 text-[#D97706]" aria-hidden="true" />
            </span>
          </div>
          <div>
            <p className="text-[28px] leading-none font-bold font-mono tabular-nums text-[#D97706]">
              {counts.pending}
            </p>
            <p className="text-xs text-[#64748B] mt-2">Awaiting manager decision</p>
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs font-medium text-[#64748B]">Approved · Ready to Dispense</p>
            <span className="w-8 h-8 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4 h-4 text-[#16A34A]" aria-hidden="true" />
            </span>
          </div>
          <div>
            <p className="text-[28px] leading-none font-bold font-mono tabular-nums text-[#16A34A]">
              {counts.approved}
            </p>
            <p className="text-xs text-[#64748B] mt-2">Cleared for visiting branch gate</p>
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs font-medium text-[#64748B]">Dispensed / Completed</p>
            <span className="w-8 h-8 rounded-lg bg-[#EFF6FF] border border-[#DBEAFE] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
            </span>
          </div>
          <div>
            <p className="text-[28px] leading-none font-bold font-mono tabular-nums text-[#2563EB]">
              {counts.dispensed}
            </p>
            <p className="text-xs text-[#64748B] mt-2">Single-use token redeemed</p>
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs font-medium text-[#64748B]">Declined / Blocked</p>
            <span className="w-8 h-8 rounded-lg bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-center shrink-0">
              <XCircle className="w-4 h-4 text-[#DC2626]" aria-hidden="true" />
            </span>
          </div>
          <div>
            <p className="text-[28px] leading-none font-bold font-mono tabular-nums text-[#DC2626]">
              {counts.rejected}
            </p>
            <p className="text-xs text-[#64748B] mt-2">Denied by Home Branch</p>
          </div>
        </div>
      </section>

      {/* Filter & Search Bar Card */}
      <section className="bg-white border border-[#E2E8F0] rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {filterTabs.map((t) => {
            const active = filter === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setFilter(t.key)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-[#F8FAFC] border border-[#E2E8F0] text-[#475569] hover:text-[#172554]'
                }`}
              >
                {t.label} ({t.count})
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search
              className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ref, customer, branch..."
              className="w-full min-h-[38px] pl-9 pr-3 text-xs bg-white border border-[#E2E8F0] rounded-xl focus:outline-none focus:border-[#2563EB]"
            />
          </div>
          <button
            type="button"
            onClick={() => void handleRefreshClick()}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs font-medium text-[#172554] cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
        </div>
      </section>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`rounded-xl px-4 py-3 text-xs border flex items-start gap-2.5 ${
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

      {/* Applications List */}
      {visibleList.length === 0 ? (
        <section className="bg-white border border-[#E2E8F0] rounded-2xl p-12 text-center space-y-2">
          <Landmark className="w-8 h-8 text-[#94A3B8] mx-auto" aria-hidden="true" />
          <p className="text-sm font-semibold text-[#172554]">
            No withdrawal applications in this view
          </p>
          <p className="text-xs text-[#64748B] max-w-md mx-auto">
            Cross-branch cash withdrawal requests initiated from New Withdrawal appear here with
            masked customer identity, verification status, and audit trail.
          </p>
        </section>
      ) : (
        <div className="space-y-4">
          {visibleList.map((req) => (
            <article
              key={req.requestId}
              className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-sm font-bold text-[#172554]">
                      {req.transactionRef}
                    </span>
                    <span className="text-xs text-[#64748B]">· {req.bankName}</span>
                  </div>
                  <p className="text-xs text-[#64748B] mt-1">
                    Visiting{' '}
                    <span className="font-medium text-[#172554]">
                      {req.visitingBranchName} ({req.visitingBranchCode})
                    </span>{' '}
                    → Home Branch{' '}
                    <span className="font-medium text-[#172554]">
                      {req.homeBranchName || 'Pending'} ({req.homeBranchCode || '—'})
                    </span>
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-lg font-bold font-mono tabular-nums text-[#172554]">
                    {formatINR(req.amount)}
                  </p>
                  <p
                    className={`text-xs font-semibold ${
                      req.status === 'Completed' || req.status === 'Approved'
                        ? 'text-[#16A34A]'
                        : req.status === 'Rejected' ||
                          req.status === 'Identity verification failed'
                        ? 'text-[#DC2626]'
                        : 'text-[#D97706]'
                    }`}
                  >
                    {req.status}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-[#F1F5F9] text-xs">
                <div>
                  <span className="text-[#64748B]">Customer (Masked)</span>
                  <p className="font-medium text-[#172554] mt-0.5">
                    {req.customerNameMasked || 'Hidden'}
                  </p>
                </div>
                <div>
                  <span className="text-[#64748B]">Account</span>
                  <p className="font-mono text-[#172554] mt-0.5">
                    {req.maskedAccountNumber || '—'}
                  </p>
                </div>
                <div>
                  <span className="text-[#64748B]">Identity Check</span>
                  <p className="font-semibold text-[#172554] mt-0.5">
                    {req.identityStatus} (SIMULATED_MOCK)
                  </p>
                </div>
                <div>
                  <span className="text-[#64748B]">Risk Summary</span>
                  <p className="font-semibold text-[#172554] mt-0.5">{req.riskOverall}</p>
                </div>
              </div>

              {req.status === 'Awaiting approval' && roleMode === 'MANAGER' && (
                <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 space-y-3">
                  <input
                    type="text"
                    value={reasonDrafts[req.requestId] || ''}
                    onChange={(e) =>
                      setReasonDrafts((p) => ({ ...p, [req.requestId]: e.target.value }))
                    }
                    placeholder="Decision note (required for rejection, min 5 characters)..."
                    className="w-full min-h-[38px] px-3 text-xs bg-white border border-[#CBD5E1] rounded-lg"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyId === req.requestId}
                      onClick={() => handleDecision(req, 'APPROVE')}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      Approve Withdrawal
                    </button>
                    <button
                      type="button"
                      disabled={busyId === req.requestId}
                      onClick={() => handleDecision(req, 'REJECT')}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      Decline Request
                    </button>
                  </div>
                </div>
              )}

              {(req.decisionReason || req.failureReason) && (
                <p className="text-xs text-[#64748B] bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-4 py-2.5">
                  <span className="font-semibold text-[#172554]">Note:</span>{' '}
                  {req.decisionReason || req.failureReason}
                </p>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
