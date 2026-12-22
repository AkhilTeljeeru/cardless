import React, { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, CheckCircle2, AlertTriangle, ShieldAlert, ArrowRight, RotateCcw } from 'lucide-react';
import {
  PROTOTYPE_DAILY_LIMIT_INR,
  formatINR,
  generateSafeId,
  type WithdrawalTransaction,
} from '../types/domain.ts';
import { SYNTHETIC_BRANCHES, SYNTHETIC_CUSTOMERS } from '../lib/syntheticData.ts';
import {
  appendSecurityAuditEvent,
  createWithdrawalTransaction,
  updateWithdrawalTransaction,
} from '../lib/firestoreRepo.ts';
import { StatusText } from './StatusText.tsx';

interface WithdrawalWorkflowViewProps {
  userUid: string | null;
  userEmail: string | null;
  existingTransactions: WithdrawalTransaction[];
  onTransactionChanged: () => Promise<void>;
  onRequireAuth: () => void;
}

type Stage = 1 | 2 | 3 | 4 | 5;

export const WithdrawalWorkflowView: React.FC<WithdrawalWorkflowViewProps> = ({
  userUid,
  userEmail,
  existingTransactions,
  onTransactionChanged,
  onRequireAuth,
}) => {
  const [stage, setStage] = useState<Stage>(1);
  const [selectedBranchId, setSelectedBranchId] = useState('br-blr-ind');
  const [selectedCustomerId, setSelectedCustomerId] = useState('cust-1001');
  const [amountInput, setAmountInput] = useState('10000');
  const [mockScenario, setMockScenario] = useState('ALL_PASS');
  const [simulateTimeout, setSimulateTimeout] = useState(false);

  const [activeTxn, setActiveTxn] = useState<WithdrawalTransaction | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [tokenExpiresAt, setTokenExpiresAt] = useState<string | null>(null);
  const [securityChecks, setSecurityChecks] = useState<Record<string, string> | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Camera preview state (optional hardware preview; never claimed as real biometric inference)
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const customer = SYNTHETIC_CUSTOMERS.find((c) => c.id === selectedCustomerId)!;
  const branch = SYNTHETIC_BRANCHES.find((b) => b.id === selectedBranchId)!;
  const homeBranch = SYNTHETIC_BRANCHES.find((b) => b.id === customer.homeBranchId);

  const priorRedemptionsToday = existingTransactions
    .filter((t) => t.customerId === customer.id && t.status === 'REDEEMED')
    .reduce((sum, t) => sum + t.amount, 0);

  useEffect(() => {
    return () => {
      if (videoRef.current?.srcObject) {
        const tracks = (videoRef.current.srcObject as MediaStream).getTracks();
        tracks.forEach((t) => t.stop());
      }
    };
  }, []);

  const toggleCamera = async () => {
    setCameraError(null);
    if (cameraActive && videoRef.current?.srcObject) {
      const tracks = (videoRef.current.srcObject as MediaStream).getTracks();
      tracks.forEach((t) => t.stop());
      videoRef.current.srcObject = null;
      setCameraActive(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setCameraActive(true);
    } catch {
      setCameraError('Camera unavailable or permission denied. You may continue using the clearly labelled mock adapter.');
    }
  };

  const resetWorkflow = () => {
    setStage(1);
    setActiveTxn(null);
    setAuthToken(null);
    setTokenExpiresAt(null);
    setSecurityChecks(null);
    setErrorMsg(null);
    setNoticeMsg(null);
  };

  // Step 1: Initiate Withdrawal Request at Non-Home Branch
  const handleInitiate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!userUid || !userEmail) {
      onRequireAuth();
      return;
    }
    const amt = Number(amountInput);
    if (!Number.isFinite(amt) || amt <= 0) {
      setErrorMsg('Enter a valid withdrawal amount greater than ₹0.');
      return;
    }
    if (amt > PROTOTYPE_DAILY_LIMIT_INR) {
      setErrorMsg(`Requested amount exceeds the prototype daily limit of ${formatINR(PROTOTYPE_DAILY_LIMIT_INR)}.`);
      return;
    }
    if (selectedBranchId === customer.homeBranchId) {
      setErrorMsg('Select a non-home branch different from the customer registered home branch.');
      return;
    }
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const txId = generateSafeId('txn');
      const txRef = `SCX-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${txId.slice(-5).toUpperCase()}`;
      const newTxn: WithdrawalTransaction = {
        transactionId: txId,
        transactionRef: txRef,
        ownerUid: userUid,
        operatorEmail: userEmail,
        customerId: customer.id,
        customerRef: customer.customerRef,
        customerName: customer.fullName,
        homeBranchId: customer.homeBranchId,
        branchId: branch.id,
        branchName: branch.name,
        amount: amt,
        status: 'PENDING_VERIFICATION',
        verificationMode: 'SIMULATED_MOCK',
        faceResult: 'PENDING',
        livenessResult: 'PENDING',
        biometricResult: 'PENDING',
        homeBranchResult: 'PENDING',
        createdAt: now,
        updatedAt: now,
      };
      await createWithdrawalTransaction(newTxn);
      await appendSecurityAuditEvent({
        eventType: 'WITHDRAWAL_REQUEST_CREATED',
        transactionRef: txRef,
        branchId: branch.id,
        outcome: 'INFO',
        reasonCode: 'INITIATED',
        detail: `Initiated cardless request for ${customer.customerRef} (${formatINR(amt)}) at ${branch.branchCode}.`,
      });
      setActiveTxn(newTxn);
      setStage(2);
      await onTransactionChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create withdrawal request.');
    } finally {
      setBusy(false);
    }
  };

  // Step 2: Combined Live Face, Liveness & Additional Biometric Verification (SIMULATED_MOCK)
  const handleRunVerification = async () => {
    if (!activeTxn) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await fetch('/api/v1/verification/mock-evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: activeTxn.customerId,
          branchId: activeTxn.branchId,
          simulateScenario: mockScenario,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Verification service error.');

      const passed = data.overallResult === 'PASS';
      await updateWithdrawalTransaction(activeTxn.transactionId, {
        faceResult: data.faceResult,
        livenessResult: data.livenessResult,
        biometricResult: data.biometricResult,
        status: passed ? 'VERIFIED' : 'REJECTED',
        ...(passed ? {} : { rejectionReason: data.reasonCode }),
      });
      await appendSecurityAuditEvent({
        eventType: passed ? 'IDENTITY_VERIFICATION_PASSED' : 'IDENTITY_VERIFICATION_REJECTED',
        transactionRef: activeTxn.transactionRef,
        branchId: activeTxn.branchId,
        outcome: passed ? 'SUCCESS' : 'REJECTED',
        reasonCode: data.reasonCode,
        detail: `Simulated adapter: face=${data.faceResult}, liveness=${data.livenessResult}, biometric=${data.biometricResult}.`,
      });
      setActiveTxn({
        ...activeTxn,
        faceResult: data.faceResult,
        livenessResult: data.livenessResult,
        biometricResult: data.biometricResult,
        status: passed ? 'VERIFIED' : 'REJECTED',
        rejectionReason: passed ? undefined : data.reasonCode,
      });
      await onTransactionChanged();
      if (passed) {
        setStage(3);
      } else {
        setStage(5);
        setErrorMsg(`Identity verification failed (${data.reasonCode}). Withdrawal rejected.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification request failed.');
    } finally {
      setBusy(false);
    }
  };

  // Step 3: Real-Time Home-Branch Identity Check
  const handleHomeBranchCheck = async () => {
    if (!activeTxn) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await fetch('/api/v1/home-branch/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: activeTxn.customerId,
          requestingBranchId: activeTxn.branchId,
          simulateTimeout,
        }),
      });
      const data = await res.json();
      const verified = res.ok && data.homeBranchResult === 'VERIFIED';

      await updateWithdrawalTransaction(activeTxn.transactionId, {
        homeBranchResult: data.homeBranchResult || 'UNAVAILABLE',
        status: verified ? 'HOME_BRANCH_CHECKED' : 'REJECTED',
        ...(verified ? {} : { rejectionReason: data.reasonCode || 'HOME_BRANCH_FAILED' }),
      });
      await appendSecurityAuditEvent({
        eventType: verified ? 'HOME_BRANCH_CHECK_PASSED' : 'HOME_BRANCH_CHECK_FAILED',
        transactionRef: activeTxn.transactionRef,
        branchId: activeTxn.branchId,
        outcome: verified ? 'SUCCESS' : 'REJECTED',
        reasonCode: data.reasonCode || 'HOME_BRANCH_ERROR',
        detail: data.error || `Simulated home-branch check confirmed account status: ${data.accountStatus}.`,
      });
      setActiveTxn({
        ...activeTxn,
        homeBranchResult: data.homeBranchResult || 'UNAVAILABLE',
        status: verified ? 'HOME_BRANCH_CHECKED' : 'REJECTED',
        rejectionReason: verified ? undefined : data.reasonCode,
      });
      await onTransactionChanged();
      if (verified) {
        setStage(4);
      } else {
        setStage(5);
        setErrorMsg(data.error || 'Home-branch check rejected.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Home-branch simulator unavailable.');
    } finally {
      setBusy(false);
    }
  };

  // Step 4: Transaction-Security Checks & Signed Token Authorization
  const handleAuthorize = async () => {
    if (!activeTxn) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await fetch('/api/v1/withdrawals/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transactionId: activeTxn.transactionId,
          customerId: activeTxn.customerId,
          branchId: activeTxn.branchId,
          amount: activeTxn.amount,
          verificationOverall: 'PASS',
          homeBranchResult: activeTxn.homeBranchResult,
          priorRedemptionsToday,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.authorized) {
        await updateWithdrawalTransaction(activeTxn.transactionId, {
          status: 'REJECTED',
          rejectionReason: data.reasonCode || 'SECURITY_CHECK_FAILED',
        });
        await appendSecurityAuditEvent({
          eventType: data.reasonCode === 'DAILY_LIMIT_EXCEEDED' ? 'LIMIT_VIOLATION' : 'AUTHORIZATION_DENIED',
          transactionRef: activeTxn.transactionRef,
          branchId: activeTxn.branchId,
          outcome: 'BLOCKED',
          reasonCode: data.reasonCode || 'SECURITY_CHECK_FAILED',
          detail: data.error || 'Transaction-security check denied authorization.',
        });
        setActiveTxn({
          ...activeTxn,
          status: 'REJECTED',
          rejectionReason: data.reasonCode,
        });
        setErrorMsg(data.error || 'Authorization denied.');
        setStage(5);
        await onTransactionChanged();
        return;
      }

      setAuthToken(data.authorizationToken);
      setTokenExpiresAt(data.expiresAt);
      setSecurityChecks(data.checks);
      await updateWithdrawalTransaction(activeTxn.transactionId, {
        status: 'AUTHORIZED',
        tokenJti: data.tokenJti,
        remainingDailyAllowance: data.remainingDailyAllowance,
      });
      await appendSecurityAuditEvent({
        eventType: 'AUTHORIZATION_TOKEN_ISSUED',
        transactionRef: activeTxn.transactionRef,
        branchId: activeTxn.branchId,
        outcome: 'SUCCESS',
        reasonCode: 'AUTHORIZED',
        correlationId: data.tokenJti,
        detail: `Issued signed short-lived token (JTI ${data.tokenJti}) for ${formatINR(activeTxn.amount)}.`,
      });
      setActiveTxn({
        ...activeTxn,
        status: 'AUTHORIZED',
        tokenJti: data.tokenJti,
        remainingDailyAllowance: data.remainingDailyAllowance,
      });
      await onTransactionChanged();
      setNoticeMsg('Signed short-lived authorization token issued. Proceed to single-use redemption.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Authorization service error.');
    } finally {
      setBusy(false);
    }
  };

  // Step 5: Redeem Once (and allow replay test!)
  const handleRedeem = async (isReplayTest = false) => {
    if (!activeTxn || !authToken) return;
    setErrorMsg(null);
    setNoticeMsg(null);
    setBusy(true);
    try {
      const res = await fetch('/api/v1/withdrawals/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          authorizationToken: authToken,
          transactionId: activeTxn.transactionId,
          branchId: activeTxn.branchId,
          amount: activeTxn.amount,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.redeemed) {
        await appendSecurityAuditEvent({
          eventType: data.reasonCode === 'TOKEN_REPLAY_DETECTED' ? 'REPLAY_ATTEMPT_BLOCKED' : 'REDEMPTION_FAILED',
          transactionRef: activeTxn.transactionRef,
          branchId: activeTxn.branchId,
          outcome: 'BLOCKED',
          reasonCode: data.reasonCode || 'REDEEM_BLOCKED',
          correlationId: activeTxn.tokenJti,
          detail: data.error || 'Redemption blocked by server verification.',
        });
        setErrorMsg(data.error || 'Redemption rejected.');
        await onTransactionChanged();
        return;
      }
      if (!isReplayTest) {
        await updateWithdrawalTransaction(activeTxn.transactionId, {
          status: 'REDEEMED',
        });
        await appendSecurityAuditEvent({
          eventType: 'WITHDRAWAL_REDEEMED_SIMULATED',
          transactionRef: activeTxn.transactionRef,
          branchId: activeTxn.branchId,
          outcome: 'SUCCESS',
          reasonCode: 'REDEEMED_SIMULATED',
          correlationId: data.tokenJti,
          detail: `Simulated withdrawal redeemed once (${formatINR(activeTxn.amount)}). No real cash dispensed.`,
        });
        setActiveTxn({ ...activeTxn, status: 'REDEEMED' });
        setStage(5);
        setNoticeMsg('Simulated withdrawal authorized and redeemed once. No real funds moved.');
        await onTransactionChanged();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Redemption error.');
    } finally {
      setBusy(false);
    }
  };

  const steps = [
    { num: 1, label: 'Branch & Request' },
    { num: 2, label: 'Identity Verification' },
    { num: 3, label: 'Home-Branch Check' },
    { num: 4, label: 'Transaction Security' },
    { num: 5, label: 'Authorization Result' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            New Cardless Withdrawal
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Five-stage SecureCross authorization sequence
            <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
            Prototype daily cap {formatINR(PROTOTYPE_DAILY_LIMIT_INR)}
            <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
            Simulated backend adapters
          </p>
        </div>
        {activeTxn && (
          <button
            type="button"
            onClick={resetWorkflow}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            New Request
          </button>
        )}
      </div>

      {/* Linear workflow progress stepper */}
      <ol className="grid grid-cols-2 sm:grid-cols-5 border border-slate-200 bg-white rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        {steps.map((s) => {
          const isCurrent = stage === s.num;
          const isDone = stage > s.num;
          return (
            <li
              key={s.num}
              className={`px-4 py-3 text-xs ${
                isCurrent ? 'bg-[#EFF6FF] text-[#0F4C81] font-semibold' : isDone ? 'text-emerald-700 font-medium' : 'text-slate-500'
              }`}
            >
              <span className="font-mono tabular-nums mr-1.5">0{s.num}.</span>
              <span>{s.label}</span>
            </li>
          );
        })}
      </ol>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-lg px-4 py-3 text-sm flex items-start gap-2.5" role="alert">
          <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}
      {noticeMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg px-4 py-3 text-sm flex items-start gap-2.5" role="status">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{noticeMsg}</span>
        </div>
      )}

      {/* Stage 1: Non-Home Branch & Customer Lookup */}
      {stage === 1 && (
        <form onSubmit={handleInitiate} className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label htmlFor="customer-select" className="block text-sm font-medium text-slate-700 mb-1.5">
                Synthetic Customer Reference
              </label>
              <select
                id="customer-select"
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:border-[#0F4C81]"
              >
                {SYNTHETIC_CUSTOMERS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.customerRef} — {c.fullName} [{c.accountStatus}]
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-500 mt-1.5 tabular-nums">
                Home branch: {homeBranch?.name}
                <span className="mx-1.5" aria-hidden="true">·</span>
                Balance: {formatINR(customer.availableBalance)}
                <span className="mx-1.5" aria-hidden="true">·</span>
                Prior daily usage: {formatINR(customer.priorDailyUsage + priorRedemptionsToday)}
              </p>
            </div>

            <div>
              <label htmlFor="branch-select" className="block text-sm font-medium text-slate-700 mb-1.5">
                Requesting Non-Home Branch
              </label>
              <select
                id="branch-select"
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:border-[#0F4C81]"
              >
                {SYNTHETIC_BRANCHES.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.branchCode} — {b.name} {b.id === customer.homeBranchId ? '(Home Branch)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="amount-input" className="block text-sm font-medium text-slate-700 mb-1.5">
                Requested Withdrawal Amount (INR)
              </label>
              <input
                id="amount-input"
                type="number"
                min={100}
                max={PROTOTYPE_DAILY_LIMIT_INR}
                step={100}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:border-[#0F4C81]"
                required
              />
              <p className="text-xs text-slate-500 mt-1">
                Configurable prototype limit: {formatINR(PROTOTYPE_DAILY_LIMIT_INR)} per customer per day.
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5 text-xs text-slate-600">
              <p className="font-medium text-slate-800 mb-1">Prototype Simulation Notice</p>
              <p>
                All customer records are synthetic. No real debit card, core bank API, or raw biometric template is stored or accessed.
              </p>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3A63] disabled:opacity-60 transition-colors"
            >
              {busy ? 'Creating Request...' : userUid ? 'Create Request & Verify Identity' : 'Sign In to Initiate Request'}
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </form>
      )}

      {/* Stage 2: Combined Live Face, Liveness & Additional Biometric Verification */}
      {stage === 2 && activeTxn && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Combined Identity Verification Stage
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Transaction <span className="font-mono">{activeTxn.transactionRef}</span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                Adapter Mode: <span className="font-mono text-amber-700">SIMULATED_MOCK</span> (not real biometric inference)
              </p>
            </div>
            <button
              type="button"
              onClick={toggleCamera}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
            >
              {cameraActive ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
              {cameraActive ? 'Stop Camera Preview' : 'Open Camera Preview'}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <div className="aspect-video bg-slate-900 rounded-md overflow-hidden relative flex items-center justify-center">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
                />
                {!cameraActive && (
                  <div className="text-center px-6 text-slate-300 text-xs space-y-2">
                    <Camera className="w-8 h-8 mx-auto text-slate-500" aria-hidden="true" />
                    <p>Optional live camera preview is inactive. Raw frames are never uploaded or saved.</p>
                  </div>
                )}
              </div>
              {cameraError && <p className="text-xs text-amber-700 mt-2">{cameraError}</p>}
            </div>

            <div className="space-y-4">
              <div>
                <label htmlFor="mock-scenario" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Simulated Verification Test Scenario
                </label>
                <select
                  id="mock-scenario"
                  value={mockScenario}
                  onChange={(e) => setMockScenario(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                >
                  <option value="ALL_PASS">All checks pass (Simulated Match + Liveness + Biometric)</option>
                  <option value="FACE_MISMATCH">Simulate Face Mismatch failure</option>
                  <option value="LIVENESS_FAIL">Simulate Liveness / Anti-Spoofing failure</option>
                  <option value="BIOMETRIC_FAIL">Simulate Additional Biometric adapter failure</option>
                </select>
              </div>
              <dl className="divide-y divide-slate-100 text-sm border border-slate-200 rounded-md px-4">
                <div className="py-2.5 flex justify-between">
                  <dt className="text-slate-600">Face matching</dt>
                  <dd><StatusText status={activeTxn.faceResult} /></dd>
                </div>
                <div className="py-2.5 flex justify-between">
                  <dt className="text-slate-600">Liveness detection</dt>
                  <dd><StatusText status={activeTxn.livenessResult} /></dd>
                </div>
                <div className="py-2.5 flex justify-between">
                  <dt className="text-slate-600">Additional biometric adapter</dt>
                  <dd><StatusText status={activeTxn.biometricResult} /></dd>
                </div>
              </dl>
              <button
                type="button"
                disabled={busy}
                onClick={handleRunVerification}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3A63] disabled:opacity-60 transition-colors"
              >
                {busy ? 'Evaluating...' : 'Run Simulated Verification Checks'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stage 3: Real-Time Home-Branch Identity Check */}
      {stage === 3 && activeTxn && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Real-Time Home-Branch Identity Check</h2>
            <p className="text-sm text-slate-600 mt-1">
              Querying simulated home-branch authentication service at <span className="font-medium text-slate-900">{homeBranch?.name}</span>.
            </p>
          </div>
          <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={simulateTimeout}
              onChange={(e) => setSimulateTimeout(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300"
            />
            <span>Simulate home-branch service timeout (verifies fail-closed rejection)</span>
          </label>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy}
              onClick={handleHomeBranchCheck}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3A63] disabled:opacity-60 transition-colors"
            >
              {busy ? 'Contacting Home Branch...' : 'Execute Home-Branch Check'}
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Stage 4: Transaction-Security Checks & Signed Authorization */}
      {stage === 4 && activeTxn && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Transaction-Security Evaluation</h2>
            <p className="text-sm text-slate-600 mt-1">
              Server validates account status, available balance, daily limit ({formatINR(PROTOTYPE_DAILY_LIMIT_INR)}), risk rules, and issues a short-lived signed token.
            </p>
          </div>
          {securityChecks ? (
            <div className="space-y-4">
              <dl className="divide-y divide-slate-100 border border-slate-200 rounded-md px-4 text-sm">
                {Object.entries(securityChecks).map(([k, v]) => (
                  <div key={k} className="py-2.5 flex justify-between">
                    <dt className="text-slate-600 capitalize">{k.replace(/([A-Z])/g, ' $1')}</dt>
                    <dd className="font-mono text-xs font-medium text-emerald-700">{v}</dd>
                  </div>
                ))}
              </dl>
              <div className="bg-slate-50 border border-slate-200 rounded-md p-4 text-xs space-y-1">
                <p className="font-medium text-slate-800">Signed Authorization Token Issued</p>
                <p className="font-mono text-slate-600 break-all">JTI: {activeTxn.tokenJti}</p>
                <p className="text-slate-500">Expires: {tokenExpiresAt ? new Date(tokenExpiresAt).toLocaleTimeString() : '—'}</p>
              </div>
              <div className="flex flex-wrap justify-end gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleRedeem(false)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-60 transition-colors"
                >
                  Redeem Authorization Once
                </button>
              </div>
            </div>
          ) : (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={handleAuthorize}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3A63] disabled:opacity-60 transition-colors"
              >
                {busy ? 'Evaluating Rules...' : 'Run Security Checks & Authorize'}
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Stage 5: Final Decision & Replay Test */}
      {stage === 5 && activeTxn && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Transaction Decision</h2>
              <p className="text-xs text-slate-500 mt-0.5 font-mono">{activeTxn.transactionRef}</p>
            </div>
            <StatusText status={activeTxn.status} />
          </div>
          <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 border-y border-slate-200 py-4 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Customer</dt>
              <dd className="font-medium text-slate-900 mt-0.5">{activeTxn.customerRef}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Requesting Branch</dt>
              <dd className="font-medium text-slate-900 mt-0.5">{activeTxn.branchName}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Simulated Amount</dt>
              <dd className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">{formatINR(activeTxn.amount)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Remaining Daily Allowance</dt>
              <dd className="font-mono font-medium text-slate-900 mt-0.5 tabular-nums">
                {activeTxn.remainingDailyAllowance !== undefined ? formatINR(activeTxn.remainingDailyAllowance) : '—'}
              </dd>
            </div>
          </dl>
          {activeTxn.rejectionReason && (
            <p className="text-sm text-red-700 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              Reason code: <span className="font-mono">{activeTxn.rejectionReason}</span>
            </p>
          )}
          <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5 text-xs text-slate-600">
            Prototype simulation only — no real money moved and no physical cash dispensed.
          </div>
          <div className="flex flex-wrap justify-between gap-3">
            {activeTxn.status === 'REDEEMED' && authToken && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleRedeem(true)}
                className="px-4 py-2 text-sm font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-md hover:bg-amber-100 transition-colors"
              >
                Test Replay Attempt (Should Block)
              </button>
            )}
            <button
              type="button"
              onClick={resetWorkflow}
              className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3A63] transition-colors ml-auto"
            >
              Start Another Withdrawal
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
