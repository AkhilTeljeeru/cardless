import React, { useState } from 'react';
import { CheckCircle2, FlaskConical, Play, ShieldAlert, XCircle } from 'lucide-react';
import { pocClient, type PocTestRunRecord } from '../lib/pocClient.ts';

interface PocTestLabViewProps {
  latestRun: PocTestRunRecord | null;
  onRefresh: () => Promise<void>;
}

const RBAC_MATRIX = [
  {
    role: 'Visiting Branch Officer',
    permissions: 'Initiate requests (Stage 1), capture face verification frame (Stage 2), run home-branch check & risk checks (Stages 3–4), confirm Stage 6 cash disbursement after approval.',
    restrictions: 'Cannot approve/reject requests, cannot access other banks, cannot modify withdrawal policy limits.',
  },
  {
    role: 'Home Branch Officer',
    permissions: 'Review submitted requests strictly for assigned Home Branch, approve or reject with mandatory reason (Stage 5).',
    restrictions: 'Cannot initiate visiting requests for self-approval, cannot access other branches’ queues.',
  },
  {
    role: 'Bank Administrator',
    permissions: 'Register bank branches, configure per-bank daily & per-transaction withdrawal policies, suspend/activate branches, manage staff role assignments.',
    restrictions: 'Cannot override failed identity verification or bypass dual-control approval rules.',
  },
  {
    role: 'Compliance / Security Auditor',
    permissions: 'Read-only access to append-only audit trail, decision timestamps, failure logs, and policy change history.',
    restrictions: 'No mutation rights on transactions, policies, or approvals.',
  },
];

export const PocTestLabView: React.FC<PocTestLabViewProps> = ({ latestRun, onRefresh }) => {
  const [running, setRunning] = useState(false);
  const [currentRun, setCurrentRun] = useState<PocTestRunRecord | null>(latestRun);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const displayedRun = currentRun || latestRun;

  const handleRunSuite = async () => {
    setRunning(true);
    setErrorMsg(null);
    try {
      const { run } = await pocClient.runTestSuite();
      setCurrentRun(run);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to execute POC test suite.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#172554]">
            POC Test Environment (7 Scenarios)
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Executes all 7 required cross-branch withdrawal test scenarios inside an isolated server sandbox without polluting your active prototype records. Records real outcomes, error messages, and timestamps — never fabricated biometric accuracy/FAR/FRR metrics.
          </p>
        </div>
        <button
          type="button"
          disabled={running}
          onClick={handleRunSuite}
          className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium disabled:opacity-50 cursor-pointer shrink-0"
        >
          <Play className="w-4 h-4" />
          {running ? 'Running 7 Scenarios...' : 'Run 7 POC Scenarios'}
        </button>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] rounded-xl px-4 py-3 text-sm"
        >
          {errorMsg}
        </div>
      )}

      {displayedRun ? (
        <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#172554] tabular-nums">
              Actual Executed Results: {displayedRun.passedCount} / {displayedRun.totalCount} Passed
            </span>
            <span className="font-mono text-[#64748B]">
              Run ID: {displayedRun.runId} · {new Date(displayedRun.executedAt).toLocaleString()}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] uppercase tracking-wider text-[#64748B]">
                  <th className="py-3 px-4">#</th>
                  <th className="py-3 px-4">Scenario</th>
                  <th className="py-3 px-4">Expected</th>
                  <th className="py-3 px-4">Actual / Message</th>
                  <th className="py-3 px-4">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {displayedRun.results.map((r) => (
                  <tr key={r.testId} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 px-4 font-mono text-[#64748B] whitespace-nowrap">
                      {r.testId}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-[#172554]">{r.title}</p>
                      <p className="text-[#64748B] mt-0.5">{r.detail}</p>
                    </td>
                    <td className="py-3 px-4 font-mono text-[#64748B]">{r.expected}</td>
                    <td className="py-3 px-4">
                      <p className="font-mono font-medium text-[#172554]">{r.actual}</p>
                      {r.errorMessage && (
                        <p className="text-[11px] text-[#64748B] mt-0.5 max-w-sm">
                          {r.errorMessage}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {r.passed ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-[#16A34A]">
                          <CheckCircle2 className="w-4 h-4" /> PASS
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-semibold text-[#DC2626]">
                          <XCircle className="w-4 h-4" /> FAIL
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-dashed border-[#CBD5E1] rounded-xl p-12 text-center space-y-2">
          <FlaskConical className="w-8 h-8 text-[#94A3B8] mx-auto" />
          <p className="text-sm font-semibold text-[#172554]">No POC test run executed yet</p>
          <p className="text-xs text-[#64748B] max-w-md mx-auto">
            Click “Run 7 POC Scenarios” above to verify success flow, unknown customer rejection, identity failure blocking, configurable limit failure, home-branch rejection, duplicate blocking, and fail-closed outage handling.
          </p>
        </div>
      )}

      {/* Future Bank Authentication & RBAC Documentation */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-[#2563EB]" />
          <div>
            <h2 className="text-sm font-semibold text-[#172554]">
              Future Bank Integration: Role-Based Permissions Matrix
            </h2>
            <p className="text-xs text-[#64748B]">
              Authentication is intentionally decoupled from this POC workflow so it remains demonstrable without login blockers. Modular backend auth (`server/authStore.ts` &amp; `/api/auth/*`) remains preserved for future institutional SSO / OIDC integration.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] uppercase tracking-wider text-[#64748B]">
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Required Permissions</th>
                <th className="py-3 px-4">Mandatory Restrictions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {RBAC_MATRIX.map((row) => (
                <tr key={row.role}>
                  <td className="py-3 px-4 font-semibold text-[#172554] whitespace-nowrap">
                    {row.role}
                  </td>
                  <td className="py-3 px-4 text-[#172554]">{row.permissions}</td>
                  <td className="py-3 px-4 text-[#64748B]">{row.restrictions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
