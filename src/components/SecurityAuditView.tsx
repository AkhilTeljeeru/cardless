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
        <h1 className="text-2xl font-semibold tracking-tight text-[#172554]">Security Audit Log</h1>
        <p className="text-sm text-[#64748B] mt-1">
          Immutable trail of withdrawal decisions, verification results, limit violations, and replay blocks
        </p>
      </div>

      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search event type, reason code, or transaction reference..."
            aria-label="Search audit events"
            className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-white border border-[#E2E8F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-white border border-[#E2E8F0] rounded-lg overflow-x-auto">
          {['ALL', 'SUCCESS', 'REJECTED', 'BLOCKED', 'INFO'].map((o) => (
            <button
              key={o}
              type="button"
              onClick={() => setOutcomeFilter(o)}
              className={`min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                outcomeFilter === o ? 'bg-[#EFF6FF] text-[#2563EB]' : 'text-[#64748B] hover:text-[#172554]'
              }`}
            >
              {o === 'ALL' ? 'All' : o}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden shadow-xs">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#64748B]">Loading audit events...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#64748B]">
            No security audit events match the selected filter.
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-[#F8FAFC] text-left font-medium uppercase tracking-wider text-[11px] text-[#64748B] border-b border-[#E2E8F0]">
                    <th className="py-3 px-5">Timestamp</th>
                    <th className="py-3 px-4">Event Type</th>
                    <th className="py-3 px-4">Transaction Ref</th>
                    <th className="py-3 px-4">Reason Code</th>
                    <th className="py-3 px-4">Detail</th>
                    <th className="py-3 px-5">Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {filtered.map((ev) => (
                    <tr key={ev.eventId} className="hover:bg-[#F8FAFC]">
                      <td className="py-3.5 px-5 font-mono text-[#64748B] whitespace-nowrap tabular-nums">
                        {new Date(ev.createdAt).toLocaleString()}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-medium text-[#172554] whitespace-nowrap">
                        {ev.eventType}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[#64748B] whitespace-nowrap">
                        {ev.transactionRef || '—'}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[#64748B] whitespace-nowrap">
                        {ev.reasonCode}
                      </td>
                      <td className="py-3.5 px-4 text-[#64748B] max-w-sm">{ev.detail}</td>
                      <td className="py-3.5 px-5">
                        <StatusText status={ev.outcome} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-[#E2E8F0]">
              {filtered.map((ev) => (
                <div key={ev.eventId} className="p-4 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-medium text-[#172554]">{ev.eventType}</span>
                    <StatusText status={ev.outcome} />
                  </div>
                  <div className="text-[#64748B]">{ev.detail}</div>
                  <div className="flex items-center justify-between font-mono text-[11px] text-[#94A3B8]">
                    <span>{ev.reasonCode}</span>
                    <span>{new Date(ev.createdAt).toLocaleTimeString()}</span>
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
