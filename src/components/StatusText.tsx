import React from 'react';
import { CheckCircle2, Clock, AlertCircle, XCircle, Ban, FileEdit, ShieldAlert } from 'lucide-react';

interface StatusTextProps {
  status: string;
}

export const StatusText: React.FC<StatusTextProps> = ({ status }) => {
  const normalized = status.toUpperCase();
  let colorClass = 'text-[#64748B]';
  let Icon = Clock;

  if (
    normalized === 'APPROVED' ||
    normalized === 'REDEEMED' ||
    normalized === 'VERIFIED' ||
    normalized === 'PASS' ||
    normalized === 'ACTIVE' ||
    normalized === 'SUCCESS' ||
    normalized === 'AUTHORIZED' ||
    normalized === 'HOME-BRANCH APPROVED' ||
    normalized === 'WITHDRAWAL AUTHORIZED' ||
    normalized === 'COMPLETED' ||
    normalized === 'SIMULATION_VERIFIED' ||
    normalized === 'LIVE' ||
    normalized === 'GRANTED' ||
    normalized === 'DETECTED' ||
    normalized.startsWith('PLAYING')
  ) {
    colorClass = 'text-[#16A34A]';
    Icon = CheckCircle2;
  } else if (
    normalized === 'REJECTED' ||
    normalized === 'FAIL' ||
    normalized === 'BLOCKED' ||
    normalized === 'REVOKED' ||
    normalized === 'INELIGIBLE' ||
    normalized === 'DENIED' ||
    normalized === 'HOME-BRANCH REJECTED' ||
    normalized === 'HOME-BRANCH VALIDATION FAILED' ||
    normalized === 'WITHDRAWAL REJECTED' ||
    normalized === 'VERIFICATION_FAILED' ||
    normalized === 'FACE_NOT_DETECTED' ||
    normalized === 'NOT_DETECTED' ||
    normalized === 'NOT DETECTED' ||
    normalized === 'MULTIPLE_FACES_DETECTED' ||
    normalized === 'MULTIPLE_FACES' ||
    normalized === 'MULTIPLE FACES' ||
    normalized === 'DISCONNECTED' ||
    normalized === 'ERROR' ||
    normalized === 'EXPIRED' ||
    normalized === 'CANCELLED'
  ) {
    colorClass = 'text-[#DC2626]';
    Icon = XCircle;
  } else if (
    normalized === 'SUSPENDED' ||
    normalized === 'DISABLED' ||
    normalized === 'UNAVAILABLE' ||
    normalized === 'OFFLINE' ||
    normalized === 'INACTIVE' ||
    normalized === 'STOPPED' ||
    normalized === 'UNSUPPORTED' ||
    normalized === 'NOT_CHECKED' ||
    normalized === 'NOT CHECKED' ||
    normalized === 'UNVERIFIED' ||
    normalized === 'NONE'
  ) {
    colorClass = 'text-[#64748B]';
    Icon = Ban;
  } else if (
    normalized === 'UNDER REVIEW' ||
    normalized === 'SUBMITTED' ||
    normalized === 'ADDITIONAL INFORMATION REQUIRED' ||
    normalized === 'ADDITIONAL INFO NEEDED' ||
    normalized === 'PENDING_AUTHORIZATION' ||
    normalized === 'PENDING HOME-BRANCH APPROVAL' ||
    normalized === 'FINAL TRANSACTION AUTHORIZATION PENDING' ||
    normalized === 'NOT_CONFIGURED' ||
    normalized === 'NOT CONFIGURED' ||
    normalized === 'POLLING' ||
    normalized === 'FACE_DETECTED_PENDING_MATCH' ||
    normalized === 'PROMPT'
  ) {
    colorClass = 'text-[#D97706]';
    Icon = AlertCircle;
  } else if (
    normalized === 'IDENTITY VERIFICATION PENDING' ||
    normalized === 'HOME-BRANCH VALIDATION PENDING' ||
    normalized === 'CONNECTING' ||
    normalized === 'INITIALIZING'
  ) {
    colorClass = 'text-[#2563EB]';
    Icon = ShieldAlert;
  } else if (normalized === 'DRAFT') {
    colorClass = 'text-[#64748B]';
    Icon = FileEdit;
  }

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${colorClass}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{status}</span>
    </span>
  );
};
