import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SwitchCamera,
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

type CameraStatus =
  | 'idle'
  | 'starting'
  | 'ready'
  | 'permission_denied'
  | 'no_camera'
  | 'disconnected'
  | 'camera_error';
import {
  pocClient,
  type PocBank,
  type PocBranch,
  type PocWithdrawalRequest,
} from '../lib/pocClient.ts';
import { formatINR } from '../types/domain.ts';

interface PocWithdrawalWorkflowViewProps {
  banks: PocBank[];
  branches: PocBranch[];
  requests: PocWithdrawalRequest[];
  selectedBankId: string;
  selectedVisitingBranchId: string;
  onSelectBank: (bankId: string) => void;
  onSelectVisitingBranch: (branchId: string) => void;
  onOpenBanksManager: () => void;
  onOpenHomeBranchReview: () => void;
  onRefresh: () => Promise<void>;
}

type IdentityScenario = 'PASS' | 'FACE_FAIL' | 'LIVENESS_FAIL' | 'BIOMETRIC_FAIL' | 'MANUAL_REVIEW';

const STATUS_STYLE: Record<PocWithdrawalRequest['status'], string> = {
  'Pending verification': 'text-[#D97706]',
  'Identity verification failed': 'text-[#DC2626]',
  'Awaiting home-branch validation': 'text-[#2563EB]',
  'Awaiting approval': 'text-[#D97706]',
  Approved: 'text-[#16A34A]',
  Rejected: 'text-[#DC2626]',
  Cancelled: 'text-[#64748B]',
  Completed: 'text-[#15803D]',
};

export const PocWithdrawalWorkflowView: React.FC<PocWithdrawalWorkflowViewProps> = ({
  banks,
  branches,
  requests,
  selectedBankId,
  selectedVisitingBranchId,
  onSelectBank,
  onSelectVisitingBranch,
  onOpenBanksManager,
  onOpenHomeBranchReview,
  onRefresh,
}) => {
  // Stage 1 inputs — strictly empty by default (no auto-selected branch or customer data)
  const [customerRef, setCustomerRef] = useState('');
  const [amount, setAmount] = useState('');
  const [customTxnRef, setCustomTxnRef] = useState('');

  // Stage 2 camera state (reusing existing USB-compatible helpers in src/lib/camera.ts)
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
  const [devicesChecked, setDevicesChecked] = useState(false);
  const [identityScenario, setIdentityScenario] = useState<IdentityScenario>('PASS');

  // Stage 3 option
  const [simulateOutage, setSimulateOutage] = useState(false);

  // Active request pointer
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const activeRequest = useMemo(
    () => requests.find((r) => r.requestId === activeRequestId) || null,
    [requests, activeRequestId]
  );

  const activeBanks = useMemo(() => banks.filter((b) => b.status === 'Active'), [banks]);
  const selectedBank = useMemo(
    () => banks.find((b) => b.bankId === selectedBankId) || null,
    [banks, selectedBankId]
  );
  const visitingEligibleBranches = useMemo(
    () =>
      branches.filter(
        (b) =>
          b.bankId === selectedBankId &&
          b.status === 'Active' &&
          b.branchType !== 'Home'
      ),
    [branches, selectedBankId]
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

  const stopCamera = (nextStatus: CameraStatus = 'idle', message = '') => {
    stopStreamTracks();
    setCameraStatus(nextStatus);
    setCameraMessage(message);
    if (nextStatus === 'idle') setCameraError(null);
  };

  const enumerateCameras = async (preferredId?: string): Promise<CameraDeviceOption[]> => {
    const supportErr = getCameraSupportError();
    if (supportErr) {
      setCameraPermission('unsupported');
      setCameraError(supportErr);
      setDevicesChecked(true);
      setCameraDevices([]);
      return [];
    }
    if (typeof navigator.mediaDevices.enumerateDevices !== 'function') {
      setDevicesChecked(true);
      return [];
    }

    setRefreshingDevices(true);
    try {
      const rawDevices = await navigator.mediaDevices.enumerateDevices();
      const normalized = normalizeVideoDevices(rawDevices);
      setCameraDevices(normalized);
      setDevicesChecked(true);

      const hasLabels = normalized.some((d) => !d.label.includes('label hidden until permission granted'));
      if (hasLabels) {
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
    const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    const handleDeviceChange = async () => {
      const updated = await enumerateCameras();
      if (streamRef.current && activeDeviceIdRef.current) {
        const stillPresent = updated.some((d) => d.deviceId === activeDeviceIdRef.current);
        const activeTrack = streamRef.current.getVideoTracks()[0];
        if (!stillPresent || !activeTrack || activeTrack.readyState !== 'live') {
          stopCamera(
            'disconnected',
            'Active camera was disconnected. Reconnect your webcam or pick another camera.'
          );
          setCameraError({
            code: 'NOT_FOUND',
            title: 'Camera disconnected',
            message: 'The active webcam is no longer connected.',
          });
        }
      }
    };
    if (mediaDevices && typeof mediaDevices.addEventListener === 'function') {
      mediaDevices.addEventListener('devicechange', handleDeviceChange);
    }
    return () => {
      if (mediaDevices && typeof mediaDevices.removeEventListener === 'function') {
        mediaDevices.removeEventListener('devicechange', handleDeviceChange);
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
    setCameraMessage('Requesting camera permission and initializing stream...');
    stopStreamTracks();

    const targetDeviceId =
      requestedDeviceId !== undefined ? requestedDeviceId : selectedDeviceId || undefined;
    let stream: MediaStream | null = null;
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia(
          buildVideoConstraints(targetDeviceId, false)
        );
      } catch (primaryErr) {
        if (targetDeviceId && isFallbackEligibleError(primaryErr)) {
          try {
            stream = await navigator.mediaDevices.getUserMedia(
              buildVideoConstraints(targetDeviceId, true)
            );
          } catch (relaxedErr) {
            if (isFallbackEligibleError(relaxedErr)) {
              stream = await navigator.mediaDevices.getUserMedia(
                buildVideoConstraints(undefined, false)
              );
            } else {
              throw relaxedErr;
            }
          }
        } else {
          throw primaryErr;
        }
      }

      setCameraPermission('granted');
      const videoTrack = stream.getVideoTracks()[0];
      if (!videoTrack || !videoTrack.enabled || videoTrack.readyState !== 'live') {
        stream.getTracks().forEach((t) => t.stop());
        throw new Error('Camera returned no live video track.');
      }

      const trackSettings =
        typeof videoTrack.getSettings === 'function' ? videoTrack.getSettings() : {};
      const resolvedDeviceId = trackSettings.deviceId || targetDeviceId || '';
      if (resolvedDeviceId) {
        activeDeviceIdRef.current = resolvedDeviceId;
        setSelectedDeviceId(resolvedDeviceId);
        setPreferredCameraPreference(resolvedDeviceId);
      }
      setMirrorPreview(trackSettings.facingMode === 'user');

      videoTrack.onended = () => {
        stopStreamTracks();
        setCameraStatus('disconnected');
        setCameraMessage('Camera disconnected while streaming.');
        setCameraError({
          code: 'NOT_FOUND',
          title: 'Camera disconnected',
          message: 'The USB webcam track ended unexpectedly.',
        });
        void enumerateCameras();
      };

      streamRef.current = stream;
      const updatedDevices = await enumerateCameras(resolvedDeviceId);
      const matchedDevice = updatedDevices.find((d) => d.deviceId === resolvedDeviceId);
      setActiveCameraLabel(videoTrack.label || matchedDevice?.label || 'Active Video Camera');

      const video = videoRef.current;
      if (!video) {
        stopStreamTracks();
        setCameraStatus('camera_error');
        setCameraMessage('Video viewport element is not mounted.');
        return;
      }
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;

      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(
          () => reject(new Error('Timed out waiting for camera video metadata.')),
          7000
        );
        const onLoaded = () => {
          window.clearTimeout(timeout);
          resolve();
        };
        if (video.readyState >= 1 && video.videoWidth > 0) {
          window.clearTimeout(timeout);
          resolve();
        } else {
          video.addEventListener('loadedmetadata', onLoaded, { once: true });
        }
      });
      await video.play();

      if (
        videoTrack.readyState === 'live' &&
        videoTrack.enabled &&
        video.videoWidth > 0 &&
        video.videoHeight > 0
      ) {
        setActiveVideoDims({ width: video.videoWidth, height: video.videoHeight });
        setCameraStatus('ready');
        setCameraMessage(`Playing ${video.videoWidth}×${video.videoHeight}`);
      } else {
        stopStreamTracks();
        setCameraStatus('camera_error');
        setCameraMessage('Camera opened without sending video frames.');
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
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    setCapturedPreview(dataUrl);
    return dataUrl;
  };

  // Stage actions
  const handleInitiate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const { request } = await pocClient.initiateWithdrawal({
        bankId: selectedBankId,
        visitingBranchId: selectedVisitingBranchId,
        customerRef: customerRef.trim(),
        amount: Number(amount),
        transactionRef: customTxnRef.trim() || undefined,
      });
      setActiveRequestId(request.requestId);
      setCapturedPreview(null);
      await onRefresh();
      setNoticeMsg(`Request ${request.transactionRef} initiated. Proceed to Stage 2 identity verification.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to initiate withdrawal request.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyIdentity = async () => {
    if (!activeRequest) return;
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const frame = cameraStatus === 'ready' ? captureFrame() : null;
      const { request } = await pocClient.verifyIdentity(activeRequest.requestId, {
        scenario: identityScenario,
        frameCaptured: Boolean(frame || capturedPreview),
      });
      await onRefresh();
      if (request.status === 'Identity verification failed') {
        setErrorMsg(request.failureReason || 'Identity verification failed.');
      } else {
        setNoticeMsg('Simulated identity verification passed. Proceed to Stage 3 home-branch validation.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification call failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleValidateHomeBranch = async () => {
    if (!activeRequest) return;
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await fetch(
        `/api/v1/poc/withdrawals/${encodeURIComponent(activeRequest.requestId)}/validate-home-branch`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ simulateOutage }),
        }
      );
      const data = (await res.json()) as { request?: PocWithdrawalRequest; error?: string };
      await onRefresh();
      if (!res.ok || data.request?.homeBranchValidationStatus !== 'VERIFIED') {
        setErrorMsg(
          data.error ||
            data.request?.homeBranchValidationMessage ||
            'Home-branch validation rejected the request.'
        );
      } else {
        setNoticeMsg('Simulated home-branch validation succeeded. Proceed to Stage 4 risk checks.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Home-branch adapter request failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunRiskChecks = async () => {
    if (!activeRequest) return;
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const { request } = await pocClient.runRiskChecks(activeRequest.requestId);
      await onRefresh();
      if (request.status === 'Rejected') {
        setErrorMsg(request.failureReason || 'Request blocked by transaction risk checks.');
      } else {
        setNoticeMsg(
          `Risk checks passed (${request.riskOverall}). Request submitted to the separate Home Branch Review queue.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Risk check execution failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleComplete = async () => {
    if (!activeRequest) return;
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await pocClient.completeRequest(activeRequest.requestId);
      await onRefresh();
      setNoticeMsg('Marked Completed (SIMULATED ONLY — no physical cash was moved or dispensed).');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to mark completed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    if (!activeRequest) return;
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await pocClient.cancelRequest(activeRequest.requestId);
      await onRefresh();
      setNoticeMsg('Withdrawal request cancelled.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to cancel request.');
    } finally {
      setBusy(false);
    }
  };

  const startFreshRequest = () => {
    setActiveRequestId(null);
    setErrorMsg(null);
    setNoticeMsg(null);
    setCapturedPreview(null);
    setCustomTxnRef('');
  };

  const stageStep = useMemo(() => {
    if (!activeRequest) return 1;
    if (activeRequest.status === 'Pending verification' || activeRequest.status === 'Identity verification failed') return 2;
    if (
      activeRequest.status === 'Awaiting home-branch validation' &&
      activeRequest.homeBranchValidationStatus !== 'VERIFIED'
    )
      return 3;
    if (
      activeRequest.status === 'Awaiting home-branch validation' &&
      activeRequest.homeBranchValidationStatus === 'VERIFIED'
    )
      return 4;
    if (activeRequest.status === 'Awaiting approval') return 5;
    return 6;
  }, [activeRequest]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#172554]">
            New Cross-Branch Withdrawal
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Exact 6-stage cardless cash withdrawal workflow at a participating non-home branch. Biometric adapter and core-banking validation are simulated for POC testing.
          </p>
        </div>
        {activeRequest && (
          <button
            type="button"
            onClick={startFreshRequest}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs font-medium text-[#172554] cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            New Request
          </button>
        )}
      </div>

      {/* 6-Stage Progress Bar */}
      <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
          {[
            { n: 1, label: 'Branch Initiation' },
            { n: 2, label: 'Identity Check' },
            { n: 3, label: 'Home Validation' },
            { n: 4, label: 'Risk Checks' },
            { n: 5, label: 'Home Approval' },
            { n: 6, label: 'Final Status' },
          ].map(({ n, label }) => {
            const done = stageStep > n || activeRequest?.status === 'Completed';
            const current = stageStep === n && activeRequest?.status !== 'Completed';
            return (
              <div
                key={n}
                className={`rounded-lg px-3 py-2 border flex items-center gap-2 ${
                  done
                    ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                    : current
                    ? 'bg-[#EFF6FF] border-[#93C5FD] text-[#1D4ED8] font-semibold'
                    : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B]'
                }`}
              >
                <span className="font-mono text-[11px] font-bold">{n}.</span>
                <span className="truncate">{label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {activeBanks.length === 0 && !activeRequest && (
        <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-[#92400E]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">No participating bank configured yet</p>
              <p className="mt-0.5">
                Register a bank and add at least one Visiting/Both branch and one Home/Both branch before initiating a withdrawal. No fictional banks are preloaded.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenBanksManager}
            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#2563EB] text-white text-xs font-medium cursor-pointer shrink-0"
          >
            Configure Banks &amp; Branches
          </button>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] rounded-xl px-4 py-3 text-sm flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {noticeMsg && (
        <div
          role="status"
          className="bg-[#F0FDF4] border border-[#BBF7D0] text-[#166534] rounded-xl px-4 py-3 text-sm flex items-start gap-2.5"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{noticeMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Main Workflow Column */}
        <div className="lg:col-span-8 space-y-5">
          {/* STAGE 1: Initiation */}
          <section className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#172554]">
                Stage 1 · Visiting Branch Initiation
              </h2>
              {activeRequest && (
                <span className="font-mono text-xs text-[#64748B]">{activeRequest.transactionRef}</span>
              )}
            </div>

            {!activeRequest ? (
              <form onSubmit={handleInitiate} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="poc-bank" className="block text-xs font-medium text-[#172554] mb-1">
                      Participating Bank
                    </label>
                    <select
                      id="poc-bank"
                      required
                      value={selectedBankId}
                      onChange={(e) => {
                        onSelectBank(e.target.value);
                        onSelectVisitingBranch('');
                      }}
                      className="w-full min-h-[42px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg"
                    >
                      <option value="">Select bank...</option>
                      {activeBanks.map((b) => (
                        <option key={b.bankId} value={b.bankId}>
                          {b.tradeName} ({b.swiftBic})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="poc-branch" className="block text-xs font-medium text-[#172554] mb-1">
                      Visiting (Non-Home) Branch
                    </label>
                    <select
                      id="poc-branch"
                      required
                      disabled={!selectedBankId}
                      value={selectedVisitingBranchId}
                      onChange={(e) => onSelectVisitingBranch(e.target.value)}
                      className="w-full min-h-[42px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg disabled:bg-[#F8FAFC]"
                    >
                      <option value="">Select visiting branch...</option>
                      {visitingEligibleBranches.map((br) => (
                        <option key={br.branchId} value={br.branchId}>
                          {br.branchName} ({br.branchCode})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="poc-cust-ref" className="block text-xs font-medium text-[#172554] mb-1">
                      Customer ID Reference
                    </label>
                    <input
                      id="poc-cust-ref"
                      type="text"
                      required
                      value={customerRef}
                      onChange={(e) => setCustomerRef(e.target.value.toUpperCase())}
                      placeholder="Enter reference (e.g. SYN-...)"
                      className="w-full min-h-[42px] px-3 text-sm font-mono uppercase border border-[#CBD5E1] rounded-lg"
                    />
                  </div>

                  <div>
                    <label htmlFor="poc-amount" className="block text-xs font-medium text-[#172554] mb-1">
                      Withdrawal Amount (INR)
                    </label>
                    <input
                      id="poc-amount"
                      type="number"
                      min="1"
                      step="1"
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="Enter amount"
                      className="w-full min-h-[42px] px-3 text-sm tabular-nums border border-[#CBD5E1] rounded-lg"
                    />
                    {selectedBank && (
                      <p className="text-[11px] text-[#64748B] mt-1">
                        Configured bank limits: {formatINR(selectedBank.withdrawalPolicy.perTransactionLimit)}/txn ·{' '}
                        {formatINR(selectedBank.withdrawalPolicy.dailyLimit)}/day
                      </p>
                    )}
                  </div>

                  <div className="sm:col-span-2">
                    <label htmlFor="poc-txn-ref" className="block text-xs font-medium text-[#64748B] mb-1">
                      Transaction Reference (Optional — reuse an existing ref to test duplicate blocking)
                    </label>
                    <input
                      id="poc-txn-ref"
                      type="text"
                      value={customTxnRef}
                      onChange={(e) => setCustomTxnRef(e.target.value.toUpperCase())}
                      placeholder="Leave blank to auto-generate unique reference"
                      className="w-full min-h-[40px] px-3 text-xs font-mono uppercase border border-[#CBD5E1] rounded-lg"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy || !selectedBankId || !selectedVisitingBranchId}
                  className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium disabled:opacity-50 cursor-pointer"
                >
                  Initiate Withdrawal Request
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <span className="text-[#64748B]">Bank</span>
                  <p className="font-semibold text-[#172554] mt-0.5">{activeRequest.bankName}</p>
                </div>
                <div>
                  <span className="text-[#64748B]">Visiting Branch</span>
                  <p className="font-semibold text-[#172554] mt-0.5">{activeRequest.visitingBranchCode}</p>
                </div>
                <div>
                  <span className="text-[#64748B]">Customer Ref</span>
                  <p className="font-mono font-semibold text-[#172554] mt-0.5">
                    {activeRequest.customerRefInput}
                  </p>
                </div>
                <div>
                  <span className="text-[#64748B]">Amount</span>
                  <p className="font-semibold text-[#172554] tabular-nums mt-0.5">
                    {formatINR(activeRequest.amount)}
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* STAGE 2: Combined Identity Verification (Face + Liveness + Mock Biometric) */}
          <section className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#172554]">
                  Stage 2 · Identity Verification (Face + Liveness + Biometric Mock Adapter)
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  All three checks are combined into one mandatory stage. Biometric matching is explicitly simulated (`SIMULATED_MOCK`).
                </p>
              </div>
              {activeRequest && (
                <span className="text-xs font-semibold text-[#172554]">
                  Status: {activeRequest.identityStatus}
                </span>
              )}
            </div>

            {/* External USB-compatible Camera Viewport */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
              <div className="md:col-span-7 space-y-2.5">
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
                    <div className="text-center px-4 py-6 text-slate-300 space-y-2">
                      <CameraOff className="w-8 h-8 mx-auto text-slate-400" />
                      <p className="text-xs font-medium text-white">
                        {cameraError ? cameraError.title : 'Camera Stream Inactive'}
                      </p>
                      <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                        {cameraMessage ||
                          (devicesChecked && cameraDevices.length === 0
                            ? 'No video devices detected yet. Click Start Camera to prompt permission.'
                            : 'Select a webcam (built-in or external USB) and click Start Camera.')}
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
                      if (cameraStatus === 'ready' || streamRef.current) {
                        void startCamera(e.target.value);
                      }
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
                    title="Refresh camera list"
                    className="min-h-[38px] px-2.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] cursor-pointer"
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
                        onClick={() => stopCamera('idle')}
                        className="min-h-[38px] px-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] text-xs font-medium cursor-pointer"
                      >
                        Stop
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

              <div className="md:col-span-5 space-y-3">
                <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-3 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-[#64748B]">Face Verification</span>
                    <span className="font-mono font-semibold text-[#172554]">
                      {activeRequest?.faceResult || 'PENDING'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#64748B]">Liveness Detection</span>
                    <span className="font-mono font-semibold text-[#172554]">
                      {activeRequest?.livenessResult || 'PENDING'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#64748B]">Biometric (Mock Adapter)</span>
                    <span className="font-mono font-semibold text-[#172554]">
                      {activeRequest?.biometricResult || 'PENDING'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded p-2">
                    SIMULATED_MOCK: Real face-matching (InsightFace/ArcFace) and anti-spoofing SDKs are not connected in this prototype.
                  </p>
                </div>

                {activeRequest?.status === 'Pending verification' && (
                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-xs font-medium text-[#172554] mb-1">
                        Simulated Verification Outcome
                      </label>
                      <select
                        value={identityScenario}
                        onChange={(e) => setIdentityScenario(e.target.value as IdentityScenario)}
                        className="w-full min-h-[38px] px-2.5 text-xs bg-white border border-[#CBD5E1] rounded-lg"
                      >
                        <option value="PASS">Pass (Face + Liveness + Biometric Mock)</option>
                        <option value="FACE_FAIL">Fail — Face Mismatch</option>
                        <option value="LIVENESS_FAIL">Fail — Liveness Spoof Check</option>
                        <option value="BIOMETRIC_FAIL">Fail — Mock Biometric Adapter</option>
                        <option value="MANUAL_REVIEW">Requires Manual Review (Blocked)</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleVerifyIdentity}
                      className="w-full inline-flex items-center justify-center gap-1.5 min-h-[40px] rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      Run Combined Identity Check (Simulated)
                    </button>
                  </div>
                )}

                {activeRequest?.status === 'Identity verification failed' && (
                  <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-3 text-xs text-[#DC2626] space-y-1">
                    <p className="font-semibold">Blocked at Stage 2</p>
                    <p>{activeRequest.failureReason}</p>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* STAGE 3: Home-Branch Validation */}
          {activeRequest &&
            activeRequest.status === 'Awaiting home-branch validation' &&
            activeRequest.homeBranchValidationStatus !== 'VERIFIED' && (
              <section className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
                <h2 className="text-base font-semibold text-[#172554]">
                  Stage 3 · Home-Branch Identity &amp; Account Validation (Simulated)
                </h2>
                <p className="text-xs text-[#64748B]">
                  Validates customer existence, home-branch relationship, account status, and cross-branch eligibility through a simulated core-banking adapter. Unknown customers are rejected with a warning.
                </p>
                <label className="inline-flex items-center gap-2 text-xs text-[#172554]">
                  <input
                    type="checkbox"
                    checked={simulateOutage}
                    onChange={(e) => setSimulateOutage(e.target.checked)}
                  />
                  Simulate home-branch adapter outage (verifies fail-closed behavior)
                </label>
                <div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleValidateHomeBranch}
                    className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                  >
                    Validate with Home Branch (Simulated)
                  </button>
                </div>
              </section>
            )}

          {/* STAGE 4: Transaction Risk Checks & Submit */}
          {activeRequest &&
            activeRequest.status === 'Awaiting home-branch validation' &&
            activeRequest.homeBranchValidationStatus === 'VERIFIED' && (
              <section className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
                <h2 className="text-base font-semibold text-[#172554]">
                  Stage 4 · Transaction Risk Checks &amp; Submit for Approval
                </h2>
                <p className="text-xs text-[#64748B]">
                  Evaluates account eligibility, simulated balance, bank-configured per-transaction &amp; daily limits, duplicate request detection, and branch status before routing to the Home Branch Review queue.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRunRiskChecks}
                  className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium disabled:opacity-50 cursor-pointer"
                >
                  Run Risk Checks &amp; Submit to Home Branch
                  <ArrowRight className="w-4 h-4" />
                </button>
              </section>
            )}

          {/* Risk Check Breakdown Table (after execution) */}
          {activeRequest && activeRequest.riskChecks.length > 0 && (
            <section className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#172554]">Transaction Risk Checks</h3>
                <span className="font-mono text-xs font-semibold text-[#172554]">
                  Overall: {activeRequest.riskOverall}
                </span>
              </div>
              <div className="divide-y divide-[#F1F5F9]">
                {activeRequest.riskChecks.map((chk) => (
                  <div key={chk.checkKey} className="px-5 py-3 flex items-start justify-between gap-3 text-xs">
                    <div>
                      <p className="font-medium text-[#172554]">{chk.label}</p>
                      <p className="text-[#64748B] mt-0.5">{chk.detail}</p>
                    </div>
                    <span
                      className={`font-mono font-semibold shrink-0 ${
                        chk.status === 'PASS'
                          ? 'text-[#16A34A]'
                          : chk.status === 'REVIEW'
                          ? 'text-[#D97706]'
                          : 'text-[#DC2626]'
                      }`}
                    >
                      {chk.status}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* STAGE 5 & 6: Status Reflection (NO inline approval controls inside visiting view!) */}
          {activeRequest &&
            (activeRequest.status === 'Awaiting approval' ||
              activeRequest.status === 'Approved' ||
              activeRequest.status === 'Rejected' ||
              activeRequest.status === 'Completed' ||
              activeRequest.status === 'Cancelled') && (
              <section className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-[#172554]">
                    {activeRequest.status === 'Awaiting approval'
                      ? 'Stage 5 · Submitted to Home Branch'
                      : 'Stage 6 · Final Request Status'}
                  </h2>
                  <span className={`text-sm font-semibold ${STATUS_STYLE[activeRequest.status]}`}>
                    {activeRequest.status}
                  </span>
                </div>

                {activeRequest.status === 'Awaiting approval' && (
                  <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-lg p-4 text-xs text-[#92400E] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2">
                      <Clock className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold">Pending review at Home Branch ({activeRequest.homeBranchCode})</p>
                        <p className="mt-0.5">
                          Approval controls are intentionally separated from the visiting-branch screen. Switch to Home Branch Review to approve or reject this request.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenHomeBranchReview}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#2563EB] text-white text-xs font-medium cursor-pointer shrink-0"
                    >
                      Open Home Branch Review
                    </button>
                  </div>
                )}

                {activeRequest.status === 'Approved' && (
                  <div className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg p-4 space-y-3 text-xs text-[#166534]">
                    <p className="font-semibold">
                      Simulated Approval Received from {activeRequest.decisionByRef}
                    </p>
                    <p>
                      Note: Approval does NOT represent physical cash disbursement. Confirm simulated cash handover below to transition to Completed.
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleComplete}
                      className="min-h-[40px] px-4 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-medium cursor-pointer"
                    >
                      Confirm Simulated Cash Disbursement (Complete)
                    </button>
                  </div>
                )}

                {activeRequest.status === 'Rejected' && (
                  <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-4 text-xs text-[#DC2626] flex items-start gap-2">
                    <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">Request Rejected</p>
                      <p className="mt-0.5">{activeRequest.decisionReason || activeRequest.failureReason}</p>
                      {activeRequest.decisionTimestamp && (
                        <p className="font-mono text-[11px] mt-1">
                          Decided: {new Date(activeRequest.decisionTimestamp).toLocaleString()}
                          {activeRequest.decisionByRef ? ` by ${activeRequest.decisionByRef}` : ''}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {activeRequest.status === 'Completed' && (
                  <div className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg p-4 text-xs text-[#166534] space-y-1">
                    <p className="font-semibold">Completed (SIMULATED ONLY)</p>
                    <p>{activeRequest.disbursementNote}</p>
                    <p className="font-mono text-[11px]">
                      Completed at {activeRequest.completedAt ? new Date(activeRequest.completedAt).toLocaleString() : '—'}
                    </p>
                  </div>
                )}
              </section>
            )}

          {activeRequest &&
            activeRequest.status !== 'Completed' &&
            activeRequest.status !== 'Rejected' &&
            activeRequest.status !== 'Cancelled' && (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCancel}
                  className="text-xs font-medium text-[#DC2626] hover:underline cursor-pointer"
                >
                  Cancel this withdrawal request
                </button>
              </div>
            )}
        </div>

        {/* Right Column: Customer Identification & Privacy Guard + Recent Request Picker */}
        <aside className="lg:col-span-4 space-y-5">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#172554]">
              <Lock className="w-4 h-4 text-[#2563EB]" />
              Customer Identification &amp; Privacy Guard
            </div>
            {!activeRequest || activeRequest.homeBranchValidationStatus !== 'VERIFIED' ? (
              <div className="bg-[#F8FAFC] border border-dashed border-[#CBD5E1] rounded-lg p-4 text-xs text-[#64748B] space-y-1">
                <p className="font-medium text-[#172554]">Details masked until verified</p>
                <p>
                  No customer profile or account number is displayed until Stage 2 identity verification and Stage 3 home-branch validation both succeed.
                </p>
              </div>
            ) : (
              <div className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#64748B]">Customer (Masked)</span>
                  <span className="font-medium text-[#172554]">{activeRequest.customerNameMasked}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#64748B]">Account</span>
                  <span className="font-mono text-[#172554]">{activeRequest.maskedAccountNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#64748B]">Account Status</span>
                  <span className="font-semibold text-[#16A34A]">{activeRequest.accountStatus}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#64748B]">Home Branch</span>
                  <span className="font-medium text-[#172554]">{activeRequest.homeBranchCode}</span>
                </div>
                <p className="text-[11px] text-[#64748B] pt-2 border-t border-[#F1F5F9]">
                  Synthetic test record · Masked account identifier enforced.
                </p>
              </div>
            )}
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#172554]">Recent Requests</h3>
            {requests.length === 0 ? (
              <p className="text-xs text-[#64748B]">
                No withdrawal requests initiated yet.
              </p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {requests.slice(0, 10).map((r) => (
                  <button
                    key={r.requestId}
                    type="button"
                    onClick={() => {
                      setActiveRequestId(r.requestId);
                      setErrorMsg(null);
                      setNoticeMsg(null);
                    }}
                    className={`w-full text-left rounded-lg border px-3 py-2.5 text-xs transition-colors cursor-pointer ${
                      activeRequestId === r.requestId
                        ? 'bg-[#EFF6FF] border-[#93C5FD]'
                        : 'bg-white border-[#E2E8F0] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#172554] truncate">
                        {r.transactionRef}
                      </span>
                      <span className="font-semibold text-[#172554] tabular-nums">
                        {formatINR(r.amount)}
                      </span>
                    </div>
                    <p className={`font-medium mt-0.5 ${STATUS_STYLE[r.status]}`}>{r.status}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
