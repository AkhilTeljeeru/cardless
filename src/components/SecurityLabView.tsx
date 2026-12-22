import React, { useState } from 'react';
import { Play, CheckCircle2, XCircle } from 'lucide-react';
import type { SecurityLabCheckResult } from '../types/domain.ts';

export const SecurityLabView: React.FC = () => {
  const [results, setResults] = useState<SecurityLabCheckResult[]>([]);
  const [lastRunAt, setLastRunAt] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const runSuite = async () => {
    setRunning(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/v1/security-lab/run', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Security lab suite failed to execute.');
      setResults(data.results || []);
      setLastRunAt(data.executedAt || new Date().toISOString());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach security lab API.');
    } finally {
      setRunning(false);
    }
  };

  const passedCount = results.filter((r) => r.passed).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Security Lab</h1>
          <p className="text-sm text-slate-600 mt-1">
            Live verification of token signing, replay blocking, daily limit enforcement, onboarding guardrails, and tenant isolation
          </p>
        </div>
        <button
          type="button"
          disabled={running}
          onClick={runSuite}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3A63] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
        >
          <Play className="w-4 h-4" aria-hidden="true" />
          {running ? 'Running Suite...' : 'Run Automated Tests'}
        </button>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-md px-4 py-3 text-sm" role="alert">
          {errorMsg}
        </div>
      )}

      {results.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="font-medium text-slate-900 tabular-nums">
            Actual executed results: {passedCount} of {results.length} passed
          </span>
          <span className="text-xs font-mono text-slate-500">
            Executed {lastRunAt ? new Date(lastRunAt).toLocaleString() : '—'}
          </span>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {results.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700">No test run executed yet in this session</p>
            <p className="text-xs text-slate-500 mt-1">
              Click "Run Automated Tests" to execute real checks against the Express backend validation and authorization engine.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-left font-medium text-slate-500 border-b border-slate-200">
                  <th className="py-2.5 px-5">Test ID</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">Control Under Test</th>
                  <th className="py-2.5 px-4">Expected</th>
                  <th className="py-2.5 px-4">Actual</th>
                  <th className="py-2.5 px-5">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {results.map((r) => (
                  <tr key={r.testId} className="hover:bg-slate-50">
                    <td className="py-3 px-5 font-mono text-slate-800 whitespace-nowrap">{r.testId}</td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{r.category}</td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{r.title}</p>
                      <p className="text-slate-500 mt-0.5">{r.evidence}</p>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600">{r.expected}</td>
                    <td className="py-3 px-4 font-mono text-slate-800">{r.actual}</td>
                    <td className="py-3 px-5 whitespace-nowrap">
                      {r.passed ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          PASS
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-medium text-red-700">
                          <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          FAIL
                        </span>
                      )}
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
