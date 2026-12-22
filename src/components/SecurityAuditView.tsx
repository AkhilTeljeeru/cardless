import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { SecurityAuditEvent } from '../types/domain.ts';
import { StatusText } from './StatusText.tsx';

interface SecurityAuditViewProps {
  events: SecurityAuditEvent[];
  loading: boolean;
}

export const SecurityAuditView: React.FC<SecurityAuditViewProps> = ({ events, loading }) => {
  const [search, setSearch] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState('ALL');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((e) => {
      const matchOutcome = outcomeFilter === 'ALL' || e.outcome === outcomeFilter;
      const matchQuery =
        !q ||
        e.eventType.toLowerCase().includes(q) ||
        (e.transactionRef || '').toLowerCase().includes(q) ||
        e.reasonCode.toLowerCase().includes(q) ||
        e.detail.toLowerCase().includes(q);
      return matchOutcome && matchQuery;
    });
  }, [events, search, outcomeFilter]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Security Audit Log</h1>
        <p className="text-sm text-slate-600 mt-1">
          Immutable trail of withdrawal decisions, verification results, limit violations, and replay blocks
        </p>
      </div>

      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search event type, reason code, or transaction reference..."
            aria-label="Search audit events"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:border-[#0F4C81]"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
          {['ALL', 'SUCCESS', 'REJECTED', 'BLOCKED', 'INFO'].map((o) => (
            <button
              key={o}
              type="button"
              onClick={() => setOutcomeFilter(o)}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                outcomeFilter === o ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {o === 'ALL' ? 'All' : o}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading audit events...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No security audit events match the selected filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-left font-medium text-slate-500 border-b border-slate-200">
                  <th className="py-2.5 px-5">Timestamp</th>
                  <th className="py-2.5 px-4">Event Type</th>
                  <th className="py-2.5 px-4">Transaction Ref</th>
                  <th className="py-2.5 px-4">Reason Code</th>
                  <th className="py-2.5 px-4">Detail</th>
                  <th className="py-2.5 px-5">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((ev) => (
                  <tr key={ev.eventId} className="hover:bg-slate-50">
                    <td className="py-3 px-5 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                      {new Date(ev.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 font-mono font-medium text-slate-800 whitespace-nowrap">
                      {ev.eventType}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {ev.transactionRef || '—'}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {ev.reasonCode}
                    </td>
                    <td className="py-3 px-4 text-slate-600 max-w-sm">{ev.detail}</td>
                    <td className="py-3 px-5">
                      <StatusText status={ev.outcome} />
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
