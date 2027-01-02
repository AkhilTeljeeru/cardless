import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ReceiptText,
  RotateCcw,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import {
  cardlessClient,
  type CardlessAuditEvent,
  type CardlessOverview,
  type CardlessWithdrawalView,
  type WithdrawalLifecycleStatus,
} from '../lib/cardlessClient.ts';
import { formatINR } from '../types/domain.ts';
import { ReceiptCard } from './ReceiptCard.tsx';

const ALL_STATUSES: WithdrawalLifecycleStatus[] = [
  'Created',
  'Awaiting branch verification',
  'Verified',
  'Authorized',
  'Completed',
  'Rejected',
  'Expired',
  'Cancelled',
  'Failed',
  'Exception - Reconciliation Required',
];

function statusTone(status: WithdrawalLifecycleStatus): string {
  switch (status) {
    case 'Completed':
      return 'text-[#16A34A]';
    case 'Authorized':
    case 'Verified':
    case 'Awaiting branch verification':
      return 'text-[#2563EB]';
    case 'Exception - Reconciliation Required':
      return 'text-[#D97706]';
    case 'Rejected':
    case 'Expired':
    case 'Cancelled':
    case 'Failed':
      return 'text-[#DC2626]';
    default:
      return 'text-[#475569]';
  }
}

function outcomeTone(outcome: CardlessAuditEvent['outcome']): string {
  switch (outcome) {
    case 'SUCCESS':
      return 'text-[#16A34A]';
    case 'REJECTED':
    case 'BLOCKED':
      return 'text-[#DC2626]';
    case 'EXCEPTION':
      return 'text-[#D97706]';
    default:
      return 'text-[#2563EB]';
  }
}

interface CardlessTransactionsViewProps {
  overview: CardlessOverview | null;
  withdrawals: CardlessWithdrawalView[];
  loading: boolean;
  onStartNew: () => void;
  onRefresh: () => Promise<void>;
}

export const CardlessTransactionsView: React.FC<CardlessTransactionsViewProps> = ({
  overview,
  withdrawals,
  loading,
  onStartNew,
  onRefresh,
}) => {
  const [statusFilter, setStatusFilter] = useState<'ALL' | WithdrawalLifecycleStatus>('ALL');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [receiptTarget, setReceiptTarget] = useState<CardlessWithdrawalView | null>(null);

  // Reconciliation inline form state
  const [reconcileNotes, setReconcileNotes] = useState<Record<string, string>>({});
  const [reconcileActor, setReconcileActor] = useState('Operations Supervisor (Demo)');
  const [reconcileBusyId, setReconcileBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return withdrawals.filter((w) => {
      if (statusFilter !== 'ALL' && w.status !== statusFilter) return false;
      if (!q) return true;
      return (
        w.transactionRef.toLowerCase().includes(q) ||
        w.customerDisplayName.toLowerCase().includes(q) ||
        w.maskedAccountNumber.toLowerCase().includes(q) ||
        w.visitingBranchCode.toLowerCase().includes(q) ||
        w.visitingBranchName.toLowerCase().includes(q) ||
        w.bankName.toLowerCase().includes(q) ||
        w.status.toLowerCase().includes(q)
      );
    });
  }, [withdrawals, statusFilter, search]);

  const counts = overview?.counts || {
    total: withdrawals.length,
    activeTokens: 0,
    authorized: 0,
    completed: 0,
    rejected: 0,
    expired: 0,
    cancelled: 0,
    exceptions: 0,
    failed: 0,
    totalDispensedAmount: 0,
  };

  const handleReconcile = async (
    w: CardlessWithdrawalView,
    action: 'REVERSE_DEBIT' | 'CONFIRM_LATE_PAYOUT'
  ) => {
    const note = (reconcileNotes[w.requestId] || '').trim();
    if (note.length < 5) {
      setFeedback({
        type: 'err',
        text: 'Please enter a reconciliation note (at least 5 characters) before resolving.',
      });
      return;
    }
    setReconcileBusyId(w.requestId);
    setFeedback(null);
    try {
      const res = await cardlessClient.reconcileException(w.requestId, {
        action,
        note,
        actorRef: reconcileActor.trim() || 'Operations Supervisor (Demo)',
      });
      await onRefresh();
      setFeedback({
        type: 'ok',
        text:
          action === 'REVERSE_DEBIT'
            ? `Debit reversed for ${w.transactionRef}. Simulated balance restored.`
            : `Late cash payout confirmed for ${w.transactionRef}. Digital receipt issued without a second debit.`,
      });
      if (res.withdrawal.receipt) {
        setReceiptTarget(res.withdrawal);
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to reconcile transaction.',
      });
    } finally {
      setReconcileBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#2563EB]">
            Lifecycle Tracking &amp; Reconciliation
          </p>
          <h1 className="text-2xl font-bold text-[#172554] tracking-tight">
            Cardless Withdrawal Transactions
          </h1>
          <p className="text-sm text-[#64748B]">
            Monitor every request from token generation through teller verification, authorization, payout, exceptions, and digital receipts.
          </p>
        </div>
        <button
          type="button"
          onClick={onStartNew}
          className="min-h-[40px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
        >
          New Withdrawal
        </button>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
          <p className="text-xs text-[#64748B]">Total Requests</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#172554] mt-1">
            {counts.total}
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
          <p className="text-xs text-[#64748B]">Active Tokens</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#2563EB] mt-1">
            {counts.activeTokens}
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
          <p className="text-xs text-[#64748B]">Authorized</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#2563EB] mt-1">
            {counts.authorized}
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
          <p className="text-xs text-[#64748B]">Completed</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#16A34A] mt-1">
            {counts.completed}
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
          <p className="text-xs text-[#64748B]">Exceptions</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#D97706] mt-1">
            {counts.exceptions}
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
          <p className="text-xs text-[#64748B]">Declined / Closed</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#DC2626] mt-1">
            {counts.rejected + counts.expired + counts.cancelled + counts.failed}
          </p>
        </div>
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

      {/* Filter Toolbar */}
      <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ref, customer, masked account, branch..."
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#E2E8F0] text-sm text-[#172554] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </div>

          <div className="flex items-center gap-2 text-xs text-[#64748B]">
            <label htmlFor="tx-status-select" className="font-medium whitespace-nowrap">
              Status
            </label>
            <select
              id="tx-status-select"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'ALL' | WithdrawalLifecycleStatus)
              }
              className="h-10 px-3 rounded-xl border border-[#E2E8F0] bg-white text-sm text-[#172554] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            >
              <option value="ALL">All Statuses ({withdrawals.length})</option>
              {ALL_STATUSES.map((st) => {
                const n = withdrawals.filter((w) => w.status === st).length;
                return (
                  <option key={st} value={st}>
                    {st} ({n})
                  </option>
                );
              })}
            </select>
          </div>
        </div>
      </div>

      {/* Table / Empty State */}
      <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-[#64748B]">
            Loading withdrawal transactions...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Clock className="w-8 h-8 text-[#94A3B8] mx-auto" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#172554]">No transactions found</p>
            <p className="text-xs text-[#64748B]">
              {withdrawals.length === 0
                ? 'Initiate a customer withdrawal request to track its full lifecycle here.'
                : 'Try adjusting your status filter or search query.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                  <th className="px-4 py-3">Transaction Ref</th>
                  <th className="px-4 py-3">Customer / Account</th>
                  <th className="px-4 py-3">Collecting Branch</th>
                  <th className="px-4 py-3 text-right">Amount / Debit</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Updated</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9] text-sm">
                {filtered.map((w) => {
                  const isOpen = expandedId === w.requestId;
                  const isException = w.status === 'Exception - Reconciliation Required';
                  return (
                    <React.Fragment key={w.requestId}>
                      <tr className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3.5 font-mono text-xs font-semibold text-[#172554] whitespace-nowrap">
                          {w.transactionRef}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-medium text-[#172554]">{w.customerDisplayName}</div>
                          <div className="text-xs font-mono text-[#64748B]">
                            {w.maskedAccountNumber} · {w.accountType}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="text-xs font-medium text-[#172554]">
                            {w.visitingBranchName}
                          </div>
                          <div className="text-xs font-mono text-[#64748B]">
                            {w.visitingBranchCode} · Home: {w.homeBranchCode}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-right whitespace-nowrap">
                          <div className="font-mono font-semibold tabular-nums text-[#172554]">
                            {formatINR(w.requestedAmount)}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-[#64748B]">
                            Debit {formatINR(w.charges.totalDebit)}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <span className={`text-xs font-semibold ${statusTone(w.status)}`}>
                            {w.status}
                          </span>
                          {w.ledgerDebit && (
                            <div className="text-[11px] font-mono text-[#64748B]">
                              Ledger: {w.ledgerDebit.status}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-xs font-mono text-[#64748B] whitespace-nowrap">
                          {new Date(w.updatedAt).toLocaleString()}
                        </td>
                        <td className="px-4 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {w.receipt && (
                              <button
                                type="button"
                                onClick={() => setReceiptTarget(w)}
                                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#2563EB] text-xs font-semibold cursor-pointer"
                              >
                                <ReceiptText className="w-3.5 h-3.5" aria-hidden="true" />
                                Receipt
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setExpandedId(isOpen ? null : w.requestId)}
                              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#475569] text-xs font-medium cursor-pointer"
                            >
                              {isException ? 'Reconcile' : 'Details'}
                              {isOpen ? (
                                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isOpen && (
                        <tr className="bg-[#F8FAFC]">
                          <td colSpan={7} className="px-4 py-5 space-y-4">
                            {/* Reconciliation panel for post-debit exceptions */}
                            {isException && (
                              <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-4 space-y-3">
                                <div className="flex items-start gap-2.5">
                                  <AlertTriangle
                                    className="w-4 h-4 text-[#D97706] mt-0.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <div className="space-y-1">
                                    <h4 className="text-sm font-bold text-[#92400E]">
                                      Exception Reconciliation Required
                                    </h4>
                                    <p className="text-xs text-[#92400E]/90">
                                      Simulated ledger debit{' '}
                                      <span className="font-mono font-semibold">
                                        {w.ledgerDebit?.ledgerDebitId}
                                      </span>{' '}
                                      ({formatINR(w.charges.totalDebit)}) is posted, but cash
                                      handover did not complete. Reason:{' '}
                                      {w.exceptionReason || 'Cash handover interrupted.'}
                                    </p>
                                  </div>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                  <input
                                    type="text"
                                    value={reconcileActor}
                                    onChange={(e) => setReconcileActor(e.target.value)}
                                    placeholder="Supervisor / Operator ref"
                                    className="h-9 px-3 rounded-lg border border-[#FCD34D] bg-white text-xs text-[#172554]"
                                  />
                                  <input
                                    type="text"
                                    value={reconcileNotes[w.requestId] || ''}
                                    onChange={(e) =>
                                      setReconcileNotes((prev) => ({
                                        ...prev,
                                        [w.requestId]: e.target.value,
                                      }))
                                    }
                                    placeholder="Mandatory reconciliation note (min 5 chars)..."
                                    className="md:col-span-2 h-9 px-3 rounded-lg border border-[#FCD34D] bg-white text-xs text-[#172554]"
                                  />
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={reconcileBusyId === w.requestId}
                                    onClick={() => void handleReconcile(w, 'REVERSE_DEBIT')}
                                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                    Reverse Debit &amp; Restore Balance
                                  </button>
                                  <button
                                    type="button"
                                    disabled={reconcileBusyId === w.requestId}
                                    onClick={() => void handleReconcile(w, 'CONFIRM_LATE_PAYOUT')}
                                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                    Confirm Late Payout &amp; Issue Receipt
                                  </button>
                                </div>
                              </div>
                            )}

                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                              {/* Verification Summary */}
                              <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 space-y-2 text-xs">
                                <h4 className="font-bold text-[#172554]">Verification &amp; Ledger</h4>
                                <div className="grid grid-cols-2 gap-y-2 gap-x-4">
                                  <div>
                                    <span className="text-[#64748B]">Token Validation</span>
                                    <div className="font-medium text-[#172554]">
                                      {w.tokenCheck.tokenValidated
                                        ? `Validated (${w.tokenCheck.validationMethod})`
                                        : w.tokenInvalidated
                                          ? `Invalidated (${w.tokenInvalidatedReason || 'closed'})`
                                          : 'Pending'}
                                    </div>
                                  </div>
                                  <div>
                                    <span className="text-[#64748B]">Photo ID &amp; Holder Check</span>
                                    <div className="font-medium text-[#172554]">
                                      {w.identityCheck.photoIdOutcome}
                                    </div>
                                  </div>
                                  <div>
                                    <span className="text-[#64748B]">Mock OTP Verification</span>
                                    <div className="font-medium text-[#172554]">
                                      {w.identityCheck.otpOutcome} ({w.identityCheck.otpAttemptsUsed}/
                                      {w.identityCheck.otpMaxAttempts} attempts)
                                    </div>
                                  </div>
                                  <div>
                                    <span className="text-[#64748B]">Simulated Cash Check</span>
                                    <div className="font-medium text-[#172554]">
                                      {w.cashCheck.checked
                                        ? w.cashCheck.sufficient
                                          ? 'Sufficient'
                                          : 'Insufficient'
                                        : 'Pending'}
                                    </div>
                                  </div>
                                </div>
                                {w.failureReason && (
                                  <div className="pt-2 border-t border-[#F1F5F9] text-[#DC2626] flex items-start gap-1.5">
                                    <XCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                                    <span>{w.failureReason}</span>
                                  </div>
                                )}
                                {w.reconciledAt && (
                                  <div className="pt-2 border-t border-[#F1F5F9] text-[#475569]">
                                    Reconciled via{' '}
                                    <span className="font-semibold">{w.reconciliationAction}</span>{' '}
                                    by {w.reconciledBy}: {w.reconciliationNote}
                                  </div>
                                )}
                              </div>

                              {/* Timeline */}
                              <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 space-y-2 text-xs">
                                <h4 className="font-bold text-[#172554]">
                                  Lifecycle Timeline ({w.timeline.length})
                                </h4>
                                <ol className="space-y-2 max-h-52 overflow-y-auto pr-1">
                                  {w.timeline.map((item) => (
                                    <li
                                      key={item.eventId}
                                      className="border-l-2 border-[#BFDBFE] pl-3 py-0.5"
                                    >
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="font-semibold text-[#172554]">
                                          {item.stage}
                                        </span>
                                        <span className="font-mono text-[11px] text-[#64748B]">
                                          {new Date(item.timestamp).toLocaleTimeString()}
                                        </span>
                                      </div>
                                      <p className="text-[#475569]">{item.summary}</p>
                                      <p className="text-[11px] text-[#94A3B8]">
                                        Actor: {item.actor}
                                      </p>
                                    </li>
                                  ))}
                                </ol>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Receipt Modal */}
      {receiptTarget?.receipt && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/50 flex items-center justify-center p-4">
          <div className="relative w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-white rounded-2xl border border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => setReceiptTarget(null)}
              aria-label="Close receipt viewer"
              className="absolute top-3 right-3 z-10 w-8 h-8 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] inline-flex items-center justify-center text-[#64748B] cursor-pointer print:hidden"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
            <ReceiptCard receipt={receiptTarget.receipt} />
          </div>
        </div>
      )}
    </div>
  );
};

interface CardlessAuditLogsViewProps {
  events: CardlessAuditEvent[];
  loading: boolean;
}

export const CardlessAuditLogsView: React.FC<CardlessAuditLogsViewProps> = ({
  events,
  loading,
}) => {
  const [outcomeFilter, setOutcomeFilter] = useState<'ALL' | CardlessAuditEvent['outcome']>('ALL');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((e) => {
      if (outcomeFilter !== 'ALL' && e.outcome !== outcomeFilter) return false;
      if (!q) return true;
      return (
        e.eventType.toLowerCase().includes(q) ||
        e.actor.toLowerCase().includes(q) ||
        (e.transactionRef || '').toLowerCase().includes(q) ||
        e.detail.toLowerCase().includes(q)
      );
    });
  }, [events, outcomeFilter, search]);

  return (
    <div className="space-y-5">
      <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#2563EB]">
          Redacted Event Ledger
        </p>
        <h1 className="text-2xl font-bold text-[#172554] tracking-tight">Audit Logs</h1>
        <p className="text-sm text-[#64748B]">
          Append-only record of policy checks, token issuance, teller verification, authorization, exceptions, and reconciliation. Raw tokens and OTP codes are never logged.
        </p>
      </div>

      <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search event type, ref, actor, detail..."
            className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#E2E8F0] text-sm text-[#172554] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', 'SUCCESS', 'REJECTED', 'BLOCKED', 'EXCEPTION', 'INFO'] as const).map((o) => {
            const active = outcomeFilter === o;
            return (
              <button
                key={o}
                type="button"
                onClick={() => setOutcomeFilter(o)}
                className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer border transition-colors ${
                  active
                    ? 'bg-[#2563EB] text-white border-[#2563EB]'
                    : 'bg-white text-[#475569] border-[#E2E8F0] hover:bg-[#F8FAFC]'
                }`}
              >
                {o}
              </button>
            );
          })}
        </div>
      </div>

      <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-[#64748B]">Loading audit logs...</div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="text-sm font-semibold text-[#172554]">No audit events recorded</p>
            <p className="text-xs text-[#64748B]">
              Events appear automatically when banks, policies, tokens, or teller actions are executed.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Event Type</th>
                  <th className="px-4 py-3">Outcome</th>
                  <th className="px-4 py-3">Transaction Ref</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9] text-xs">
                {filtered.map((evt) => (
                  <tr key={evt.eventId} className="hover:bg-[#F8FAFC]">
                    <td className="px-4 py-3 font-mono text-[#64748B] whitespace-nowrap">
                      {new Date(evt.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-[#172554] whitespace-nowrap">
                      {evt.eventType}
                    </td>
                    <td className={`px-4 py-3 font-semibold whitespace-nowrap ${outcomeTone(evt.outcome)}`}>
                      {evt.outcome}
                    </td>
                    <td className="px-4 py-3 font-mono text-[#475569] whitespace-nowrap">
                      {evt.transactionRef || '—'}
                    </td>
                    <td className="px-4 py-3 text-[#475569] whitespace-nowrap">{evt.actor}</td>
                    <td className="px-4 py-3 text-[#172554] max-w-md">{evt.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
