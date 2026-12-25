import React, { useState } from 'react';
import { ClipboardList, History } from 'lucide-react';
import type { PocAuditEvent, PocWithdrawalRequest } from '../lib/pocClient.ts';
import { formatINR } from '../types/domain.ts';

export const PocTransactionsView: React.FC<{
  requests: PocWithdrawalRequest[];
  loading: boolean;
  onStartNew: () => void;
}> = ({ requests, loading, onStartNew }) => {
  const [filter, setFilter] = useState('ALL');
  const filtered = filter === 'ALL' ? requests : requests.filter((r) => r.status === filter);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#172554]">Transactions</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Real prototype withdrawal request ledger with masked account references and full lifecycle statuses.
          </p>
        </div>
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="min-h-[38px] px-3 text-xs bg-white border border-[#CBD5E1] rounded-lg"
        >
          <option value="ALL">All Statuses ({requests.length})</option>
          <option value="Pending verification">Pending verification</option>
          <option value="Identity verification failed">Identity verification failed</option>
          <option value="Awaiting home-branch validation">Awaiting home-branch validation</option>
          <option value="Awaiting approval">Awaiting approval</option>
          <option value="Approved">Approved</option>
          <option value="Completed">Completed</option>
          <option value="Rejected">Rejected</option>
          <option value="Cancelled">Cancelled</option>
        </select>
      </div>

      <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-[#64748B]">Loading requests...</div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <History className="w-8 h-8 text-[#94A3B8] mx-auto" />
            <p className="text-sm font-semibold text-[#172554]">No withdrawal requests found</p>
            <p className="text-xs text-[#64748B]">
              Transactions only appear here when initiated through the New Withdrawal workflow.
            </p>
            <button
              type="button"
              onClick={onStartNew}
              className="mt-2 min-h-[38px] px-4 rounded-lg bg-[#2563EB] text-white text-xs font-medium cursor-pointer"
            >
              Start New Withdrawal
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] uppercase tracking-wider text-[#64748B]">
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Bank / Route</th>
                  <th className="py-3 px-4">Account (Masked)</th>
                  <th className="py-3 px-4">Amount</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {filtered.map((r) => (
                  <tr key={r.requestId} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 px-4 font-mono font-semibold text-[#172554]">
                      {r.transactionRef}
                    </td>
                    <td className="py-3 px-4 text-[#172554]">
                      {r.bankName}
                      <p className="text-[#64748B] font-mono">
                        {r.visitingBranchCode} → {r.homeBranchCode || 'Pending'}
                      </p>
                    </td>
                    <td className="py-3 px-4 font-mono text-[#64748B]">
                      {r.maskedAccountNumber || 'Masked (Unverified)'}
                    </td>
                    <td className="py-3 px-4 font-semibold text-[#172554] tabular-nums">
                      {formatINR(r.amount)}
                    </td>
                    <td className="py-3 px-4 font-medium text-[#172554]">
                      {r.status}
                      {(r.decisionReason || r.failureReason) && (
                        <p className="text-[11px] text-[#64748B] max-w-xs truncate">
                          {r.decisionReason || r.failureReason}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#64748B] whitespace-nowrap">
                      {new Date(r.updatedAt).toLocaleString()}
                    </td>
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

export const PocAuditTrailView: React.FC<{
  events: PocAuditEvent[];
  loading: boolean;
}> = ({ events, loading }) => {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#172554]">Security Audit</h1>
        <p className="mt-1 text-sm text-[#64748B]">
          Append-only prototype event trail covering bank configuration, identity checks, unknown-customer blocks, policy violations, duplicates, outages, approvals, rejections, and simulated completions.
        </p>
      </div>

      <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-[#64748B]">Loading audit trail...</div>
        ) : events.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <ClipboardList className="w-8 h-8 text-[#94A3B8] mx-auto" />
            <p className="text-sm font-semibold text-[#172554]">No audit events recorded yet</p>
            <p className="text-xs text-[#64748B]">
              Events are appended automatically as you configure banks, run withdrawals, or execute the POC Test Lab suite.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] uppercase tracking-wider text-[#64748B]">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Event</th>
                  <th className="py-3 px-4">Outcome</th>
                  <th className="py-3 px-4">Txn Ref</th>
                  <th className="py-3 px-4">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {events.map((evt) => (
                  <tr key={evt.eventId} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 px-4 font-mono text-[#64748B] whitespace-nowrap">
                      {new Date(evt.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 font-mono font-medium text-[#172554] whitespace-nowrap">
                      {evt.eventType}
                    </td>
                    <td
                      className={`py-3 px-4 font-semibold whitespace-nowrap ${
                        evt.outcome === 'SUCCESS'
                          ? 'text-[#16A34A]'
                          : evt.outcome === 'REJECTED' || evt.outcome === 'BLOCKED'
                          ? 'text-[#DC2626]'
                          : 'text-[#2563EB]'
                      }`}
                    >
                      {evt.outcome}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#64748B]">
                      {evt.transactionRef || '—'}
                    </td>
                    <td className="py-3 px-4 text-[#172554]">{evt.detail}</td>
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
