import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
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
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Transaction History</h1>
          <p className="text-sm text-slate-600 mt-1">
            Role-scoped record of simulated cross-branch withdrawal requests
          </p>
        </div>
        <button
          type="button"
          onClick={onStartNew}
          className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3A63] transition-colors whitespace-nowrap shrink-0"
        >
          New Withdrawal
        </button>
      </div>

      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by reference, customer ID, or branch..."
            aria-label="Filter transactions"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:border-[#0F4C81]"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
          {['ALL', 'REDEEMED', 'AUTHORIZED', 'REJECTED', 'PENDING_VERIFICATION'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                statusFilter === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st === 'ALL' ? 'All' : st.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading transaction records...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700">No matching transactions found</p>
            <p className="text-xs text-slate-500 mt-1">Adjust your search filter or initiate a new withdrawal request.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-left text-xs font-medium text-slate-500 border-b border-slate-200">
                  <th className="py-2.5 px-5">Transaction Ref</th>
                  <th className="py-2.5 px-4">Customer</th>
                  <th className="py-2.5 px-4">Branch</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                  <th className="py-2.5 px-4">Checks (F / L / B / H)</th>
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((tx) => (
                  <tr key={tx.transactionId} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-5 font-mono text-xs text-slate-800 whitespace-nowrap">{tx.transactionRef}</td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{tx.customerRef}</td>
                    <td className="py-3 px-4 text-slate-600">{tx.branchName}</td>
                    <td className="py-3 px-4 text-right font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                      {formatINR(tx.amount)}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {tx.faceResult[0]} / {tx.livenessResult[0]} / {tx.biometricResult[0]} / {tx.homeBranchResult[0]}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap tabular-nums">
                      {new Date(tx.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-5">
                      <StatusText status={tx.status} />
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
