import React, { useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { formatINR, type WithdrawalTransaction } from '../types/domain.ts';
import { StatusText } from './StatusText.tsx';

interface TransactionsViewProps {
  transactions: WithdrawalTransaction[];
  loading: boolean;
  onStartNew: () => void;
}

export const TransactionsView: React.FC<TransactionsViewProps> = ({
  transactions,
  loading,
  onStartNew,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((t) => {
      const matchesStatus = statusFilter === 'ALL' || t.status === statusFilter;
      const matchesSearch =
        !q ||
        t.transactionRef.toLowerCase().includes(q) ||
        t.customerRef.toLowerCase().includes(q) ||
        t.branchName.toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [transactions, search, statusFilter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#172554]">Transaction History</h1>
          <p className="text-sm text-[#64748B] mt-1">
            Role-scoped ledger of simulated cross-branch withdrawal requests
          </p>
        </div>
        <button
          type="button"
          onClick={onStartNew}
          className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 text-sm font-medium text-white bg-[#2563EB] rounded-lg hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
        >
          <Plus className="w-4 h-4" />
          New Withdrawal
        </button>
      </div>

      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by reference, customer ID, or branch..."
            aria-label="Filter transactions"
            className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-white border border-[#E2E8F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-white border border-[#E2E8F0] rounded-lg overflow-x-auto">
          {['ALL', 'REDEEMED', 'AUTHORIZED', 'REJECTED', 'PENDING_VERIFICATION'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                statusFilter === st ? 'bg-[#EFF6FF] text-[#2563EB]' : 'text-[#64748B] hover:text-[#172554]'
              }`}
            >
              {st === 'ALL' ? 'All' : st.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden shadow-xs">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#64748B]">Loading transaction records...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-[#172554]">No matching transactions found</p>
            <p className="text-xs text-[#64748B] mt-1">Adjust your search filter or initiate a new withdrawal request.</p>
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-[#F8FAFC] text-left text-[11px] uppercase tracking-wider font-medium text-[#64748B] border-b border-[#E2E8F0]">
                    <th className="py-3 px-5">Transaction Ref</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Branch</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4">Checks (F / L / B / H)</th>
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {filtered.map((tx) => (
                    <tr key={tx.transactionId} className="hover:bg-[#F8FAFC] transition-colors">
                      <td className="py-3.5 px-5 font-mono text-xs text-[#172554] whitespace-nowrap">{tx.transactionRef}</td>
                      <td className="py-3.5 px-4 text-[#172554] whitespace-nowrap">{tx.customerRef}</td>
                      <td className="py-3.5 px-4 text-[#64748B]">{tx.branchName}</td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs font-medium text-[#172554] tabular-nums whitespace-nowrap">
                        {formatINR(tx.amount)}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-[#64748B] whitespace-nowrap">
                        {tx.faceResult[0]} / {tx.livenessResult[0]} / {tx.biometricResult[0]} / {tx.homeBranchResult[0]}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-[#64748B] whitespace-nowrap tabular-nums">
                        {new Date(tx.createdAt).toLocaleString()}
                      </td>
                      <td className="py-3.5 px-5">
                        <StatusText status={tx.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-[#E2E8F0]">
              {filtered.map((tx) => (
                <div key={tx.transactionId} className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-medium text-[#172554]">{tx.transactionRef}</span>
                    <StatusText status={tx.status} />
                  </div>
                  <div className="text-sm font-medium text-[#172554]">{tx.customerRef}</div>
                  <div className="flex items-center justify-between text-xs text-[#64748B]">
                    <span className="truncate pr-2">{tx.branchName}</span>
                    <span className="font-mono font-semibold text-[#172554] tabular-nums">
                      {formatINR(tx.amount)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
