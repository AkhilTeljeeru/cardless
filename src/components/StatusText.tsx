import React from 'react';
import { CheckCircle2, Clock, AlertCircle, XCircle, Ban, FileEdit } from 'lucide-react';

interface StatusTextProps {
  status: string;
}

export const StatusText: React.FC<StatusTextProps> = ({ status }) => {
  const normalized = status.toUpperCase();
  let colorClass = 'text-slate-700';
  let Icon = Clock;

  if (
    normalized === 'APPROVED' ||
    normalized === 'REDEEMED' ||
    normalized === 'VERIFIED' ||
    normalized === 'PASS' ||
    normalized === 'ACTIVE' ||
    normalized === 'SUCCESS' ||
    normalized === 'AUTHORIZED'
  ) {
    colorClass = 'text-emerald-700';
    Icon = CheckCircle2;
  } else if (
    normalized === 'REJECTED' ||
    normalized === 'FAIL' ||
    normalized === 'BLOCKED' ||
    normalized === 'REVOKED' ||
    normalized === 'INELIGIBLE' ||
    normalized === 'DENIED'
  ) {
    colorClass = 'text-red-700';
    Icon = XCircle;
  } else if (
    normalized === 'SUSPENDED' ||
    normalized === 'DISABLED' ||
    normalized === 'UNAVAILABLE'
  ) {
    colorClass = 'text-slate-600';
    Icon = Ban;
  } else if (
    normalized === 'UNDER REVIEW' ||
    normalized === 'SUBMITTED' ||
    normalized === 'ADDITIONAL INFORMATION REQUIRED' ||
    normalized === 'ADDITIONAL INFO NEEDED' ||
    normalized === 'PENDING_AUTHORIZATION'
  ) {
    colorClass = 'text-amber-700';
    Icon = AlertCircle;
  } else if (normalized === 'DRAFT') {
    colorClass = 'text-slate-600';
    Icon = FileEdit;
  }

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${colorClass}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{status}</span>
    </span>
  );
};
