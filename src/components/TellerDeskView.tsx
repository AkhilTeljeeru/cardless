import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Banknote,
  Building2,
  CheckCircle2,
  KeyRound,
  Landmark,
  Search,
  Send,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import {
  cardlessClient,
  type CardlessBank,
  type CardlessBranch,
  type CardlessWithdrawalView,
} from '../lib/cardlessClient.ts';
import { formatINR } from '../types/domain.ts';
import { ReceiptCard } from './ReceiptCard.tsx';

interface TellerDeskViewProps {
  banks: CardlessBank[];
  branches: CardlessBranch[];
  initialBranchId?: string;
  initialQrOrRef?: string;
  onRefresh: () => Promise<void>;
}

export const TellerDeskView: React.FC<TellerDeskViewProps> = ({
  banks,
  branches,
  initialBranchId = '',
  initialQrOrRef = '',
  onRefresh,
}) => {
  const [tellerBranchId, setTellerBranchId] = useState(initialBranchId);
  const [qrOrRef, setQrOrRef] = useState(initialQrOrRef);
  const [tellerRef, setTellerRef] = useState('Teller-Counter-1 (Demo)');

  const [activeRequest, setActiveRequest] = useState<CardlessWithdrawalView | null>(null);

  // Stage 7A: Photo ID inspection
  const [photoIdMethod, setPhotoIdMethod] = useState('Government Photo ID (Original Inspected)');
  const [idMatched, setIdMatched] = useState(true);
  const [collectorConfirmed, setCollectorConfirmed] = useState(true);
  const [idNote, setIdNote] = useState('');

  // Stage 7B: Mock OTP
  const [otpInput, setOtpInput] = useState('');
  const [demoOtpBanner, setDemoOtpBanner] = useState<string | null>(null);

  // Fault injection toggles for testing failure & reconciliation scenarios
  const [simulateAuthUnavailable, setSimulateAuthUnavailable] = useState(false);
  const [simulateCashHandoverFailure, setSimulateCashHandoverFailure] = useState(false);
  const [exceptionNote, setExceptionNote] = useState('');

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (initialBranchId) setTellerBranchId(initialBranchId);
  }, [initialBranchId]);

  useEffect(() => {
    if (initialQrOrRef) setQrOrRef(initialQrOrRef);
  }, [initialQrOrRef]);

  const activeBranches = useMemo(
    () => branches.filter((b) => b.status === 'Active' && b.branchRole !== 'Home'),
    [branches]
  );

  const selectedBranch = useMemo(
    () => branches.find((b) => b.branchId === tellerBranchId) || null,
    [branches, tellerBranchId]
  );

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    setDemoOtpBanner(null);
    try {
      const res = await cardlessClient.tellerLookup({
        qrOrReference: qrOrRef,
        tellerBranchId,
        tellerRef: tellerRef.trim() || undefined,
      });
      setActiveRequest(res.withdrawal);
      setInfoMsg(
        `Token validated (${res.withdrawal.tokenCheck.validationMethod}) for ${res.withdrawal.transactionRef}. Proceed to Photo ID and OTP verification.`
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Token lookup failed.');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyPhotoId = async () => {
    if (!activeRequest) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await cardlessClient.verifyPhotoId(activeRequest.requestId, {
        tellerBranchId,
        tellerRef,
        photoIdMethod,
        idMatched,
        collectorConfirmedAsHolder: collectorConfirmed,
        note: idNote,
      });
      setActiveRequest(res.withdrawal);
      if (res.withdrawal.identityCheck.photoIdOutcome === 'FAIL') {
        setErrorMsg(`Transaction stopped: ${res.withdrawal.failureReason || 'Photo ID failed.'}`);
      } else {
        setInfoMsg('Photo ID and account-holder confirmation recorded.');
      }
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Photo ID check failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendOtp = async () => {
    if (!activeRequest) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await cardlessClient.sendMockOtp(activeRequest.requestId, {
        tellerBranchId,
        tellerRef,
      });
      setActiveRequest(res.withdrawal);
      setDemoOtpBanner(res.simulatedOtpForDemoOnly);
      setInfoMsg(`${res.disclaimer} (${res.resendRemaining} resend(s) remaining).`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send mock OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!activeRequest) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await cardlessClient.verifyMockOtp(activeRequest.requestId, {
        tellerBranchId,
        otpCode: otpInput,
        tellerRef,
      });
      setActiveRequest(res.withdrawal);
      setDemoOtpBanner(null);
      setOtpInput('');
      setInfoMsg('Mock OTP verified. OTP hash cleared immediately.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'OTP verification failed.');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCash = async () => {
    if (!activeRequest) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await cardlessClient.confirmBranchCash(activeRequest.requestId, {
        tellerBranchId,
        tellerRef,
      });
      setActiveRequest(res.withdrawal);
      setInfoMsg('Simulated branch cash availability confirmed.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Insufficient branch cash.');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleAuthorize = async () => {
    if (!activeRequest) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await cardlessClient.authorizeWithdrawal(activeRequest.requestId, {
        tellerBranchId,
        tellerRef,
        idempotencyKey: `auth-${activeRequest.requestId}-1`,
        simulateAuthUnavailable,
      });
      setActiveRequest(res.withdrawal);
      setInfoMsg(
        `Authorized! Simulated debit ${res.withdrawal.ledgerDebit?.ledgerDebitId} posted. Confirm physical cash handover separately below.`
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Authorization failed.');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPayment = async () => {
    if (!activeRequest) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await cardlessClient.confirmCashPayment(activeRequest.requestId, {
        tellerBranchId,
        tellerRef,
        simulateCashHandoverFailure,
        exceptionNote: exceptionNote || 'Cash drawer handover interrupted after debit.',
      });
      setActiveRequest(res.withdrawal);
      if (res.withdrawal.status === 'Exception - Reconciliation Required') {
        setErrorMsg(
          'Marked as Exception - Reconciliation Required. No second debit was issued. Resolve in Transactions.'
        );
      } else {
        setInfoMsg('Cash payout confirmed (simulated) and digital receipt issued.');
      }
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to confirm cash payment.');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const canProceedToAuth = Boolean(
    activeRequest &&
      activeRequest.tokenCheck.tokenValidated &&
      activeRequest.identityCheck.photoIdVerified &&
      activeRequest.identityCheck.collectorConfirmedAsHolder &&
      activeRequest.identityCheck.otpVerified &&
      activeRequest.cashCheck.checked &&
      activeRequest.cashCheck.sufficient &&
      !['Authorized', 'Completed', 'Rejected', 'Cancelled', 'Expired', 'Exception - Reconciliation Required'].includes(
        activeRequest.status
      )
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <section className="bg-white border border-[#E2E8F0] rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-[11px] font-semibold tracking-[0.06em] uppercase text-[#2563EB]">
            Branch Employee Counter · Demonstration Teller Session
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[#172554]">
            Teller Verification &amp; Cash Payout Desk
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B]">
            Scan or paste a customer&apos;s QR payload (or manual reference), complete photo ID and
            mock OTP verification, confirm simulated branch cash, submit atomic bank authorization,
            and separately confirm cash handover. Amounts and branches are locked and cannot be edited.
          </p>
        </div>

        <div className="w-full lg:w-72 shrink-0">
          <label htmlFor="t-branch" className="block text-[11px] font-semibold text-[#64748B] mb-1">
            Teller Operating Branch
          </label>
          <select
            id="t-branch"
            value={tellerBranchId}
            onChange={(e) => {
              setTellerBranchId(e.target.value);
              setActiveRequest(null);
            }}
            className="w-full min-h-[40px] px-3 text-xs bg-white border border-[#E2E8F0] rounded-xl"
          >
            <option value="">Select operating branch...</option>
            {activeBranches.map((br) => {
              const bank = banks.find((b) => b.bankId === br.bankId);
              return (
                <option key={br.branchId} value={br.branchId}>
                  {br.branchName} ({br.branchCode}) · {bank?.tradeName || ''}
                </option>
              );
            })}
          </select>
          {selectedBranch && (
            <p className="text-[11px] font-mono text-[#64748B] mt-1">
              Simulated cash drawer: {formatINR(selectedBranch.availableCashBalance)}
            </p>
          )}
        </div>
      </section>

      {errorMsg && (
        <div
          role="alert"
          className="bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] rounded-xl px-4 py-3 text-xs flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {infoMsg && (
        <div
          role="status"
          className="bg-[#F0FDF4] border border-[#BBF7D0] text-[#166534] rounded-xl px-4 py-3 text-xs flex items-start gap-2.5"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{infoMsg}</span>
        </div>
      )}

      {/* Stage 6: Token Lookup */}
      <form
        onSubmit={(e) => void handleLookup(e)}
        className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-4"
      >
        <h2 className="text-sm font-bold text-[#172554] inline-flex items-center gap-2">
          <Search className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
          Stage 6 · Scan QR Payload or Enter Transaction Reference
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6">
            <label htmlFor="t-qr" className="block text-xs font-medium text-[#64748B] mb-1">
              QR JSON Payload or Manual Reference (e.g. SCX-...)
            </label>
            <input
              id="t-qr"
              type="text"
              required
              value={qrOrRef}
              onChange={(e) => setQrOrRef(e.target.value)}
              placeholder='Paste {"v":1,"ref":"SCX-...","tok":"..."} or SCX-...'
              className="w-full min-h-[42px] px-3 text-xs font-mono bg-white border border-[#E2E8F0] rounded-xl"
            />
          </div>
          <div className="md:col-span-3">
            <label htmlFor="t-actor" className="block text-xs font-medium text-[#64748B] mb-1">
              Teller ID Label (Demo)
            </label>
            <input
              id="t-actor"
              type="text"
              value={tellerRef}
              onChange={(e) => setTellerRef(e.target.value)}
              className="w-full min-h-[42px] px-3 text-xs bg-white border border-[#E2E8F0] rounded-xl"
            />
          </div>
          <div className="md:col-span-3 flex items-end">
            <button
              type="submit"
              disabled={busy || !tellerBranchId || !qrOrRef.trim()}
              className="w-full min-h-[42px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold disabled:opacity-45 cursor-pointer"
            >
              {busy ? 'Validating...' : 'Validate Token'}
            </button>
          </div>
        </div>
      </form>

      {/* Active Teller Processing Card */}
      {activeRequest && (
        <div className="space-y-5">
          {/* Locked Transaction Summary (Read-Only) */}
          <section className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#64748B]">
                  Read-Only Token Details (Amount &amp; Branch Locked)
                </p>
                <h3 className="text-lg font-mono font-bold text-[#172554] mt-0.5">
                  {activeRequest.transactionRef}
                </h3>
              </div>
              <span className="text-xs font-bold text-[#2563EB]">
                Status: {activeRequest.status}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2 border-t border-[#F1F5F9]">
              <div>
                <span className="text-[#64748B]">Account Holder</span>
                <p className="font-medium text-[#172554] mt-0.5">
                  {activeRequest.customerDisplayName}
                </p>
              </div>
              <div>
                <span className="text-[#64748B]">Masked Account</span>
                <p className="font-mono text-[#172554] mt-0.5">
                  {activeRequest.maskedAccountNumber}
                </p>
              </div>
              <div>
                <span className="text-[#64748B]">Locked Amount</span>
                <p className="font-mono font-bold text-[#172554] tabular-nums mt-0.5">
                  {formatINR(activeRequest.requestedAmount)}
                </p>
              </div>
              <div>
                <span className="text-[#64748B]">Collecting Branch</span>
                <p className="font-medium text-[#172554] mt-0.5">
                  {activeRequest.visitingBranchCode} · Expires{' '}
                  {new Date(activeRequest.tokenExpiresAt).toLocaleTimeString()}
                </p>
              </div>
            </div>
          </section>

          {/* Stage 7: Photo ID + Mock OTP */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* 7A Photo ID */}
            <section className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#172554] inline-flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                  Stage 7A · Photo ID &amp; Collector Check
                </h3>
                <span
                  className={`font-mono font-bold ${
                    activeRequest.identityCheck.photoIdOutcome === 'PASS'
                      ? 'text-[#16A34A]'
                      : activeRequest.identityCheck.photoIdOutcome === 'FAIL'
                      ? 'text-[#DC2626]'
                      : 'text-[#64748B]'
                  }`}
                >
                  {activeRequest.identityCheck.photoIdOutcome}
                </span>
              </div>

              <p className="text-[#64748B]">
                OTP alone does not confirm identity. Inspect original bank-approved photo ID and
                confirm the person collecting cash is the account holder.
              </p>

              <select
                value={photoIdMethod}
                onChange={(e) => setPhotoIdMethod(e.target.value)}
                disabled={activeRequest.identityCheck.photoIdOutcome !== 'PENDING'}
                className="w-full min-h-[38px] px-3 bg-white border border-[#E2E8F0] rounded-xl"
              >
                <option>Government Photo ID (Original Inspected)</option>
                <option>Passport (Original Inspected)</option>
                <option>Bank-Issued Photo ID</option>
              </select>

              <label className="flex items-center gap-2 text-[#172554]">
                <input
                  type="checkbox"
                  checked={idMatched}
                  onChange={(e) => setIdMatched(e.target.checked)}
                />
                Photo ID matches account holder record
              </label>

              <label className="flex items-center gap-2 text-[#172554]">
                <input
                  type="checkbox"
                  checked={collectorConfirmed}
                  onChange={(e) => setCollectorConfirmed(e.target.checked)}
                />
                Person collecting cash is confirmed as the account holder
              </label>

              <input
                type="text"
                value={idNote}
                onChange={(e) => setIdNote(e.target.value)}
                placeholder="Optional inspection note (do not enter ID numbers)..."
                className="w-full min-h-[38px] px-3 bg-white border border-[#E2E8F0] rounded-xl"
              />

              <button
                type="button"
                disabled={
                  busy ||
                  activeRequest.identityCheck.photoIdOutcome === 'PASS' ||
                  ['Rejected', 'Completed', 'Authorized', 'Cancelled', 'Expired'].includes(
                    activeRequest.status
                  )
                }
                onClick={() => void handleVerifyPhotoId()}
                className="w-full min-h-[40px] rounded-xl bg-[#172554] hover:bg-[#1E3A8A] text-white font-semibold disabled:opacity-45 cursor-pointer"
              >
                Record Photo ID Verification Result
              </button>
            </section>

            {/* 7B Mock OTP */}
            <section className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#172554] inline-flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                  Stage 7B · Mock OTP Verification
                </h3>
                <span
                  className={`font-mono font-bold ${
                    activeRequest.identityCheck.otpOutcome === 'VERIFIED'
                      ? 'text-[#16A34A]'
                      : activeRequest.identityCheck.otpOutcome === 'LOCKED' ||
                        activeRequest.identityCheck.otpOutcome === 'FAILED'
                      ? 'text-[#DC2626]'
                      : 'text-[#64748B]'
                  }`}
                >
                  {activeRequest.identityCheck.otpOutcome}
                </span>
              </div>

              <p className="text-[#64748B]">
                Mock adapter only (no SMS sent). OTP is hashed with scrypt, time-limited, and never
                stored in plaintext or logs. Attempts used:{' '}
                <span className="font-mono font-semibold text-[#172554]">
                  {activeRequest.identityCheck.otpAttemptsUsed} /{' '}
                  {activeRequest.identityCheck.otpMaxAttempts}
                </span>
              </p>

              <button
                type="button"
                disabled={
                  busy ||
                  activeRequest.identityCheck.otpVerified ||
                  activeRequest.identityCheck.otpOutcome === 'LOCKED' ||
                  ['Rejected', 'Completed', 'Authorized', 'Cancelled', 'Expired'].includes(
                    activeRequest.status
                  )
                }
                onClick={() => void handleSendOtp()}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#2563EB] font-semibold disabled:opacity-45 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                {activeRequest.identityCheck.otpSent ? 'Resend Mock OTP' : 'Send Mock OTP'}
              </button>

              {demoOtpBanner && (
                <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-3 text-[#92400E] flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    Simulated POC OTP (Demo Only):
                  </span>
                  <span className="font-mono font-bold text-sm tracking-widest">{demoOtpBanner}</span>
                </div>
              )}

              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={6}
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="Enter 6-digit OTP"
                  className="flex-1 min-h-[40px] px-3 font-mono tracking-widest bg-white border border-[#E2E8F0] rounded-xl"
                />
                <button
                  type="button"
                  disabled={
                    busy ||
                    otpInput.length !== 6 ||
                    !activeRequest.identityCheck.otpSent ||
                    activeRequest.identityCheck.otpVerified
                  }
                  onClick={() => void handleVerifyOtp()}
                  className="min-h-[40px] px-4 rounded-xl bg-[#172554] hover:bg-[#1E3A8A] text-white font-semibold disabled:opacity-45 cursor-pointer"
                >
                  Verify OTP
                </button>
              </div>
            </section>
          </div>

          {/* Stages 8, 9 & 10 */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Stage 8: Cash Check */}
            <section className="bg-white border border-[#E2E8F0] rounded-2xl p-5 flex flex-col gap-3 text-xs">
              <h3 className="text-sm font-bold text-[#172554] inline-flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                Stage 8 · Branch Cash Check
              </h3>
              <p className="text-[#64748B]">
                Checks simulated branch drawer cash availability. Preliminary check is re-verified
                at authorization.
              </p>
              {activeRequest.cashCheck.checked && (
                <p
                  className={`font-medium flex items-start gap-1.5 ${
                    activeRequest.cashCheck.sufficient ? 'text-[#16A34A]' : 'text-[#DC2626]'
                  }`}
                >
                  {activeRequest.cashCheck.sufficient ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <XCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <span>{activeRequest.cashCheck.note}</span>
                </p>
              )}
              <button
                type="button"
                disabled={
                  busy ||
                  ['Rejected', 'Completed', 'Authorized', 'Cancelled', 'Expired'].includes(
                    activeRequest.status
                  )
                }
                onClick={() => void handleConfirmCash()}
                className="mt-auto w-full min-h-[40px] rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#172554] font-semibold disabled:opacity-45 cursor-pointer"
              >
                Confirm Simulated Cash Available
              </button>
            </section>

            {/* Stage 9: Final Atomic Authorization & Debit */}
            <section className="bg-white border border-[#E2E8F0] rounded-2xl p-5 flex flex-col gap-3 text-xs">
              <h3 className="text-sm font-bold text-[#172554] inline-flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                Stage 9 · Bank Auth &amp; Debit
              </h3>
              <p className="text-[#64748B]">
                Atomically consumes single-use token and posts simulated ledger debit separately
                from physical cash payout.
              </p>
              <label className="inline-flex items-center gap-2 text-[#64748B]">
                <input
                  type="checkbox"
                  checked={simulateAuthUnavailable}
                  onChange={(e) => setSimulateAuthUnavailable(e.target.checked)}
                />
                Test outage (503 safe fail, no debit)
              </label>
              {activeRequest.ledgerDebit && (
                <p className="font-mono text-[11px] text-[#16A34A]">
                  Debit posted: {activeRequest.ledgerDebit.ledgerDebitId} (
                  {formatINR(activeRequest.ledgerDebit.totalDebit)})
                </p>
              )}
              <button
                type="button"
                disabled={busy || !canProceedToAuth}
                onClick={() => void handleAuthorize()}
                className="mt-auto w-full min-h-[40px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold disabled:opacity-45 cursor-pointer"
              >
                Authorize &amp; Post Debit (Simulated)
              </button>
            </section>

            {/* Stage 10: Cash Payment Confirmation */}
            <section className="bg-white border border-[#E2E8F0] rounded-2xl p-5 flex flex-col gap-3 text-xs">
              <h3 className="text-sm font-bold text-[#172554] inline-flex items-center gap-2">
                <Banknote className="w-4 h-4 text-[#16A34A]" aria-hidden="true" />
                Stage 10 · Confirm Cash Paid
              </h3>
              <p className="text-[#64748B]">
                A posted debit is not proof cash was handed over. Confirm payout only after handing
                cash to the customer.
              </p>
              <label className="inline-flex items-center gap-2 text-[#64748B]">
                <input
                  type="checkbox"
                  checked={simulateCashHandoverFailure}
                  onChange={(e) => setSimulateCashHandoverFailure(e.target.checked)}
                />
                Test handover failure (exception)
              </label>
              {simulateCashHandoverFailure && (
                <input
                  type="text"
                  value={exceptionNote}
                  onChange={(e) => setExceptionNote(e.target.value)}
                  placeholder="Exception reason..."
                  className="w-full min-h-[34px] px-2.5 bg-white border border-[#E2E8F0] rounded-lg"
                />
              )}
              <button
                type="button"
                disabled={busy || activeRequest.status !== 'Authorized'}
                onClick={() => void handleConfirmPayment()}
                className="mt-auto w-full min-h-[40px] rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-semibold disabled:opacity-45 cursor-pointer"
              >
                Confirm Cash Handover (Simulated)
              </button>
            </section>
          </div>

          {activeRequest.receipt && <ReceiptCard receipt={activeRequest.receipt} />}
        </div>
      )}

      {activeBranches.length === 0 && (
        <section className="bg-white border border-[#E2E8F0] rounded-2xl p-10 text-center space-y-2">
          <Landmark className="w-8 h-8 text-[#94A3B8] mx-auto" aria-hidden="true" />
          <p className="text-sm font-semibold text-[#172554]">No Participating Collecting Branches</p>
          <p className="text-xs text-[#64748B]">
            Add a Visiting or Both branch under Bank &amp; Policy (or load Demo Fixtures from the
            top bar) to operate the teller desk.
          </p>
        </section>
      )}
    </div>
  );
};
