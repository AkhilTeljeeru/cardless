import React, { useMemo, useState } from 'react';
import { UserCog, CheckCircle2, AlertCircle } from 'lucide-react';
import { ROLE_LABELS, type UserRole } from '../lib/rbac.ts';
import { upsertStaffRole } from '../lib/apiRepo.ts';
import { SYNTHETIC_BRANCHES } from '../lib/syntheticData.ts';
import type { StaffRoleProfile } from '../types/domain.ts';
import type { DynamicBranchOption } from './WithdrawalWorkflowView.tsx';

interface RoleManagementViewProps {
  staffRoles: StaffRoleProfile[];
  directoryBranches: DynamicBranchOption[];
  onRefresh: () => Promise<void>;
}

export const RoleManagementView: React.FC<RoleManagementViewProps> = ({
  staffRoles,
  directoryBranches,
  onRefresh,
}) => {
  const [uid, setUid] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<UserRole>('home_branch_officer');
  const [homeBranchId, setHomeBranchId] = useState('');
  const [status, setStatus] = useState<'Active' | 'Revoked'>('Active');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const branchChoices = useMemo(() => {
    const map = new Map<string, { id: string; label: string; name: string }>();
    SYNTHETIC_BRANCHES.forEach((b) => {
      map.set(b.id, {
        id: b.id,
        name: b.name,
        label: `${b.name} (${b.branchCode}) — ${b.bankName}`,
      });
    });
    directoryBranches.forEach((b) => {
      if (!map.has(b.branchId)) {
        map.set(b.branchId, {
          id: b.branchId,
          name: b.branchName,
          label: `${b.branchName} (${b.branchCode}) — ${b.bankName}`,
        });
      }
    });
    return Array.from(map.values());
  }, [directoryBranches]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      const selectedBranch = branchChoices.find((b) => b.id === homeBranchId);
      await upsertStaffRole({
        uid,
        email,
        displayName,
        role,
        homeBranchId: role === 'home_branch_officer' ? homeBranchId : undefined,
        homeBranchName: role === 'home_branch_officer' ? selectedBranch?.name : undefined,
        status,
      });
      setFeedback({
        type: 'ok',
        text: `Assigned ${ROLE_LABELS[role]} to ${email.trim()} (${status}).`,
      });
      setUid('');
      setEmail('');
      setDisplayName('');
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save staff role.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#172554]">
          User &amp; Role Management
        </h1>
        <p className="mt-1 text-sm text-[#64748B]">
          Assign institutional roles and authorized Home Branches for registered operators. Role checks are enforced by backend authorization rules and database checks.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs space-y-4 h-fit"
        >
          <div className="flex items-center gap-2 text-base font-semibold text-[#172554]">
            <UserCog className="w-4 h-4 text-[#2563EB]" />
            Assign Staff Role
          </div>

          {feedback && (
            <div
              role={feedback.type === 'err' ? 'alert' : 'status'}
              className={`rounded-lg px-3.5 py-2.5 text-xs border flex items-start gap-2 ${
                feedback.type === 'ok'
                  ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
              }`}
            >
              {feedback.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          <div>
            <label htmlFor="role-uid" className="block text-xs font-medium text-[#172554] mb-1">
              Operator ID
            </label>
            <input
              id="role-uid"
              type="text"
              required
              value={uid}
              onChange={(e) => setUid(e.target.value)}
              placeholder="e.g. op-a1b2c3d4e5f6"
              className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
            />
          </div>

          <div>
            <label htmlFor="role-name" className="block text-xs font-medium text-[#172554] mb-1">
              Officer Full Name
            </label>
            <input
              id="role-name"
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Enter full name"
              className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
            />
          </div>

          <div>
            <label htmlFor="role-email" className="block text-xs font-medium text-[#172554] mb-1">
              Institutional Email
            </label>
            <input
              id="role-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="officer@bank.example"
              className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
            />
          </div>

          <div>
            <label htmlFor="role-select" className="block text-xs font-medium text-[#172554] mb-1">
              Assigned Role
            </label>
            <select
              id="role-select"
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full min-h-[40px] px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#172554]"
            >
              <option value="non_home_branch_officer">Non-Home Branch Officer</option>
              <option value="home_branch_officer">Home Branch Officer</option>
              <option value="bank_admin">Bank Administrator</option>
            </select>
          </div>

          {role === 'home_branch_officer' && (
            <div>
              <label htmlFor="role-branch" className="block text-xs font-medium text-[#172554] mb-1">
                Authorized Home Branch
              </label>
              <select
                id="role-branch"
                required
                value={homeBranchId}
                onChange={(e) => setHomeBranchId(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#172554]"
              >
                <option value="">Select Home Branch...</option>
                {branchChoices.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor="role-status" className="block text-xs font-medium text-[#172554] mb-1">
              Status
            </label>
            <select
              id="role-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as 'Active' | 'Revoked')}
              className="w-full min-h-[40px] px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#172554]"
            >
              <option value="Active">Active</option>
              <option value="Revoked">Revoked</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[42px] px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-sm font-medium cursor-pointer"
          >
            {busy ? 'Saving...' : 'Save Role Assignment'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-xl shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#172554]">Assigned Staff Accounts</h2>
            <span className="font-mono text-xs text-[#64748B] tabular-nums">{staffRoles.length}</span>
          </div>

          {staffRoles.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#64748B]">
              No explicit staff roles assigned yet. New accounts default to Non-Home Branch Officer.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
                    <th className="py-3 px-5">Officer</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Home Branch Scope</th>
                    <th className="py-3 px-5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] text-sm">
                  {staffRoles.map((sr) => (
                    <tr
                      key={sr.uid}
                      onClick={() => {
                        setUid(sr.uid);
                        setEmail(sr.email);
                        setDisplayName(sr.displayName);
                        setRole(sr.role);
                        setHomeBranchId(sr.homeBranchId || '');
                        setStatus(sr.status);
                      }}
                      className="hover:bg-[#F8FAFC] cursor-pointer"
                      title="Click to edit role assignment"
                    >
                      <td className="py-3.5 px-5">
                        <div className="font-medium text-[#172554]">{sr.displayName}</div>
                        <div className="text-xs text-[#64748B]">{sr.email}</div>
                        <div className="font-mono text-[10px] text-[#94A3B8]">{sr.uid}</div>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-medium text-[#172554]">
                        {ROLE_LABELS[sr.role]}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#64748B]">
                        {sr.homeBranchName || sr.homeBranchId || '—'}
                      </td>
                      <td className="py-3.5 px-5">
                        <span
                          className={`text-xs font-medium ${
                            sr.status === 'Active' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                          }`}
                        >
                          {sr.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
