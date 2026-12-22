import React, { useMemo } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { ArrowRight, Building2, PlusCircle, ShieldCheck } from 'lucide-react';
import {
  PROTOTYPE_DAILY_LIMIT_INR,
  formatINR,
  type BankApplication,
  type DirectoryBank,
  type WithdrawalTransaction,
} from '../types/domain.ts';
import { SYNTHETIC_BRANCHES } from '../lib/syntheticData.ts';
import { StatusText } from './StatusText.tsx';

interface DashboardViewProps {
  transactions: WithdrawalTransaction[];
  directoryBanks: DirectoryBank[];
  applications: BankApplication[];
  isPlatformAdmin: boolean;
  userEmail: string | null;
  onNavigate: (tab: string) => void;
  loading: boolean;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  transactions,
  directoryBanks,
  applications,
  isPlatformAdmin,
  userEmail,
  onNavigate,
  loading,
}) => {
  const stats = useMemo(() => {
    const total = transactions.length;
    const succeeded = transactions.filter((t) => t.status === 'REDEEMED' || t.status === 'AUTHORIZED').length;
    const rejected = transactions.filter((t) => t.status === 'REJECTED').length;
    const pending = transactions.filter(
      (t) =>
        t.status === 'PENDING_VERIFICATION' ||
        t.status === 'VERIFIED' ||
        t.status === 'HOME_BRANCH_CHECKED'
    ).length;
    const totalVolume = transactions
      .filter((t) => t.status === 'REDEEMED')
      .reduce((acc, t) => acc + t.amount, 0);
    const pendingReviewApps = applications.filter(
      (a) => a.status === 'Submitted' || a.status === 'Under Review'
    ).length;
    return { total, succeeded, rejected, pending, totalVolume, pendingReviewApps };
  }, [transactions, applications]);

  const branchChartData = useMemo(() => {
    const counts = new Map<string, { branch: string; approved: number; rejected: number }>();
    for (const br of SYNTHETIC_BRANCHES) {
      counts.set(br.id, { branch: br.city, approved: 0, rejected: 0 });
    }
    for (const tx of transactions) {
      const entry = counts.get(tx.branchId) || { branch: tx.branchName.split(' ')[0], approved: 0, rejected: 0 };
      if (tx.status === 'REDEEMED' || tx.status === 'AUTHORIZED') entry.approved += 1;
      else if (tx.status === 'REJECTED') entry.rejected += 1;
      counts.set(tx.branchId, entry);
    }
    return Array.from(counts.values());
  }, [transactions]);

  const recentTx = transactions.slice(0, 6);

  return (
    <div className="space-y-6">
      {/* Header summary row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Operations Overview
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Prototype daily cap {formatINR(PROTOTYPE_DAILY_LIMIT_INR)}
            <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
            {isPlatformAdmin ? 'Platform Administrator' : userEmail ? 'Branch Operator' : 'Directory Guest'}
            <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
            Live banking integrations disabled
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('banks')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Building2 className="w-4 h-4" aria-hidden="true" />
            Banks Directory
          </button>
          <button
            type="button"
            onClick={() => onNavigate('withdrawals')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3A63] transition-colors whitespace-nowrap shrink-0"
          >
            <PlusCircle className="w-4 h-4" aria-hidden="true" />
            New Withdrawal
          </button>
        </div>
      </div>

      {/* KPI Strip — real computed metrics only */}
      <div className="grid grid-cols-2 lg:grid-cols-5 border border-slate-200 bg-white rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Withdrawal Requests</p>
          <p className="text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
            {loading ? '—' : stats.total}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {stats.pending} pending verification
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Authorized / Redeemed</p>
          <p className="text-2xl font-semibold text-emerald-700 mt-1 tabular-nums">
            {loading ? '—' : stats.succeeded}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {formatINR(stats.totalVolume)} simulated
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Rejected Requests</p>
          <p className="text-2xl font-semibold text-red-700 mt-1 tabular-nums">
            {loading ? '—' : stats.rejected}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Policy or biometric block
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Approved Banks</p>
          <p className="text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
            {loading ? '—' : directoryBanks.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Public directory listings
          </p>
        </div>
        <div className="p-5 col-span-2 lg:col-span-1">
          <p className="text-xs font-medium text-slate-500">
            {isPlatformAdmin ? 'Pending Review Queue' : 'My Bank Applications'}
          </p>
          <p className="text-2xl font-semibold text-[#0F4C81] mt-1 tabular-nums">
            {loading ? '—' : isPlatformAdmin ? stats.pendingReviewApps : applications.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {isPlatformAdmin ? 'Controlled admin review' : 'Tenant-isolated records'}
          </p>
        </div>
      </div>

      {/* Main Content Split utilizing the space freed from the removed workflow panel */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Recent Transaction Activity */}
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Recent Withdrawal Activity</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Cross-branch simulated requests persisted in cloud database
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('transactions')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C81] hover:underline whitespace-nowrap shrink-0"
            >
              View all
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          {recentTx.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-700">No withdrawal requests recorded yet</p>
              <p className="text-xs text-slate-500 mt-1">
                Start a simulated cross-branch withdrawal to populate live activity and audit telemetry.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('withdrawals')}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3A63] transition-colors"
              >
                Start First Withdrawal
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 text-left text-xs font-medium text-slate-500 border-b border-slate-200">
                    <th className="py-2.5 px-5">Reference</th>
                    <th className="py-2.5 px-4">Customer</th>
                    <th className="py-2.5 px-4">Requesting Branch</th>
                    <th className="py-2.5 px-4 text-right">Amount</th>
                    <th className="py-2.5 px-5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentTx.map((tx) => (
                    <tr key={tx.transactionId} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-5 font-mono text-xs text-slate-800 whitespace-nowrap">
                        {tx.transactionRef}
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        {tx.customerRef}
                      </td>
                      <td className="py-3 px-4 text-slate-600 truncate max-w-[190px]">
                        {tx.branchName}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                        {formatINR(tx.amount)}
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

        {/* Approved Banks Directory Snapshot */}
        <div className="bg-white border border-slate-200 rounded-lg flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Approved Banks Directory</h2>
              <p className="text-xs text-slate-500 mt-0.5">Listing decoupled from live integration</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('banks')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C81] hover:underline whitespace-nowrap shrink-0"
            >
              Open
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="flex-1 divide-y divide-slate-100">
            {directoryBanks.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm text-slate-700 font-medium">No approved banks listed yet</p>
                <p className="text-xs text-slate-500 mt-1">
                  Submit a bank onboarding application or approve pending entries in the Banks Directory.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('banks')}
                  className="mt-4 px-3.5 py-2 text-xs font-medium text-[#0F4C81] bg-[#EFF6FF] rounded-md hover:bg-blue-100 transition-colors"
                >
                  Go to Banks Directory
                </button>
              </div>
            ) : (
              directoryBanks.slice(0, 5).map((bank) => (
                <div key={bank.bankId} className="px-5 py-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{bank.tradeName}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        <span className="font-mono">{bank.swiftBic}</span>
                        <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                        {bank.headquartersCity}
                      </p>
                    </div>
                    <StatusText status={bank.listingStatus} />
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1.5">
                    Live banking integration: {bank.liveIntegrationStatus}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Bottom Row: Branch Activity Chart & Security Controls Snapshot */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Branch Decision Distribution</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Authorized vs rejected requests across prototype cross-branch nodes
              </p>
            </div>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={branchChartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="branch" tick={{ fontSize: 12, fill: '#475569' }} axisLine={{ stroke: '#E2E8F0' }} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    borderRadius: '6px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="approved" name="Authorized / Redeemed" fill="#0F4C81" radius={[3, 3, 0, 0]} />
                <Bar dataKey="rejected" name="Rejected" fill="#DC2626" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-slate-900 mb-3">
              <ShieldCheck className="w-4 h-4 text-[#0F4C81]" aria-hidden="true" />
              <h2 className="text-base font-semibold">Active Governance Controls</h2>
            </div>
            <dl className="divide-y divide-slate-100 text-sm">
              <div className="py-2.5 flex items-center justify-between gap-2">
                <dt className="text-slate-600">Prototype daily limit</dt>
                <dd className="font-mono text-xs font-medium text-slate-900 tabular-nums">
                  {formatINR(PROTOTYPE_DAILY_LIMIT_INR)}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <dt className="text-slate-600">Biometric adapter</dt>
                <dd className="font-mono text-xs text-amber-700">SIMULATED_MOCK</dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <dt className="text-slate-600">Bank self-approval</dt>
                <dd className="font-mono text-xs text-emerald-700">Blocked</dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <dt className="text-slate-600">Real banking APIs</dt>
                <dd className="font-mono text-xs text-slate-600">DISABLED</dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <dt className="text-slate-600">Tenant isolation</dt>
                <dd className="font-mono text-xs text-emerald-700">Enforced</dd>
              </div>
            </dl>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('security-lab')}
            className="mt-4 w-full px-4 py-2 text-sm font-medium text-[#0F4C81] bg-[#EFF6FF] rounded-md hover:bg-blue-100 transition-colors"
          >
            Run Security &amp; Isolation Tests
          </button>
        </div>
      </div>
    </div>
  );
};
