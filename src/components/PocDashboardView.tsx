import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Building2,
  CheckCircle2,
  ChevronRight,
  Clock,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { PocOverviewPayload } from '../lib/pocClient.ts';
import { formatINR } from '../types/domain.ts';

interface PocDashboardViewProps {
  overview: PocOverviewPayload | null;
  loading: boolean;
  onStartWithdrawal: () => void;
  onOpenBanks: () => void;
  onOpenTransactions: () => void;
}

type ActivityFilter = 'ALL' | 'REDEEMED' | 'AUTHORIZED' | 'REJECTED';

const STATUS_CLASS: Record<string, string> = {
  'Pending verification': 'text-[#D97706]',
  'Identity verification failed': 'text-[#DC2626]',
  'Awaiting home-branch validation': 'text-[#2563EB]',
  'Awaiting approval': 'text-[#D97706]',
  Approved: 'text-[#16A34A]',
  Rejected: 'text-[#DC2626]',
  Cancelled: 'text-[#64748B]',
  Completed: 'text-[#16A34A]',
};

export const PocDashboardView: React.FC<PocDashboardViewProps> = ({
  overview,
  loading,
  onStartWithdrawal,
  onOpenBanks,
  onOpenTransactions,
}) => {
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('ALL');

  const s = overview?.stats;
  const banks = overview?.banks || [];
  const branches = overview?.branches || [];
  const requests = overview?.recentRequests || [];

  const dispensedTotal = useMemo(
    () =>
      requests
        .filter((r) => r.status === 'Completed')
        .reduce((sum, r) => sum + Number(r.amount || 0), 0),
    [requests]
  );

  const pendingCount = useMemo(
    () =>
      requests.filter(
        (r) =>
          r.status === 'Pending verification' ||
          r.status === 'Awaiting home-branch validation' ||
          r.status === 'Awaiting approval'
      ).length,
    [requests]
  );

  const deniedCount = (s?.rejectedRequests ?? 0) + (s?.verificationFailures ?? 0);

  const dailyPolicyDisplay = useMemo(() => {
    const activeBanks = banks.filter((b) => b.status === 'Active');
    if (activeBanks.length === 0) {
      return { value: 'Not Set', sub: 'Configured per participating bank' };
    }
    const caps = activeBanks.map((b) => b.withdrawalPolicy.dailyLimit);
    const minCap = Math.min(...caps);
    const maxCap = Math.max(...caps);
    if (minCap === maxCap) {
      return {
        value: formatINR(maxCap),
        sub: 'Per customer / calendar day',
      };
    }
    return {
      value: `${formatINR(minCap)}–${formatINR(maxCap)}`,
      sub: 'Varies by participating bank',
    };
  }, [banks]);

  const filteredRequests = useMemo(() => {
    if (activityFilter === 'ALL') return requests;
    if (activityFilter === 'REDEEMED') return requests.filter((r) => r.status === 'Completed');
    if (activityFilter === 'AUTHORIZED') return requests.filter((r) => r.status === 'Approved');
    return requests.filter(
      (r) => r.status === 'Rejected' || r.status === 'Identity verification failed'
    );
  }, [requests, activityFilter]);

  return (
    <div className="space-y-5">
      {/* Hero Desk Banner Card */}
      <section className="bg-white border border-[#E2E8F0] rounded-2xl p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="space-y-2 max-w-2xl">
          <p className="text-[11px] font-semibold tracking-[0.06em] uppercase text-[#2563EB]">
            SecureCross Engine
            <span className="mx-2 text-[#93C5FD]" aria-hidden="true">·</span>
            Multi-Bank Participating Network
            <span className="mx-2 text-[#93C5FD]" aria-hidden="true">·</span>
            Strict Server-Authoritative Policy
          </p>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#172554] leading-tight">
            Cross-Branch Cash Withdrawal Desk
          </h1>
          <p className="text-sm text-[#64748B] leading-relaxed">
            Permits eligible customers visiting a non-home branch without physical debit cards to
            authorize cash withdrawals via combined live face matching, presentation attack
            detection (PAD), secondary biometric adapter, and real-time core switch checks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenBanks}
            className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#172554] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            <Building2 className="w-4 h-4 text-[#64748B]" aria-hidden="true" />
            Banks Directory
          </button>
          <button
            type="button"
            onClick={onStartWithdrawal}
            className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer shadow-sm"
          >
            Initiate Cardless Withdrawal
            <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* 4 KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs font-medium text-[#64748B]">Total Simulated Requests</p>
            <span className="w-8 h-8 rounded-lg bg-[#EFF6FF] border border-[#DBEAFE] flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
            </span>
          </div>
          <div>
            <p className="text-[28px] leading-none font-bold font-mono tabular-nums text-[#172554]">
              {loading ? '—' : s?.totalRequests ?? 0}
            </p>
            <p className="text-xs text-[#64748B] mt-2">
              {pendingCount} pending / in-progress
            </p>
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs font-medium text-[#64748B]">Authorized &amp; Dispensed</p>
            <span className="w-8 h-8 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4 h-4 text-[#16A34A]" aria-hidden="true" />
            </span>
          </div>
          <div>
            <p className="text-[28px] leading-none font-bold font-mono tabular-nums text-[#16A34A]">
              {loading ? '—' : formatINR(dispensedTotal)}
            </p>
            <p className="text-xs text-[#64748B] mt-2">
              {s?.completedRequests ?? 0} successful redemptions
            </p>
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs font-medium text-[#64748B]">Security Denials / Rejections</p>
            <span className="w-8 h-8 rounded-lg bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-center shrink-0">
              <XCircle className="w-4 h-4 text-[#DC2626]" aria-hidden="true" />
            </span>
          </div>
          <div>
            <p className="text-[28px] leading-none font-bold font-mono tabular-nums text-[#DC2626]">
              {loading ? '—' : deniedCount}
            </p>
            <p className="text-xs text-[#64748B] mt-2">Violations or mismatch blocked</p>
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs font-medium text-[#64748B]">Daily Limit Policy</p>
            <span className="w-8 h-8 rounded-lg bg-[#EFF6FF] border border-[#DBEAFE] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
            </span>
          </div>
          <div>
            <p className="text-[26px] leading-none font-bold font-mono tabular-nums text-[#172554]">
              {loading ? '—' : dailyPolicyDisplay.value}
            </p>
            <p className="text-xs text-[#64748B] mt-2">{dailyPolicyDisplay.sub}</p>
          </div>
        </div>
      </section>

      {/* Bottom 2-Column Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Participating Banks Network */}
        <section className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-2xl p-5 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#172554] flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                Participating Banks Network
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Approved directory &amp; branch registry
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenBanks}
              className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap cursor-pointer"
            >
              Directory
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4">
              <p className="text-xs text-[#64748B]">Approved Banks</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-[#172554] mt-1">
                {s?.bankCount ?? 0}
              </p>
              <p className="text-[11px] font-medium text-[#16A34A] mt-1">
                Active Institutions
              </p>
            </div>
            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4">
              <p className="text-xs text-[#64748B]">Active Branches</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-[#172554] mt-1">
                {s?.activeBranchCount ?? 0}
              </p>
              <p className="text-[11px] font-medium text-[#2563EB] mt-1">
                Cross-Branch Enabled
              </p>
            </div>
          </div>

          <div className="pt-2 border-t border-[#F1F5F9] flex-1">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#64748B] mb-2">
              Network Participants ({banks.length})
            </p>
            {banks.length === 0 ? (
              <p className="text-xs text-[#94A3B8] py-3">
                No participating institutions registered yet. Add a bank or click Load Fixtures in the top bar.
              </p>
            ) : (
              <ul className="divide-y divide-[#F1F5F9]">
                {banks.slice(0, 5).map((b) => {
                  const brCount = branches.filter((br) => br.bankId === b.bankId).length;
                  return (
                    <li key={b.bankId} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#172554] truncate">{b.tradeName}</p>
                        <p className="font-mono text-[11px] text-[#64748B]">
                          {b.swiftBic} · {brCount} branch{brCount === 1 ? '' : 'es'}
                        </p>
                      </div>
                      <span
                        className={`text-[11px] font-semibold shrink-0 ${
                          b.status === 'Active' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                        }`}
                      >
                        {b.status}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        {/* Recent Transaction Activity */}
        <section className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden flex flex-col">
          <div className="p-5 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#172554]">Recent Transaction Activity</h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Live ledger of cross-branch authorization requests
              </p>
            </div>
            <div className="inline-flex items-center gap-1 flex-wrap">
              {(['ALL', 'REDEEMED', 'AUTHORIZED', 'REJECTED'] as ActivityFilter[]).map((key) => {
                const active = activityFilter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActivityFilter(key)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-white border border-[#E2E8F0] text-[#64748B] hover:text-[#172554] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    {key}
                  </button>
                );
              })}
            </div>
          </div>

          {filteredRequests.length === 0 ? (
            <div className="flex-1 p-10 flex flex-col items-center justify-center text-center gap-2">
              <Clock className="w-8 h-8 text-[#94A3B8]" aria-hidden="true" />
              <p className="text-sm font-semibold text-[#172554]">No transactions found</p>
              <p className="text-xs text-[#64748B] max-w-xs">
                Start a new cardless withdrawal request to exercise the biometric verification and
                security gate flow.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#64748B] font-medium">
                    <th className="py-2.5 px-5">Reference</th>
                    <th className="py-2.5 px-4">Route</th>
                    <th className="py-2.5 px-4 text-right">Amount</th>
                    <th className="py-2.5 px-5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {filteredRequests.slice(0, 8).map((r) => (
                    <tr
                      key={r.requestId}
                      onClick={onOpenTransactions}
                      className="hover:bg-[#F8FAFC] cursor-pointer"
                    >
                      <td className="py-3 px-5 font-mono font-semibold text-[#172554] whitespace-nowrap">
                        {r.transactionRef}
                      </td>
                      <td className="py-3 px-4 text-[#64748B] whitespace-nowrap font-mono">
                        {r.visitingBranchCode} → {r.homeBranchCode || 'Pending'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-[#172554] tabular-nums whitespace-nowrap">
                        {formatINR(r.amount)}
                      </td>
                      <td
                        className={`py-3 px-5 text-right font-semibold whitespace-nowrap ${
                          STATUS_CLASS[r.status] || 'text-[#64748B]'
                        }`}
                      >
                        {r.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
