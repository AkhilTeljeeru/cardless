import React from 'react';
import {
  ArrowRight,
  Building2,
  ClipboardCheck,
  Lock,
  ShieldCheck,
  Plus,
} from 'lucide-react';
import {
  PROTOTYPE_DAILY_LIMIT_INR,
  formatINR,
  type BankApplication,
  type DirectoryBank,
  type WithdrawalApplication,
  type WithdrawalTransaction,
} from '../types/domain.ts';
import { StatusText } from './StatusText.tsx';
import type { UserRole } from '../lib/rbac.ts';

interface DashboardViewProps {
  userRole: UserRole;
  signedIn: boolean;
  canViewHomeBranch: boolean;
  transactions: WithdrawalTransaction[];
  approvedBanks: DirectoryBank[];
  bankApplications: BankApplication[];
  withdrawalApplications: WithdrawalApplication[];
  onStartWithdrawal: () => void;
  onOpenBanksDirectory: () => void;
  onOpenHomeBranch: () => void;
  onOpenTransactions: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  userRole,
  signedIn,
  canViewHomeBranch,
  transactions,
  approvedBanks,
  bankApplications,
  withdrawalApplications,
  onStartWithdrawal,
  onOpenBanksDirectory,
  onOpenHomeBranch,
  onOpenTransactions,
}) => {
  const authorizedOrRedeemed = transactions.filter(
    (t) => t.status === 'AUTHORIZED' || t.status === 'REDEEMED'
  );
  const volumeAuthorized = authorizedOrRedeemed.reduce((sum, t) => sum + t.amount, 0);
  const blockedCount = transactions.filter((t) => t.status === 'REJECTED').length;
  const pendingBankApps = bankApplications.filter(
    (a) =>
      a.status === 'Submitted' ||
      a.status === 'Under Review' ||
      a.status === 'Additional Information Required'
  ).length;
  const pendingHomeApprovals = withdrawalApplications.filter(
    (a) => a.status === 'Pending Home-Branch Approval'
  ).length;

  const approvedCount = withdrawalApplications.filter(
    (a) => a.status === 'Home-Branch Approved' || a.status === 'Withdrawal Authorized'
  ).length;
  const rejectedAppCount = withdrawalApplications.filter(
    (a) => a.status === 'Home-Branch Rejected' || a.status === 'Withdrawal Rejected'
  ).length;

  const recentTransactions = transactions.slice(0, 6);

  const dashboardTitle =
    userRole === 'super_admin' && signedIn
      ? 'Platform Dashboard'
      : userRole === 'bank_admin' && signedIn
      ? 'Bank Dashboard'
      : 'Operations Overview';

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#172554]">
            {dashboardTitle}
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            {canViewHomeBranch
              ? 'Cross-branch cardless withdrawal monitoring, Home Branch approvals, and bank onboarding status.'
              : 'Cross-branch cardless withdrawal initiation, request tracking, and bank directory status.'}
          </p>
        </div>
        {userRole !== 'bank_admin' && (
          <button
            type="button"
            onClick={onStartWithdrawal}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
          >
            <Plus className="w-4 h-4" />
            New Withdrawal
          </button>
        )}
      </div>

      {/* Primary KPI Strip — 1 col mobile, 2 col tablet, 4 col desktop */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs">
          <div className="text-xs font-medium text-[#64748B]">Authorized Volume (Simulated)</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#172554] tabular-nums">
            {formatINR(volumeAuthorized)}
          </div>
          <div className="mt-1.5 text-xs text-[#64748B]">
            {authorizedOrRedeemed.length} authorized · {blockedCount} blocked
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs">
          <div className="text-xs font-medium text-[#64748B]">Prototype Daily Policy Cap</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#172554] tabular-nums">
            {formatINR(PROTOTYPE_DAILY_LIMIT_INR)}
          </div>
          <div className="mt-1.5 text-xs text-[#64748B]">
            Configurable policy per customer / day
          </div>
        </div>

        {canViewHomeBranch ? (
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs">
            <div className="text-xs font-medium text-[#64748B]">Pending Home-Branch Approvals</div>
            <div className="mt-2 font-mono text-2xl font-semibold text-[#172554] tabular-nums">
              {pendingHomeApprovals}
            </div>
            <button
              type="button"
              onClick={onOpenHomeBranch}
              className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] cursor-pointer"
            >
              Review queue <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs">
            <div className="text-xs font-medium text-[#64748B]">My Submitted Requests</div>
            <div className="mt-2 font-mono text-2xl font-semibold text-[#172554] tabular-nums">
              {pendingHomeApprovals}
            </div>
            <div className="mt-1.5 text-xs text-[#64748B]">
              {approvedCount} approved · {rejectedAppCount} rejected
            </div>
          </div>
        )}

        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs">
          <div className="text-xs font-medium text-[#64748B]">Participating Banks</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#172554] tabular-nums">
            {approvedBanks.length}
          </div>
          <div className="mt-1.5 text-xs text-[#64748B]">
            {pendingBankApps} pending review · live API disabled
          </div>
        </div>
      </div>

      {/* Main Content Grid — Balanced space utilization after removing 5-step workflow panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recent Transaction Activity */}
        <div className="lg:col-span-8 bg-white border border-[#E2E8F0] rounded-xl shadow-xs flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-5 py-4 border-b border-[#E2E8F0]">
            <div>
              <h2 className="text-base font-semibold text-[#172554]">Recent Transaction Activity</h2>
              <p className="text-xs text-[#64748B]">Latest simulated cross-branch withdrawal records</p>
            </div>
            <button
              type="button"
              onClick={onOpenTransactions}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] cursor-pointer self-start sm:self-auto"
            >
              View ledger <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentTransactions.length === 0 ? (
            <div className="p-10 text-center">
              <ClipboardCheck className="w-8 h-8 text-[#94A3B8] mx-auto mb-3" />
              <div className="text-sm font-medium text-[#172554]">No withdrawal transactions yet</div>
              <p className="mt-1 text-xs text-[#64748B] max-w-sm mx-auto">
                Start a cross-branch withdrawal after at least one approved bank and active branch exist in the directory.
              </p>
              <button
                type="button"
                onClick={onStartWithdrawal}
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-[#2563EB] hover:text-[#1D4ED8] cursor-pointer"
              >
                Open New Withdrawal <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <>
              {/* Desktop/Tablet Table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
                      <th className="py-3 px-5">Reference</th>
                      <th className="py-3 px-4">Customer</th>
                      <th className="py-3 px-4">Visiting Branch</th>
                      <th className="py-3 px-4 text-right">Amount</th>
                      <th className="py-3 px-5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] text-sm">
                    {recentTransactions.map((tx) => (
                      <tr key={tx.transactionId} className="hover:bg-[#F8FAFC] transition-colors">
                        <td className="py-3.5 px-5 font-mono text-xs text-[#172554]">{tx.transactionRef}</td>
                        <td className="py-3.5 px-4 text-[#172554]">{tx.customerName}</td>
                        <td className="py-3.5 px-4 text-[#64748B]">{tx.branchName}</td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#172554]">
                          {formatINR(tx.amount)}
                        </td>
                        <td className="py-3.5 px-5">
                          <StatusText status={tx.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card Stack */}
              <div className="sm:hidden divide-y divide-[#E2E8F0]">
                {recentTransactions.map((tx) => (
                  <div key={tx.transactionId} className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium text-[#172554]">{tx.transactionRef}</span>
                      <StatusText status={tx.status} />
                    </div>
                    <div className="text-sm font-medium text-[#172554]">{tx.customerName}</div>
                    <div className="flex items-center justify-between text-xs text-[#64748B]">
                      <span className="truncate pr-2">{tx.branchName}</span>
                      <span className="font-mono font-medium text-[#172554] tabular-nums shrink-0">
                        {formatINR(tx.amount)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Right Column: Participating Banks Network & Security Invariants */}
        <div className="lg:col-span-4 space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-xs">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0]">
              <h2 className="text-base font-semibold text-[#172554]">Participating Banks</h2>
              <button
                type="button"
                onClick={onOpenBanksDirectory}
                className="text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] cursor-pointer"
              >
                Directory
              </button>
            </div>
            {approvedBanks.length === 0 ? (
              <div className="p-6 text-center">
                <Building2 className="w-7 h-7 text-[#94A3B8] mx-auto mb-2" />
                <div className="text-sm font-medium text-[#172554]">No banks registered yet.</div>
                <p className="mt-1 text-xs text-[#64748B]">
                  Register a bank and complete administrator approval to enable dynamic branch selection.
                </p>
                <button
                  type="button"
                  onClick={onOpenBanksDirectory}
                  className="mt-3 inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-[#EFF6FF] text-[#2563EB] hover:bg-[#DBEAFE] text-xs font-medium cursor-pointer"
                >
                  Register a Bank
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#E2E8F0]">
                {approvedBanks.slice(0, 4).map((bank) => (
                  <div key={bank.bankId} className="px-5 py-3.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#172554] truncate">{bank.tradeName}</div>
                      <div className="text-xs text-[#64748B] mt-0.5 font-mono">
                        {bank.swiftBic} · {bank.headquartersCity}
                      </div>
                    </div>
                    <span className="text-[11px] font-medium text-[#64748B] shrink-0">
                      {bank.liveIntegrationStatus}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-xs p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#172554]">
              <ShieldCheck className="w-4 h-4 text-[#2563EB]" />
              Core Security Invariants
            </div>
            <ul className="space-y-2.5 text-xs text-[#64748B]">
              <li className="flex items-start gap-2">
                <Lock className="w-3.5 h-3.5 text-[#16A34A] shrink-0 mt-0.5" />
                <span>Customer identity and account data stay hidden until combined verification &amp; Home Branch check succeed.</span>
              </li>
              <li className="flex items-start gap-2">
                <Lock className="w-3.5 h-3.5 text-[#16A34A] shrink-0 mt-0.5" />
                <span>All approved directory banks keep live banking APIs <strong className="text-[#172554]">DISABLED</strong> until separately authorized.</span>
              </li>
              <li className="flex items-start gap-2">
                <Lock className="w-3.5 h-3.5 text-[#16A34A] shrink-0 mt-0.5" />
                <span>Single-use HMAC-SHA256 authorization tokens prevent replay, tampering, and branch mismatch.</span>
              </li>
              <li className="flex items-start gap-2">
                <Lock className="w-3.5 h-3.5 text-[#16A34A] shrink-0 mt-0.5" />
                <span>Configurable ₹50,000 daily prototype withdrawal limit enforced atomically server-side.</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};
