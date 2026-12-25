import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  Building2,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  SwitchCamera,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  buildVideoConstraints,
  chooseNextCameraId,
  classifyCameraError,
  getCameraSupportError,
  getPreferredCameraPreference,
  isFallbackEligibleError,
  normalizeVideoDevices,
  setPreferredCameraPreference,
  type CameraDeviceOption,
  type CameraErrorInfo,
  type CameraPermissionState,
} from '../lib/camera.ts';
import {
  pocClient,
  type FiveStepSessionView,
  type PocBank,
  type PocBranch,
} from '../lib/pocClient.ts';
import { formatINR } from '../types/domain.ts';

type CameraStatus =
  | 'idle'
  | 'starting'
  | 'ready'
  | 'permission_denied'
  | 'no_camera'
  | 'disconnected'
  | 'camera_error';

type IdentityScenario =
  | 'VERIFIED'
  | 'NO_FACE'
  | 'MULTIPLE_FACES'
  | 'FACE_MISMATCH'
  | 'LIVENESS_FAIL'
  | 'BIOMETRIC_FAIL';

interface ReferenceFiveStepWorkflowProps {
  banks: PocBank[];
  branches: PocBranch[];
  selectedVisitingBranchId?: string;
  onSelectVisitingBranch?: (branchId: string) => void;
  onLoadFixtures?: () => Promise<void>;
  fixtureBusy?: boolean;
  onOpenBanksDirectory: () => void;
  onViewAudit: () => void;
  onRefresh: () => Promise<void>;
}

const STEP_LABELS = [
  'Visiting Branch & Amount',
  'Identity-First Verification',
  'Home-Branch Approval',
  'Security Gate',
  'Authorized Cash',
];

const DENOMINATIONS = [2000, 5000, 10000, 15000, 25000, 50000];

export const ReferenceFiveStepWorkflow: React.FC<ReferenceFiveStepWorkflowProps> = ({
  banks,
  branches,
  selectedVisitingBranchId,
  onSelectVisitingBranch,
  onLoadFixtures,
  fixtureBusy = false,
  onOpenBanksDirectory,
  onViewAudit,
  onRefresh,
}) => {
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [session, setSession] = useState<FiveStepSessionView | null>(null);

  // Step 1 inputs (no auto-selected branch!)
  const [localBranchId, setLocalBranchId] = useState('');
  const visitingBranchId =
    selectedVisitingBranchId !== undefined ? selectedVisitingBranchId : localBranchId;
  const setVisitingBranchId = (id: string) => {
    setLocalBranchId(id);
    onSelectVisitingBranch?.(id);
  };
  const [branchSearch, setBranchSearch] = useState('');
  const [amount, setAmount] = useState('15000');
  const [customerClaimRef, setCustomerClaimRef] = useState('');

  // Step 2 camera state (USB-compatible helpers from src/lib/camera.ts)
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const activeDeviceIdRef = useRef<string>('');
  const isStartingCameraRef = useRef(false);

  const [cameraDevices, setCameraDevices] = useState<CameraDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState(() => getPreferredCameraPreference());
  const [cameraPermission, setCameraPermission] = useState<CameraPermissionState>('prompt');
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('idle');
  const [cameraMessage, setCameraMessage] = useState('');
  const [cameraError, setCameraError] = useState<CameraErrorInfo | null>(null);
  const [activeCameraLabel, setActiveCameraLabel] = useState('');
  const [activeVideoDims, setActiveVideoDims] = useState<{ width: number; height: number } | null>(null);
  const [mirrorPreview, setMirrorPreview] = useState(false);
  const [capturedPreview, setCapturedPreview] = useState<string | null>(null);
  const [refreshingDevices, setRefreshingDevices] = useState(false);
  const [scenario, setScenario] = useState<IdentityScenario>('VERIFIED');

  // Step 3 fault injection toggles
  const [simulateTimeout, setSimulateTimeout] = useState(false);
  const [simulateDown, setSimulateDown] = useState(false);

  // Step 5 dispense & replay result
  const [dispensedInfo, setDispensedInfo] = useState<{
    tokenJti: string;
    transactionRef: string;
    redeemedAt: string;
    disclaimer: string;
  } | null>(null);
  const [replayResult, setReplayResult] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const eligibleVisitingBranches = useMemo(() => {
    const activeBankIds = new Set(banks.filter((b) => b.status === 'Active').map((b) => b.bankId));
    return branches.filter(
      (br) =>
        activeBankIds.has(br.bankId) &&
        br.status === 'Active' &&
        br.branchType !== 'Home'
    );
  }, [banks, branches]);

  const filteredVisitingBranches = useMemo(() => {
    const q = branchSearch.trim().toLowerCase();
    if (!q) return eligibleVisitingBranches;
    return eligibleVisitingBranches.filter((br) => {
      const bank = banks.find((b) => b.bankId === br.bankId);
      return (
        br.branchName.toLowerCase().includes(q) ||
        br.branchCode.toLowerCase().includes(q) ||
        br.city.toLowerCase().includes(q) ||
        (bank?.tradeName || '').toLowerCase().includes(q)
      );
    });
  }, [eligibleVisitingBranches, branchSearch, banks]);

  const selectedBranch = useMemo(
    () => eligibleVisitingBranches.find((b) => b.branchId === visitingBranchId) || null,
    [eligibleVisitingBranches, visitingBranchId]
  );

  const selectedBank = useMemo(
    () => (selectedBranch ? banks.find((b) => b.bankId === selectedBranch.bankId) || null : null),
    [banks, selectedBranch]
  );

  const stopStreamTracks = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      streamRef.current = null;
    }
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.srcObject = null;
    }
    setActiveVideoDims(null);
    setActiveCameraLabel('');
  };

  const stopCamera = () => {
    stopStreamTracks();
    setCameraStatus('idle');
    setCameraMessage('');
    setCameraError(null);
  };

  const enumerateCameras = async (preferredId?: string): Promise<CameraDeviceOption[]> => {
    const supportErr = getCameraSupportError();
    if (supportErr) {
      setCameraPermission('unsupported');
      setCameraError(supportErr);
      setCameraDevices([]);
      return [];
    }
    if (typeof navigator.mediaDevices.enumerateDevices !== 'function') return [];
    setRefreshingDevices(true);
    try {
      const raw = await navigator.mediaDevices.enumerateDevices();
      const normalized = normalizeVideoDevices(raw);
      setCameraDevices(normalized);
      if (normalized.some((d) => !d.label.includes('label hidden until permission granted'))) {
        setCameraPermission((prev) => (prev === 'denied' ? prev : 'granted'));
      }
      const candidate = preferredId || activeDeviceIdRef.current || selectedDeviceId;
      if (normalized.length > 0) {
        const match = normalized.find((d) => d.deviceId === candidate);
        const nextId = match ? match.deviceId : normalized[0].deviceId;
        setSelectedDeviceId(nextId);
        activeDeviceIdRef.current = nextId;
      } else {
        setSelectedDeviceId('');
      }
      return normalized;
    } finally {
      setRefreshingDevices(false);
    }
  };

  useEffect(() => {
    void enumerateCameras();
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    const onDeviceChange = async () => {
      const updated = await enumerateCameras();
      if (streamRef.current && activeDeviceIdRef.current) {
        const stillThere = updated.some((d) => d.deviceId === activeDeviceIdRef.current);
        const track = streamRef.current.getVideoTracks()[0];
        if (!stillThere || !track || track.readyState !== 'live') {
          stopStreamTracks();
          setCameraStatus('disconnected');
          setCameraMessage('Active camera was disconnected.');
        }
      }
    };
    if (md && typeof md.addEventListener === 'function') {
      md.addEventListener('devicechange', onDeviceChange);
    }
    return () => {
      if (md && typeof md.removeEventListener === 'function') {
        md.removeEventListener('devicechange', onDeviceChange);
      }
      stopStreamTracks();
    };
  }, []);

  const startCamera = async (requestedDeviceId?: string) => {
    if (isStartingCameraRef.current) return;
    const supportErr = getCameraSupportError();
    if (supportErr) {
      setCameraPermission('unsupported');
      setCameraError(supportErr);
      setCameraStatus('camera_error');
      setCameraMessage(supportErr.message);
      return;
    }
    isStartingCameraRef.current = true;
    setCapturedPreview(null);
    setCameraError(null);
    setCameraStatus('starting');
    setCameraMessage('Requesting camera permission...');
    stopStreamTracks();

    const targetDeviceId =
      requestedDeviceId !== undefined ? requestedDeviceId : selectedDeviceId || undefined;
    let stream: MediaStream | null = null;
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia(
          buildVideoConstraints(targetDeviceId, false)
        );
      } catch (err) {
        if (targetDeviceId && isFallbackEligibleError(err)) {
          try {
            stream = await navigator.mediaDevices.getUserMedia(
              buildVideoConstraints(targetDeviceId, true)
            );
          } catch (err2) {
            if (isFallbackEligibleError(err2)) {
              stream = await navigator.mediaDevices.getUserMedia(
                buildVideoConstraints(undefined, false)
              );
            } else {
              throw err2;
            }
          }
        } else {
          throw err;
        }
      }

      setCameraPermission('granted');
      const track = stream.getVideoTracks()[0];
      if (!track || !track.enabled || track.readyState !== 'live') {
        stream.getTracks().forEach((t) => t.stop());
        throw new Error('Camera returned no live video track.');
      }
      const settings = typeof track.getSettings === 'function' ? track.getSettings() : {};
      const resolvedId = settings.deviceId || targetDeviceId || '';
      if (resolvedId) {
        activeDeviceIdRef.current = resolvedId;
        setSelectedDeviceId(resolvedId);
        setPreferredCameraPreference(resolvedId);
      }
      setMirrorPreview(settings.facingMode === 'user');
      track.onended = () => {
        stopStreamTracks();
        setCameraStatus('disconnected');
        setCameraMessage('Camera disconnected while streaming.');
        void enumerateCameras();
      };
      streamRef.current = stream;

      const updated = await enumerateCameras(resolvedId);
      const matched = updated.find((d) => d.deviceId === resolvedId);
      setActiveCameraLabel(track.label || matched?.label || 'Active Video Camera');

      const video = videoRef.current;
      if (!video) {
        stopStreamTracks();
        setCameraStatus('camera_error');
        return;
      }
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error('Timed out waiting for camera video.')), 7000);
        if (video.readyState >= 1 && video.videoWidth > 0) {
          window.clearTimeout(timeout);
          resolve();
        } else {
          video.addEventListener(
            'loadedmetadata',
            () => {
              window.clearTimeout(timeout);
              resolve();
            },
            { once: true }
          );
        }
      });
      await video.play();
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setActiveVideoDims({ width: video.videoWidth, height: video.videoHeight });
        setCameraStatus('ready');
        setCameraMessage(`Playing ${video.videoWidth}×${video.videoHeight}`);
      } else {
        stopStreamTracks();
        setCameraStatus('camera_error');
        setCameraMessage('Camera opened without producing frames.');
      }
    } catch (err) {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      stopStreamTracks();
      const info = classifyCameraError(err);
      setCameraError(info);
      if (info.permissionState) setCameraPermission(info.permissionState);
      setCameraStatus(
        info.code === 'NOT_ALLOWED'
          ? 'permission_denied'
          : info.code === 'NOT_FOUND'
          ? 'no_camera'
          : 'camera_error'
      );
      setCameraMessage(info.message);
    } finally {
      isStartingCameraRef.current = false;
    }
  };

  const handleSwitchCamera = async () => {
    const latest = cameraDevices.length > 1 ? cameraDevices : await enumerateCameras();
    const nextId = chooseNextCameraId(latest, activeDeviceIdRef.current || selectedDeviceId);
    if (nextId) await startCamera(nextId);
    else if (latest.length === 1) await startCamera(latest[0].deviceId);
    else await startCamera();
  };

  const captureFrame = (): string | null => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || cameraStatus !== 'ready' || video.videoWidth === 0) return null;
    canvas.width = Math.min(video.videoWidth, 640);
    canvas.height = Math.round((video.videoHeight / video.videoWidth) * canvas.width);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', 0.8);
    setCapturedPreview(url);
    return url;
  };

  // Auto-run Step 3 home-branch check when entering Step 3
  const executeHomeBranchCheck = async (targetSessionId: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/v1/poc/sessions/${encodeURIComponent(targetSessionId)}/home-branch-check`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ simulateTimeout, simulateDown }),
        }
      );
      const data = (await res.json()) as { session?: FiveStepSessionView; error?: string };
      if (data.session) setSession(data.session);
      if (!res.ok) {
        setErrorMsg(data.error || data.session?.homeBranchCheckMessage || 'Home-branch check failed.');
      }
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error communicating with home-branch switch.');
    } finally {
      setBusy(false);
    }
  };

  const handleStep1Submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      const { session: created } = await pocClient.createFiveStepSession({
        visitingBranchId,
        amount: Number(amount),
        customerClaimRef: customerClaimRef.trim() || undefined,
      });
      setSession(created);
      setDispensedInfo(null);
      setReplayResult(null);
      setCurrentStep(2);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start verification session.');
    } finally {
      setBusy(false);
    }
  };

  const handleStep2Verify = async () => {
    if (!session) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const frame = cameraStatus === 'ready' ? captureFrame() : null;
      const { session: updated } = await pocClient.verifyFiveStepIdentity(session.sessionId, {
        scenario,
        frameCaptured: Boolean(frame || capturedPreview),
      });
      setSession(updated);
      if (updated.verificationOverall === 'FAILED') {
        setErrorMsg(updated.verificationMessage || 'Identity verification failed.');
      }
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification request failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleProceedToStep3 = async () => {
    if (!session) return;
    stopCamera();
    setCurrentStep(3);
    await executeHomeBranchCheck(session.sessionId);
  };

  const handleStep4Authorize = async () => {
    if (!session) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const { session: updated } = await pocClient.authorizeFiveStep(session.sessionId);
      setSession(updated);
      if (updated.securityPassed && updated.authorizationToken) {
        setCurrentStep(5);
      } else {
        setErrorMsg('Transaction blocked by one or more Security Gate rules.');
      }
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Authorization failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleStep5Redeem = async () => {
    if (!session?.authorizationToken) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await pocClient.redeemFiveStep({
        sessionId: session.sessionId,
        authorizationToken: session.authorizationToken,
        branchId: session.visitingBranchId,
        amount: session.amount,
      });
      setDispensedInfo(res);
      setSession({ ...session, redeemed: true, redeemedAt: res.redeemedAt });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Redemption failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleTestReplay = async () => {
    if (!session?.authorizationToken) return;
    setBusy(true);
    setReplayResult(null);
    try {
      await pocClient.redeemFiveStep({
        sessionId: session.sessionId,
        authorizationToken: session.authorizationToken,
        branchId: session.visitingBranchId,
        amount: session.amount,
      });
      setReplayResult('WARNING: Replay was unexpectedly accepted.');
    } catch (err) {
      setReplayResult(
        `Replay blocked as expected: ${err instanceof Error ? err.message : 'TOKEN_REPLAY_DETECTED'}`
      );
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const resetAllSteps = () => {
    stopCamera();
    setSession(null);
    setCurrentStep(1);
    setCapturedPreview(null);
    setDispensedInfo(null);
    setReplayResult(null);
    setErrorMsg(null);
    setSimulateTimeout(false);
    setSimulateDown(false);
  };

  const statusText = (ok: boolean | null, pendingLabel = 'Pending', passLabel = 'PASS', failLabel = 'FAIL') => {
    if (ok === null) return <span className="font-mono text-xs text-[#64748B]">{pendingLabel}</span>;
    return ok ? (
      <span className="font-mono text-xs font-semibold text-[#16A34A]">{passLabel}</span>
    ) : (
      <span className="font-mono text-xs font-semibold text-[#DC2626]">{failLabel}</span>
    );
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* 5-Step Progress Indicator matching Screenshot 2 */}
      <div className="p-3.5 rounded-2xl bg-white border border-[#E2E8F0]">
        <div className="sm:hidden flex items-center justify-between text-xs">
          <span className="text-[#2563EB] font-semibold">
            Step {currentStep} of 5: {STEP_LABELS[currentStep - 1]}
          </span>
          <span className="font-mono text-[#64748B]">{currentStep * 20}%</span>
        </div>
        <div className="hidden sm:grid grid-cols-5 gap-2">
          {STEP_LABELS.map((label, idx) => {
            const stepNum = (idx + 1) as 1 | 2 | 3 | 4 | 5;
            const done = currentStep > stepNum || (stepNum === 5 && Boolean(dispensedInfo));
            const active = currentStep === stepNum && !dispensedInfo;
            return (
              <div
                key={label}
                className={`px-3 py-2.5 rounded-xl border flex items-center gap-2.5 min-w-0 ${
                  done
                    ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                    : active
                    ? 'bg-[#EFF6FF] border-[#93C5FD] text-[#2563EB]'
                    : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B]'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                    done
                      ? 'bg-[#16A34A] text-white'
                      : active
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-[#E2E8F0] text-[#64748B]'
                  }`}
                >
                  {done ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : stepNum}
                </span>
                <span className="text-xs font-medium leading-tight truncate">{label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] rounded-xl px-4 py-3 text-sm flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* STEP 1: Visiting Branch & Transaction Specification (matching Screenshot 2) */}
      {currentStep === 1 && (
        <form onSubmit={handleStep1Submit} className="space-y-5">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold tracking-[0.06em] uppercase text-[#2563EB]">
              Step 1 of 5 · Visiting Branch &amp; Transaction Specification
            </p>
            <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-[#172554]">
              Cardless Non-Home Branch Cash Withdrawal Request
            </h1>
            <p className="text-sm text-[#64748B]">
              Customer arrives at a participating network branch without physical card. Specify the
              visiting location and requested amount to initiate biometric authentication.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left Card: 1. Current Visiting Branch */}
            <section className="lg:col-span-6 bg-white border border-[#E2E8F0] rounded-2xl p-6 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold tracking-[0.04em] uppercase text-[#172554] inline-flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                  1. Current Visiting Branch (Non-Home)
                </h2>
                <button
                  type="button"
                  onClick={onOpenBanksDirectory}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Register a Bank
                </button>
              </div>

              {!selectedBranch && (
                <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-[#92400E]">
                  <AlertCircle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">No visiting branch selected.</p>
                    <p className="mt-0.5 text-[#92400E]/90">
                      Register or approve a bank and its branches before selecting the customer&apos;s
                      visiting branch.
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-2 flex-1 flex flex-col">
                <label className="text-xs font-medium text-[#475569]">
                  Select an approved active branch:
                </label>
                <div className="relative">
                  <Search
                    className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={branchSearch}
                    onChange={(e) => setBranchSearch(e.target.value)}
                    placeholder="Search branch name, code, city, or bank..."
                    className="w-full min-h-[40px] pl-9 pr-3 text-xs bg-white border border-[#E2E8F0] rounded-xl focus:outline-none focus:border-[#2563EB]"
                  />
                </div>

                {eligibleVisitingBranches.length === 0 ? (
                  <div className="flex-1 mt-1 bg-[#F8FAFC] border border-dashed border-[#CBD5E1] rounded-xl p-6 flex flex-col items-center justify-center text-center gap-2.5">
                    <p className="text-xs font-bold text-[#172554]">
                      No active visiting branches found in workspace.
                    </p>
                    <p className="text-xs text-[#64748B] max-w-xs">
                      Register a bank and add branches in the Banks Directory, or load the opt-in
                      test fixtures to immediately simulate a terminal counter.
                    </p>
                    <div className="flex flex-wrap justify-center gap-2 pt-1">
                      {onLoadFixtures && (
                        <button
                          type="button"
                          disabled={fixtureBusy}
                          onClick={() => void onLoadFixtures()}
                          className="min-h-[38px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          {fixtureBusy ? 'Loading...' : 'Load Active Branches Fixture'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onOpenBanksDirectory}
                        className="min-h-[38px] px-4 rounded-xl border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#172554] text-xs font-medium cursor-pointer"
                      >
                        + Register Bank
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-1 space-y-2 max-h-60 overflow-y-auto pr-1">
                    {filteredVisitingBranches.length === 0 ? (
                      <p className="text-xs text-[#64748B] text-center py-6">
                        No branches match &ldquo;{branchSearch}&rdquo;.
                      </p>
                    ) : (
                      filteredVisitingBranches.map((br) => {
                        const bank = banks.find((b) => b.bankId === br.bankId);
                        const isSelected = br.branchId === visitingBranchId;
                        return (
                          <button
                            key={br.branchId}
                            type="button"
                            onClick={() => setVisitingBranchId(br.branchId)}
                            className={`w-full text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#EFF6FF] border-[#2563EB]'
                                : 'bg-white border-[#E2E8F0] hover:bg-[#F8FAFC]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="text-xs font-bold text-[#172554]">{br.branchName}</p>
                                <p className="text-[11px] font-mono text-[#64748B] mt-0.5">
                                  {br.branchCode} · {br.city} · {bank?.tradeName || ''}
                                </p>
                              </div>
                              <span
                                className={`text-[11px] font-semibold shrink-0 ${
                                  isSelected ? 'text-[#2563EB]' : 'text-[#64748B]'
                                }`}
                              >
                                {isSelected ? 'Selected' : br.branchType}
                              </span>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Right Card: 2. Requested Cash Amount */}
            <section className="lg:col-span-6 bg-white border border-[#E2E8F0] rounded-2xl p-6 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold tracking-[0.04em] uppercase text-[#172554] inline-flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-[#16A34A]" aria-hidden="true" />
                  2. Requested Cash Amount
                </h2>
                <span className="text-xs font-semibold text-[#2563EB] whitespace-nowrap">
                  {selectedBank
                    ? `Policy Cap ${formatINR(selectedBank.withdrawalPolicy.dailyLimit)}/day`
                    : 'Policy set per bank'}
                </span>
              </div>

              <p className="text-xs text-[#64748B]">
                Specify the exact cash amount requested at the terminal:
              </p>

              <div>
                <label htmlFor="wf-amount" className="block text-xs font-semibold text-[#172554] mb-1.5">
                  Enter Amount (INR)
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-semibold text-[#64748B]">
                    ₹
                  </span>
                  <input
                    id="wf-amount"
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full min-h-[48px] pl-8 pr-4 text-lg font-bold font-mono tabular-nums text-[#172554] bg-white border border-[#E2E8F0] rounded-xl focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-[#64748B]">Standard Denominations</p>
                <div className="grid grid-cols-3 gap-2.5">
                  {DENOMINATIONS.map((val) => {
                    const selected = Number(amount) === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setAmount(String(val))}
                        className={`min-h-[42px] rounded-xl border text-xs font-mono font-semibold tabular-nums transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#EFF6FF] border-[#2563EB] text-[#2563EB]'
                            : 'bg-white border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]'
                        }`}
                      >
                        ₹{val.toLocaleString('en-IN')}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label htmlFor="wf-claim" className="block text-xs font-medium text-[#64748B] mb-1.5">
                  Claim / Customer Reference (Optional)
                </label>
                <input
                  id="wf-claim"
                  type="text"
                  value={customerClaimRef}
                  onChange={(e) => setCustomerClaimRef(e.target.value.toUpperCase())}
                  placeholder="Leave blank for direct identity-first lookup"
                  className="w-full min-h-[38px] px-3 text-xs font-mono uppercase bg-white border border-[#E2E8F0] rounded-xl focus:outline-none focus:border-[#2563EB]"
                />
              </div>

              <div className="mt-auto bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#64748B]">Configured Bank Daily Cap:</span>
                  <span className="font-mono font-bold text-[#172554]">
                    {selectedBank
                      ? `${formatINR(selectedBank.withdrawalPolicy.dailyLimit)} / Calendar Day`
                      : 'Select visiting branch'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#64748B]">Single-Use Token Window:</span>
                  <span className="font-mono font-bold text-[#D97706]">
                    180 Seconds (3 Minutes)
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || !visitingBranchId}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-colors"
              >
                <span>Proceed to Biometric Verification</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </section>
          </div>
        </form>
      )}

      {/* STEP 2: Identity-First Verification (Camera + Privacy Guard + 4 Status Panels) */}
      {currentStep === 2 && session && (
        <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] pb-4">
            <div>
              <p className="text-xs font-semibold text-[#2563EB]">STEP 2 OF 5</p>
              <h1 className="text-xl font-bold text-[#172554] mt-1">
                Identity-First Verification
              </h1>
              <p className="text-xs text-[#64748B] mt-1">
                Customer details remain hidden behind the Privacy Guard until all 4 checks pass (`SIMULATED_MOCK`).
              </p>
            </div>
            <div className="text-right text-xs text-[#64748B]">
              <p className="font-mono text-[#172554] font-semibold">{formatINR(session.amount)}</p>
              <p>{session.visitingBranchCode}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Camera Viewport */}
            <div className="lg:col-span-7 space-y-3">
              <div className="relative aspect-video bg-[#0F172A] rounded-xl overflow-hidden flex items-center justify-center">
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  autoPlay
                  className={`w-full h-full object-cover ${mirrorPreview ? '-scale-x-100' : ''} ${
                    cameraStatus === 'ready' ? 'block' : 'hidden'
                  }`}
                />
                {capturedPreview && cameraStatus !== 'ready' && (
                  <img
                    src={capturedPreview}
                    alt="Captured verification frame"
                    className="w-full h-full object-cover"
                  />
                )}
                {cameraStatus !== 'ready' && !capturedPreview && (
                  <div className="text-center px-4 text-slate-300 space-y-1.5">
                    <CameraOff className="w-8 h-8 mx-auto text-slate-400" />
                    <p className="text-xs font-medium text-white">
                      {cameraError ? cameraError.title : 'Camera Stream Inactive'}
                    </p>
                    <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                      {cameraMessage || 'Select a built-in or external USB webcam and click Start Camera.'}
                    </p>
                  </div>
                )}
              </div>
              <canvas ref={canvasRef} className="hidden" />

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Select camera device"
                  value={selectedDeviceId}
                  onChange={(e) => {
                    setSelectedDeviceId(e.target.value);
                    setPreferredCameraPreference(e.target.value);
                    if (cameraStatus === 'ready' || streamRef.current) void startCamera(e.target.value);
                  }}
                  className="flex-1 min-w-[160px] min-h-[38px] px-2.5 text-xs bg-white border border-[#CBD5E1] rounded-lg"
                >
                  {cameraDevices.length === 0 ? (
                    <option value="">Default camera (permission needed)</option>
                  ) : (
                    cameraDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label}
                        {d.isLikelyExternal ? ' · USB' : ''}
                      </option>
                    ))
                  )}
                </select>
                <button
                  type="button"
                  onClick={() => void enumerateCameras()}
                  disabled={refreshingDevices}
                  className="min-h-[38px] px-2.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] cursor-pointer"
                  title="Refresh cameras"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshingDevices ? 'animate-spin' : ''}`} />
                </button>
                {cameraStatus === 'ready' ? (
                  <>
                    <button
                      type="button"
                      onClick={handleSwitchCamera}
                      className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs cursor-pointer"
                    >
                      <SwitchCamera className="w-3.5 h-3.5" />
                      Switch
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="min-h-[38px] px-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] text-xs font-medium cursor-pointer"
                    >
                      Stop Camera
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg bg-[#172554] text-white text-xs font-medium cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Start Camera
                  </button>
                )}
              </div>
              <p className="text-[11px] text-[#64748B]">
                Permission: {cameraPermission}
                {activeCameraLabel ? ` · ${activeCameraLabel}` : ''}
                {activeVideoDims ? ` (${activeVideoDims.width}×${activeVideoDims.height})` : ''}
              </p>
            </div>

            {/* 4 Individual Verification Status Panels + Privacy Guard */}
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl divide-y divide-[#E2E8F0] text-xs">
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <span className="font-medium text-[#172554]">1. Face Detection Status</span>
                  {statusText(
                    session.faceDetectionStatus === 'PENDING'
                      ? null
                      : session.faceDetectionStatus === 'FACE_DETECTED',
                    'Pending Capture',
                    'Face Detected',
                    session.faceDetectionStatus === 'MULTIPLE_FACES_DETECTED'
                      ? 'Multiple Faces'
                      : 'No Face Detected'
                  )}
                </div>
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <span className="font-medium text-[#172554]">2. Face Matching Status</span>
                  {statusText(
                    session.faceMatchStatus === 'PENDING' ? null : session.faceMatchStatus === 'PASS',
                    'Pending',
                    'MATCH (MOCK)',
                    'MISMATCH'
                  )}
                </div>
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <span className="font-medium text-[#172554]">3. Liveness Status</span>
                  {statusText(
                    session.livenessStatus === 'PENDING' ? null : session.livenessStatus === 'PASS',
                    'Pending',
                    'LIVE (MOCK)',
                    'SPOOF FAIL'
                  )}
                </div>
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <span className="font-medium text-[#172554]">4. Additional Biometric Status</span>
                  {statusText(
                    session.additionalBiometricStatus === 'PENDING'
                      ? null
                      : session.additionalBiometricStatus === 'PASS',
                    'Pending',
                    'MATCH (MOCK)',
                    'FAIL'
                  )}
                </div>
              </div>

              {/* Customer Privacy Guard */}
              <div className="border border-[#E2E8F0] rounded-xl p-3.5 text-xs space-y-1.5">
                <div className="flex items-center gap-1.5 font-semibold text-[#172554]">
                  <Lock className="w-3.5 h-3.5 text-[#2563EB]" />
                  Customer Privacy Guard
                </div>
                {!session.customer ? (
                  <p className="text-[#64748B]">
                    Locked. Customer identity and masked account number appear only after verification passes.
                  </p>
                ) : (
                  <div className="text-[#172554] space-y-0.5">
                    <p className="font-medium">{session.customer.customerNameMasked}</p>
                    <p className="font-mono text-[#64748B]">
                      {session.customer.maskedAccountNumber} · {session.customer.homeBranchCode}
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                <label className="block text-xs font-medium text-[#172554]">
                  Verification Test Scenario (SIMULATED_MOCK)
                </label>
                <select
                  value={scenario}
                  onChange={(e) => setScenario(e.target.value as IdentityScenario)}
                  className="w-full min-h-[38px] px-2.5 text-xs bg-white border border-[#CBD5E1] rounded-lg"
                >
                  <option value="VERIFIED">Pass — All 4 Checks Verified</option>
                  <option value="NO_FACE">Fail — No Face Detected</option>
                  <option value="MULTIPLE_FACES">Fail — Multiple Faces Detected</option>
                  <option value="FACE_MISMATCH">Fail — Face Mismatch</option>
                  <option value="LIVENESS_FAIL">Fail — Liveness Spoof Check</option>
                  <option value="BIOMETRIC_FAIL">Fail — Additional Biometric Adapter</option>
                </select>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleStep2Verify}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[40px] rounded-lg bg-[#172554] hover:bg-[#1E3A8A] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  Run Identity Verification (Simulated)
                </button>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={resetAllSteps}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg border border-[#E2E8F0] bg-white text-xs font-medium text-[#64748B] hover:text-[#172554] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || session.verificationOverall !== 'VERIFIED'}
              onClick={() => void handleProceedToStep3()}
              className="inline-flex items-center gap-2 min-h-[40px] px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <span>Proceed to Home-Branch Check</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* STEP 3: Home-Branch Check with Fault Injection */}
      {currentStep === 3 && session && (
        <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
          <div className="border-b border-[#E2E8F0] pb-4">
            <p className="text-xs font-semibold text-[#2563EB]">STEP 3 OF 5</p>
            <h1 className="text-xl font-bold text-[#172554] mt-1">Home-Branch Check</h1>
            <p className="text-sm text-[#64748B] mt-1">
              Validates account status, cross-branch eligibility (visiting ≠ home branch), and switch availability. Fails closed on outage or timeout.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 space-y-1">
              <p className="text-[#64748B]">Verified Customer (Masked)</p>
              <p className="font-semibold text-[#172554]">{session.customer?.customerNameMasked || '—'}</p>
              <p className="font-mono text-[#64748B]">{session.customer?.maskedAccountNumber || '—'}</p>
            </div>
            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 space-y-1">
              <p className="text-[#64748B]">Home Branch</p>
              <p className="font-semibold text-[#172554]">{session.homeBranchName || session.customer?.homeBranchName || '—'}</p>
              <p className="font-mono text-[#64748B]">{session.homeBranchCode || session.customer?.homeBranchCode || '—'}</p>
            </div>
            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 space-y-1">
              <p className="text-[#64748B]">Check Outcome</p>
              <p
                className={`font-semibold ${
                  session.homeBranchCheckStatus === 'ELIGIBLE'
                    ? 'text-[#16A34A]'
                    : session.homeBranchCheckStatus === 'PENDING'
                    ? 'text-[#D97706]'
                    : 'text-[#DC2626]'
                }`}
              >
                {session.homeBranchCheckStatus}
              </p>
              <p className="text-[#64748B]">{session.customer?.accountStatus || '—'}</p>
            </div>
          </div>

          {session.homeBranchCheckMessage && (
            <div
              className={`rounded-lg px-4 py-3 text-xs border ${
                session.homeBranchCheckStatus === 'ELIGIBLE'
                  ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
              }`}
            >
              {session.homeBranchCheckMessage}
            </div>
          )}

          {/* Fault Injection Controls matching securecross.ai.studio */}
          <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 space-y-3 text-xs">
            <p className="font-semibold text-[#172554]">Fault Injection Demonstration</p>
            <div className="flex flex-wrap gap-5">
              <label className="inline-flex items-center gap-2 text-[#172554]">
                <input
                  type="checkbox"
                  checked={simulateTimeout}
                  onChange={(e) => {
                    setSimulateTimeout(e.target.checked);
                    if (e.target.checked) setSimulateDown(false);
                  }}
                />
                Simulate Switch Timeout (504)
              </label>
              <label className="inline-flex items-center gap-2 text-[#172554]">
                <input
                  type="checkbox"
                  checked={simulateDown}
                  onChange={(e) => {
                    setSimulateDown(e.target.checked);
                    if (e.target.checked) setSimulateTimeout(false);
                  }}
                />
                Simulate Service Down (503)
              </label>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void executeHomeBranchCheck(session.sessionId)}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] font-medium text-[#172554] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              Retry Home-Branch Check
            </button>
          </div>

          <div className="pt-4 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setCurrentStep(2)}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg border border-[#E2E8F0] bg-white text-xs font-medium text-[#64748B] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>
            <button
              type="button"
              disabled={busy || session.homeBranchCheckStatus !== 'ELIGIBLE'}
              onClick={() => setCurrentStep(4)}
              className="inline-flex items-center gap-2 min-h-[40px] px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <span>Proceed to Transaction Security Checks</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* STEP 4: 6-Rule Security Gate & HMAC-SHA256 Token Signing */}
      {currentStep === 4 && session && (
        <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
          <div className="border-b border-[#E2E8F0] pb-4">
            <p className="text-xs font-semibold text-[#2563EB]">STEP 4 OF 5</p>
            <h1 className="text-xl font-bold text-[#172554] mt-1">Security Gate</h1>
            <p className="text-sm text-[#64748B] mt-1">
              Authoritative server-side checks evaluate account eligibility, identity status, balance, configured bank limits, branch jurisdiction, and anti-replay freshness before signing a short-lived single-use token.
            </p>
          </div>

          <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-xl overflow-hidden text-xs">
            {[
              {
                title: '1. Customer Account Eligibility Status',
                detail: `Account status is ${session.customer?.accountStatus || 'UNKNOWN'}`,
                ok: session.customer?.accountStatus === 'ACTIVE',
              },
              {
                title: '2. Multi-Modal Identity Verification (SIMULATED_MOCK)',
                detail: 'Face detection, match, liveness, and secondary biometric adapter verified.',
                ok: session.verificationOverall === 'VERIFIED',
              },
              {
                title: '3. Available Ledger Balance',
                detail: `Available ${formatINR(session.customer?.availableBalance ?? 0)} vs requested ${formatINR(session.amount)}`,
                ok: (session.customer?.availableBalance ?? 0) >= session.amount,
              },
              {
                title: `4. Bank Withdrawal Allowance (Configured: ${formatINR(session.customer?.dailyLimit ?? 0)}/day · ${formatINR(session.customer?.perTransactionLimit ?? 0)}/txn)`,
                detail: `Used today: ${formatINR(session.customer?.usedToday ?? 0)} · Remaining: ${formatINR(session.customer?.remainingAllowance ?? 0)}`,
                ok:
                  session.amount <= (session.customer?.perTransactionLimit ?? 0) &&
                  (session.customer?.usedToday ?? 0) + session.amount <=
                    (session.customer?.dailyLimit ?? 0),
              },
              {
                title: '5. Cross-Branch Jurisdiction & Active Branch Policy',
                detail: `Visiting ${session.visitingBranchCode} ≠ Home ${session.homeBranchCode || '—'}`,
                ok: session.homeBranchCheckStatus === 'ELIGIBLE',
              },
              {
                title: '6. Anti-Replay Nonce & Freshness Protection',
                detail: `Session nonce ${session.nonce} bound for HMAC-SHA256 JTI issuance`,
                ok: true,
              },
            ].map((rule) => (
              <div key={rule.title} className="px-4 py-3.5 flex items-start justify-between gap-4 bg-white">
                <div>
                  <p className="font-semibold text-[#172554]">{rule.title}</p>
                  <p className="text-[#64748B] mt-0.5">{rule.detail}</p>
                </div>
                <span
                  className={`inline-flex items-center gap-1 font-mono font-semibold shrink-0 ${
                    rule.ok ? 'text-[#16A34A]' : 'text-[#DC2626]'
                  }`}
                >
                  {rule.ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                  {rule.ok ? 'PASS' : 'FAIL'}
                </span>
              </div>
            ))}
          </div>

          <div className="pt-4 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setCurrentStep(3)}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg border border-[#E2E8F0] bg-white text-xs font-medium text-[#64748B] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStep4Authorize()}
              className="inline-flex items-center gap-2 min-h-[42px] px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>
                {busy
                  ? 'Issuing Cryptographic Authorization...'
                  : 'Authorize & Sign Withdrawal Token'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* STEP 5: Authorized Cash & Single-Use Token Redemption */}
      {currentStep === 5 && session && (
        <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
          <div className="border-b border-[#E2E8F0] pb-4">
            <p className="text-xs font-semibold text-[#2563EB]">STEP 5 OF 5</p>
            <h1 className="text-xl font-bold text-[#172554] mt-1">Authorized Cash</h1>
            <p className="text-sm text-[#64748B] mt-1">
              Single-use HMAC-SHA256 authorization token issued and bound to branch {session.visitingBranchCode} for {formatINR(session.amount)}.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 space-y-1">
              <p className="text-[#64748B]">Transaction Reference</p>
              <p className="font-mono font-semibold text-[#172554]">{session.transactionRef}</p>
            </div>
            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 space-y-1">
              <p className="text-[#64748B]">Single-Use Token JTI</p>
              <p className="font-mono font-semibold text-[#172554]">{session.tokenJti}</p>
            </div>
            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 space-y-1">
              <p className="text-[#64748B]">Token Expiry</p>
              <p className="font-mono font-semibold text-[#172554]">
                {session.tokenExpiresAt ? new Date(session.tokenExpiresAt).toLocaleTimeString() : '—'}
              </p>
            </div>
          </div>

          {!dispensedInfo ? (
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleStep5Redeem()}
                className="inline-flex items-center gap-2 min-h-[42px] px-5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                <Banknote className="w-4 h-4" />
                <span>
                  {busy
                    ? 'Burning Token & Dispensing...'
                    : 'Redeem Authorization & Dispense Cash'}
                </span>
              </button>
            </div>
          ) : (
            <div className="p-6 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] space-y-3 text-center">
              <CheckCircle2 className="w-10 h-10 text-[#16A34A] mx-auto" />
              <div>
                <h2 className="text-base font-bold text-[#172554]">
                  Simulated Currency Release Completed
                </h2>
                <p className="text-xs text-[#64748B] mt-1 max-w-lg mx-auto">
                  {dispensedInfo.disclaimer} Token <span className="font-mono">{dispensedInfo.tokenJti}</span> has been burned and cannot be reused.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleTestReplay()}
                  className="min-h-[38px] px-4 rounded-lg bg-white border border-[#CBD5E1] text-xs font-medium text-[#172554] hover:bg-[#F8FAFC] cursor-pointer"
                >
                  Test Replay Attack
                </button>
                <button
                  type="button"
                  onClick={onViewAudit}
                  className="min-h-[38px] px-4 rounded-lg bg-white border border-[#CBD5E1] text-xs font-medium text-[#172554] hover:bg-[#F8FAFC] cursor-pointer"
                >
                  View Audit Log
                </button>
                <button
                  type="button"
                  onClick={resetAllSteps}
                  className="min-h-[38px] px-4 rounded-lg bg-[#2563EB] text-white text-xs font-medium hover:bg-[#1D4ED8] cursor-pointer"
                >
                  Start Another Withdrawal
                </button>
              </div>
              {replayResult && (
                <p className="text-xs font-mono text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3 py-2 max-w-lg mx-auto mt-2">
                  {replayResult}
                </p>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
