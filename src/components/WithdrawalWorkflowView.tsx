import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Camera,
  CameraOff,
  CheckCircle2,
  ChevronDown,
  Lock,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  SwitchCamera,
  XCircle,
} from 'lucide-react';
import {
  PROTOTYPE_DAILY_LIMIT_INR,
  formatINR,
  generateSafeId,
  type DirectoryBranch,
  type WithdrawalApplication,
  type WithdrawalTransaction,
} from '../types/domain.ts';
import {
  appendSecurityAuditEvent,
  createWithdrawalApplication,
  createWithdrawalTransaction,
  finalizeWithdrawalApplication,
  updateWithdrawalTransaction,
} from '../lib/apiRepo.ts';
import { resolveApiBaseUrl } from '../lib/notifications.ts';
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
import { SYNTHETIC_CUSTOMERS } from '../lib/syntheticData.ts';
import { StatusText } from './StatusText.tsx';

export type DynamicBranchOption = DirectoryBranch & { bankName: string };

interface WithdrawalWorkflowViewProps {
  operatorUid: string;
  operatorEmail: string;
  isAdmin: boolean;
  branches: DynamicBranchOption[];
  branchesLoading: boolean;
  branchesError: string | null;
  selectedBranchId: string;
  onSelectBranch: (branchId: string) => void;
  onOpenBanksDirectory: () => void;
  withdrawalApplications: WithdrawalApplication[];
  onRefreshData: () => Promise<void>;
}

type CameraStatus =
  | 'idle'
  | 'starting'
  | 'ready'
  | 'permission_denied'
  | 'no_camera'
  | 'disconnected'
  | 'camera_error';

type MockScenario =
  | 'MODELS_NOT_CONFIGURED'
  | 'SIMULATED_PASS'
  | 'NO_FACE'
  | 'MULTIPLE_FACES'
  | 'FACE_MISMATCH'
  | 'LIVENESS_FAIL'
  | 'BIOMETRIC_FAIL'
  | 'UNKNOWN_CUSTOMER';

interface VerifiedCustomerSummary {
  customerId: string;
  customerRef: string;
  customerName: string;
  maskedAccountNumber: string;
  accountType: string;
  accountStatus: string;
  homeBankName: string;
  homeBranchId: string;
  homeBranchCode: string;
  homeBranchName: string;
  dailyLimitPolicy: number;
  availableBalance: number;
  riskStatus: 'LOW' | 'ELEVATED';
}

export const WithdrawalWorkflowView: React.FC<WithdrawalWorkflowViewProps> = ({
  operatorUid,
  operatorEmail,
  branches,
  branchesLoading,
  branchesError,
  selectedBranchId,
  onSelectBranch,
  onOpenBanksDirectory,
  withdrawalApplications,
  onRefreshData,
}) => {
  const apiBase = resolveApiBaseUrl();

  // Branch selector state
  const [branchSearch, setBranchSearch] = useState('');
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);

  // Amount & verification options
  const [amountInput, setAmountInput] = useState('');
  const [devModeEnabled, setDevModeEnabled] = useState(false);
  const [scenario, setScenario] = useState<MockScenario>('MODELS_NOT_CONFIGURED');
  const [devCustomerId, setDevCustomerId] = useState(SYNTHETIC_CUSTOMERS[0]?.id || 'cust-1001');
  const [simulateHomeTimeout, setSimulateHomeTimeout] = useState(false);
  const [simulateFrozenAccount, setSimulateFrozenAccount] = useState(false);

  // Camera state — video element stays permanently mounted in DOM
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const isStartingCameraRef = useRef(false);
  const activeDeviceIdRef = useRef('');
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('idle');
  const [cameraPermission, setCameraPermission] = useState<CameraPermissionState>(() =>
    getCameraSupportError() ? 'unsupported' : 'prompt'
  );
  const [cameraDevices, setCameraDevices] = useState<CameraDeviceOption[]>([]);
  const [devicesChecked, setDevicesChecked] = useState(false);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(() => getPreferredCameraPreference());
  const [activeCameraLabel, setActiveCameraLabel] = useState('');
  const [activeVideoDims, setActiveVideoDims] = useState<{ width: number; height: number } | null>(null);
  const [mirrorPreview, setMirrorPreview] = useState(false);
  const [cameraStreamInitialized, setCameraStreamInitialized] = useState(false);
  const [cameraError, setCameraError] = useState<CameraErrorInfo | null>(null);
  const [cameraMessage, setCameraMessage] = useState<string>('');
  const [capturedPreview, setCapturedPreview] = useState<string | null>(null);
  const [refreshingDevices, setRefreshingDevices] = useState(false);

  // Session & Verification state
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [verificationBusy, setVerificationBusy] = useState(false);
  const [verificationStatus, setVerificationStatus] = useState<string>('NOT_STARTED');
  const [verificationMessage, setVerificationMessage] = useState<string>('');
  const [faceDetectionResult, setFaceDetectionResult] = useState<'PENDING' | 'DETECTED' | 'NOT_DETECTED' | 'MULTIPLE_FACES'>('PENDING');
  const [faceResult, setFaceResult] = useState<'PENDING' | 'PASS' | 'FAIL' | 'NOT_CONFIGURED'>('PENDING');
  const [livenessResult, setLivenessResult] = useState<'PENDING' | 'PASS' | 'FAIL' | 'NOT_CONFIGURED'>('PENDING');
  const [biometricResult, setBiometricResult] = useState<'PENDING' | 'PASS' | 'FAIL' | 'NOT_CONFIGURED'>('PENDING');
  const [verificationFailed, setVerificationFailed] = useState(false);

  // Verified customer (strictly null until combined verification + home branch succeed!)
  const [verifiedCustomer, setVerifiedCustomer] = useState<VerifiedCustomerSummary | null>(null);
  const [homeBranchStatus, setHomeBranchStatus] = useState<'UNVERIFIED' | 'VERIFIED' | 'FAILED'>('UNVERIFIED');
  const [homeBranchMessage, setHomeBranchMessage] = useState<string>('Home branch not yet verified.');

  // Active withdrawal application + final auth state
  const [activeAppId, setActiveAppId] = useState<string | null>(null);
  const [submittingApp, setSubmittingApp] = useState(false);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authTokenJti, setAuthTokenJti] = useState<string | null>(null);
  const [activeTxId, setActiveTxId] = useState<string | null>(null);
  const [finalMessage, setFinalMessage] = useState<string | null>(null);
  const [finalError, setFinalError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const selectedBranch = useMemo(
    () => branches.find((b) => b.branchId === selectedBranchId) || null,
    [branches, selectedBranchId]
  );

  const filteredBranches = useMemo(() => {
    const q = branchSearch.trim().toLowerCase();
    if (!q) return branches;
    return branches.filter(
      (b) =>
        b.branchName.toLowerCase().includes(q) ||
        b.branchCode.toLowerCase().includes(q) ||
        b.city.toLowerCase().includes(q) ||
        b.bankName.toLowerCase().includes(q)
    );
  }, [branches, branchSearch]);

  const activeApplication = useMemo(
    () => withdrawalApplications.find((a) => a.applicationId === activeAppId) || null,
    [withdrawalApplications, activeAppId]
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
    setCameraStreamInitialized(false);
    setActiveVideoDims(null);
    setActiveCameraLabel('');
  };

  const stopCamera = (nextStatus: CameraStatus = 'idle', message = '') => {
    stopStreamTracks();
    setCameraStatus(nextStatus);
    setCameraMessage(message);
    if (nextStatus === 'idle') {
      setCameraError(null);
    }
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
    // Check existing permission state silently & list devices if already permitted
    void enumerateCameras();

    const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    const handleDeviceChange = async () => {
      const updated = await enumerateCameras();
      // If active stream device was unplugged, report disconnection accurately
      if (streamRef.current && activeDeviceIdRef.current) {
        const stillPresent = updated.some((d) => d.deviceId === activeDeviceIdRef.current);
        const activeTrack = streamRef.current.getVideoTracks()[0];
        if (!stillPresent || !activeTrack || activeTrack.readyState !== 'live') {
          stopCamera(
            'disconnected',
            'Active camera was disconnected. Reconnect your webcam or pick another camera and click Start Camera.'
          );
          setCameraError({
            code: 'NOT_FOUND',
            title: 'Camera disconnected',
            message: 'The active webcam is no longer connected. Select another available camera or reconnect it.',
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

    // Stop any previous stream before opening a new one to prevent duplicate streams / device busy errors
    stopStreamTracks();

    const targetDeviceId =
      requestedDeviceId !== undefined ? requestedDeviceId : selectedDeviceId || undefined;

    let stream: MediaStream | null = null;
    try {
      // Request with universal USB-compatible constraints first (no forced facingMode: 'user')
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

      // Mirror preview only when camera explicitly reports user-facing (prevents flipping external USB webcams)
      setMirrorPreview(trackSettings.facingMode === 'user');

      // Handle live physical disconnection (e.g. USB webcam unplugged mid-stream)
      videoTrack.onended = () => {
        stopStreamTracks();
        setCameraStatus('disconnected');
        setCameraMessage('Camera disconnected while streaming. Reconnect your webcam or select another camera.');
        setCameraError({
          code: 'NOT_FOUND',
          title: 'Camera disconnected',
          message: 'The USB webcam track ended unexpectedly.',
        });
        void enumerateCameras();
      };

      streamRef.current = stream;
      setCameraStreamInitialized(true);

      // Re-enumerate AFTER permission is granted so external USB webcam labels & IDs are unlocked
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

      // Verify track is STILL live and video element has real frame dimensions
      if (
        videoTrack.readyState === 'live' &&
        videoTrack.enabled &&
        video.videoWidth > 0 &&
        video.videoHeight > 0
      ) {
        setActiveVideoDims({ width: video.videoWidth, height: video.videoHeight });
        setCameraStatus('ready');
        setCameraMessage(
          `Playing ${video.videoWidth}×${video.videoHeight}${videoTrack.label ? ` · ${videoTrack.label}` : ''}`
        );
      } else {
        stopStreamTracks();
        setCameraStatus('camera_error');
        setCameraMessage('Camera connected but did not produce active video dimensions.');
        setCameraError({
          code: 'EMPTY_DIMENSIONS',
          title: 'Empty video stream',
          message: 'The camera opened without sending video frames. Check privacy shutters or retry.',
        });
      }
    } catch (err) {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      stopStreamTracks();
      const info = classifyCameraError(err);
      setCameraError(info);
      if (info.permissionState) {
        setCameraPermission(info.permissionState);
      }
      if (info.code === 'NOT_ALLOWED') {
        setCameraStatus('permission_denied');
      } else if (info.code === 'NOT_FOUND') {
        setCameraStatus('no_camera');
      } else {
        setCameraStatus('camera_error');
      }
      setCameraMessage(info.message);
    } finally {
      isStartingCameraRef.current = false;
    }
  };

  const handleCameraSelectChange = async (nextDeviceId: string) => {
    setSelectedDeviceId(nextDeviceId);
    setPreferredCameraPreference(nextDeviceId);
    if (cameraStatus === 'ready' || cameraStatus === 'starting' || streamRef.current) {
      await startCamera(nextDeviceId);
    }
  };

  const handleSwitchCamera = async () => {
    const latest = cameraDevices.length > 1 ? cameraDevices : await enumerateCameras();
    const nextId = chooseNextCameraId(latest, activeDeviceIdRef.current || selectedDeviceId);
    if (nextId) {
      await startCamera(nextId);
    } else if (latest.length === 1) {
      await startCamera(latest[0].deviceId);
    } else {
      await startCamera();
    }
  };

  const resetWorkflow = () => {
    setSessionId(null);
    setVerificationStatus('NOT_STARTED');
    setVerificationMessage('');
    setFaceDetectionResult('PENDING');
    setFaceResult('PENDING');
    setLivenessResult('PENDING');
    setBiometricResult('PENDING');
    setVerificationFailed(false);
    setVerifiedCustomer(null);
    setHomeBranchStatus('UNVERIFIED');
    setHomeBranchMessage('Home branch not yet verified.');
    setCapturedPreview(null);
    setActiveAppId(null);
    setAuthToken(null);
    setAuthTokenJti(null);
    setActiveTxId(null);
    setFinalMessage(null);
    setFinalError(null);
  };

  const captureFrameDataUrl = (): string | null => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || cameraStatus !== 'ready' || video.videoWidth === 0) return null;
    canvas.width = Math.min(video.videoWidth, 640);
    canvas.height = Math.round((video.videoHeight / video.videoWidth) * canvas.width);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8);
  };

  const handleRunVerification = async () => {
    setFinalError(null);
    setFinalMessage(null);
    const amount = Number(amountInput);

    if (!selectedBranch) {
      setVerificationMessage('Select a visiting branch from approved directory banks first.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > PROTOTYPE_DAILY_LIMIT_INR) {
      setVerificationMessage(
        `Enter a valid withdrawal amount between ₹1 and ${formatINR(PROTOTYPE_DAILY_LIMIT_INR)}.`
      );
      return;
    }

    setVerificationBusy(true);
    setVerificationFailed(false);
    setVerifiedCustomer(null);
    setHomeBranchStatus('UNVERIFIED');
    setHomeBranchMessage('Home branch not yet verified.');

    try {
      // Capture in-memory preview frame if camera is live (never auto-saved, never logged)
      const frameBase64 = captureFrameDataUrl();
      if (frameBase64) {
        setCapturedPreview(frameBase64);
      }

      // 1. Create backend verification session
      const createResp = await fetch(`${apiBase}/api/v1/verification/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerUid: operatorUid,
          visitingBranchId: selectedBranch.branchId,
          requestedAmount: amount,
        }),
      });
      const createJson = (await createResp.json()) as { sessionId?: string; error?: string };
      if (!createResp.ok || !createJson.sessionId) {
        throw new Error(createJson.error || 'Could not start verification session.');
      }
      setSessionId(createJson.sessionId);

      // 2. Submit frame + explicit mode to server-side verification endpoint
      const effectiveScenario = devModeEnabled ? scenario : 'MODELS_NOT_CONFIGURED';
      const faceResp = await fetch(`${apiBase}/api/v1/verification/sessions/${createJson.sessionId}/face`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerUid: operatorUid,
          frameBase64: frameBase64 || undefined,
          simulateScenario: effectiveScenario,
          devCustomerId,
        }),
      });
      const faceJson = (await faceResp.json()) as {
        status: string;
        faceDetectionResult?: 'PENDING' | 'DETECTED' | 'NOT_DETECTED' | 'MULTIPLE_FACES';
        faceMatchingResult: 'PENDING' | 'NOT_CONFIGURED' | 'PASS' | 'FAIL';
        livenessResult: 'PENDING' | 'NOT_CONFIGURED' | 'PASS' | 'FAIL';
        additionalBiometricResult: 'PENDING' | 'NOT_CONFIGURED' | 'PASS' | 'FAIL';
        verified: boolean;
        message: string;
        reasonCode?: string;
      };

      setVerificationStatus(faceJson.status);
      setFaceDetectionResult(faceJson.faceDetectionResult || (frameBase64 ? 'DETECTED' : 'NOT_DETECTED'));
      setFaceResult(faceJson.faceMatchingResult === 'PENDING' ? 'NOT_CONFIGURED' : faceJson.faceMatchingResult);
      setLivenessResult(faceJson.livenessResult === 'PENDING' ? 'NOT_CONFIGURED' : faceJson.livenessResult);
      setBiometricResult(
        faceJson.additionalBiometricResult === 'PENDING' ? 'NOT_CONFIGURED' : faceJson.additionalBiometricResult
      );

      if (!faceJson.verified) {
        setVerificationFailed(true);
        setVerificationMessage(
          faceJson.status === 'FACE_DETECTED_PENDING_MATCH'
            ? faceJson.message
            : 'Customer identity could not be verified. Withdrawal denied.'
        );
        await appendSecurityAuditEvent({
          eventType: 'IDENTITY_VERIFICATION_DENIED',
          branchId: selectedBranch.branchId,
          outcome: 'REJECTED',
          reasonCode: faceJson.reasonCode || 'VERIFICATION_FAILED',
          detail: `Verification denied at ${selectedBranch.branchName}. Customer identity remained hidden.`,
        });
        return;
      }

      setVerificationMessage(faceJson.message);

      // 3. Only after verification succeeds, call Home Branch verification
      const hbResp = await fetch(
        `${apiBase}/api/v1/verification/sessions/${createJson.sessionId}/consume-home-branch`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            simulateTimeout: simulateHomeTimeout,
            simulateFrozen: simulateFrozenAccount,
          }),
        }
      );
      const hbJson = (await hbResp.json()) as {
        verified: boolean;
        customer?: VerifiedCustomerSummary;
        error?: string;
        reasonCode?: string;
      };

      if (!hbResp.ok || !hbJson.verified || !hbJson.customer) {
        setHomeBranchStatus('FAILED');
        setHomeBranchMessage(hbJson.error || 'Home-branch identity verification failed.');
        setVerificationFailed(true);
        await appendSecurityAuditEvent({
          eventType: 'HOME_BRANCH_CHECK_FAILED',
          branchId: selectedBranch.branchId,
          outcome: 'REJECTED',
          reasonCode: hbJson.reasonCode || 'HOME_BRANCH_FAILED',
          detail: hbJson.error || 'Home branch check denied withdrawal.',
        });
        return;
      }

      setVerifiedCustomer(hbJson.customer);
      setHomeBranchStatus('VERIFIED');
      setHomeBranchMessage(
        `Verified with ${hbJson.customer.homeBranchName} (${hbJson.customer.homeBranchCode}). Ready to submit for Home Branch approval.`
      );
    } catch (err) {
      setVerificationFailed(true);
      setVerificationMessage(err instanceof Error ? err.message : 'Verification request failed.');
    } finally {
      setVerificationBusy(false);
    }
  };

  const handleSubmitToHomeBranch = async () => {
    if (!selectedBranch || !verifiedCustomer || !devModeEnabled) return;
    if (faceResult !== 'PASS' || livenessResult !== 'PASS' || biometricResult !== 'PASS') return;

    setSubmittingApp(true);
    setFinalError(null);
    try {
      const refCode = `SCX-${Date.now().toString().slice(-6)}`;
      const app = await createWithdrawalApplication({
        transactionRef: refCode,
        requestingBankId: selectedBranch.bankId,
        requestingBankName: selectedBranch.bankName,
        requestingBranchId: selectedBranch.branchId,
        requestingBranchCode: selectedBranch.branchCode,
        requestingBranchName: selectedBranch.branchName,
        homeBankName: verifiedCustomer.homeBankName,
        homeBranchId: verifiedCustomer.homeBranchId,
        homeBranchCode: verifiedCustomer.homeBranchCode,
        homeBranchName: verifiedCustomer.homeBranchName,
        customerId: verifiedCustomer.customerId,
        customerRef: verifiedCustomer.customerRef,
        customerName: verifiedCustomer.customerName,
        maskedAccountNumber: verifiedCustomer.maskedAccountNumber,
        accountType: verifiedCustomer.accountType,
        accountStatus: verifiedCustomer.accountStatus,
        requestedAmount: Number(amountInput),
        dailyLimitPolicy: PROTOTYPE_DAILY_LIMIT_INR,
        faceResult: 'PASS',
        livenessResult: 'PASS',
        biometricResult: 'PASS',
        verificationMode: 'SIMULATED_MOCK',
        homeBranchValidation: 'VERIFIED',
        riskStatus: verifiedCustomer.riskStatus,
      });
      setActiveAppId(app.applicationId);
      setFinalMessage(
        `Application ${app.transactionRef} submitted to ${app.homeBranchName}. Waiting for Home Branch approval.`
      );
      await onRefreshData();
    } catch (err) {
      setFinalError(err instanceof Error ? err.message : 'Failed to submit withdrawal application.');
    } finally {
      setSubmittingApp(false);
    }
  };

  const handleFinalAuthorizeAndRedeem = async () => {
    if (!activeApplication || activeApplication.status !== 'Home-Branch Approved') return;
    setAuthBusy(true);
    setFinalError(null);
    setFinalMessage(null);

    try {
      const txId = generateSafeId('txn');
      const now = new Date().toISOString();
      const baseTx: WithdrawalTransaction = {
        transactionId: txId,
        transactionRef: activeApplication.transactionRef,
        ownerUid: operatorUid,
        operatorEmail,
        customerId: activeApplication.customerId,
        customerRef: activeApplication.customerRef,
        customerName: activeApplication.customerName,
        homeBranchId: activeApplication.homeBranchId,
        branchId: activeApplication.requestingBranchId,
        branchName: activeApplication.requestingBranchName,
        amount: activeApplication.requestedAmount,
        status: 'HOME_BRANCH_CHECKED',
        verificationMode: 'SIMULATED_MOCK',
        faceResult: 'PASS',
        livenessResult: 'PASS',
        biometricResult: 'PASS',
        homeBranchResult: 'VERIFIED',
        createdAt: now,
        updatedAt: now,
      };
      await createWithdrawalTransaction(baseTx);
      setActiveTxId(txId);

      // Step 4: Authorize via server-side signed token
      const authResp = await fetch(`${apiBase}/api/v1/withdrawals/authorize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transactionId: txId,
          customerId: activeApplication.customerId,
          branchId: activeApplication.requestingBranchId,
          amount: activeApplication.requestedAmount,
          verificationOverall: 'PASS',
          homeBranchResult: 'VERIFIED',
          priorRedemptionsToday: 0,
        }),
      });
      const authJson = (await authResp.json()) as {
        authorized: boolean;
        authorizationToken?: string;
        tokenJti?: string;
        remainingDailyAllowance?: number;
        error?: string;
        reasonCode?: string;
      };

      if (!authResp.ok || !authJson.authorized || !authJson.authorizationToken) {
        await updateWithdrawalTransaction(txId, {
          status: 'REJECTED',
          rejectionReason: authJson.error || authJson.reasonCode || 'AUTH_DENIED',
        });
        await finalizeWithdrawalApplication(
          activeApplication.applicationId,
          'Withdrawal Rejected',
          undefined,
          authJson.error || 'Transaction security checks failed.'
        );
        throw new Error(authJson.error || 'Authorization denied by policy engine.');
      }

      setAuthToken(authJson.authorizationToken);
      setAuthTokenJti(authJson.tokenJti || null);

      // Step 5: Atomic single-use redemption
      const redeemResp = await fetch(`${apiBase}/api/v1/withdrawals/redeem`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          authorizationToken: authJson.authorizationToken,
          transactionId: txId,
          branchId: activeApplication.requestingBranchId,
          amount: activeApplication.requestedAmount,
        }),
      });
      const redeemJson = (await redeemResp.json()) as {
        redeemed: boolean;
        error?: string;
        disclaimer?: string;
      };
      if (!redeemResp.ok || !redeemJson.redeemed) {
        throw new Error(redeemJson.error || 'Token redemption failed.');
      }

      await updateWithdrawalTransaction(txId, {
        status: 'REDEEMED',
        tokenJti: authJson.tokenJti,
        remainingDailyAllowance: authJson.remainingDailyAllowance,
      });
      await finalizeWithdrawalApplication(
        activeApplication.applicationId,
        'Withdrawal Authorized',
        authJson.tokenJti,
        `Authorized & redeemed single-use token ${authJson.tokenJti}.`
      );
      await appendSecurityAuditEvent({
        eventType: 'WITHDRAWAL_REDEEMED',
        transactionRef: activeApplication.transactionRef,
        branchId: activeApplication.requestingBranchId,
        outcome: 'SUCCESS',
        reasonCode: 'REDEEMED_SIMULATED',
        detail: `Redeemed ₹${activeApplication.requestedAmount.toLocaleString('en-IN')} at ${activeApplication.requestingBranchName} after Home Branch approval.`,
      });

      setFinalMessage(
        `Simulated withdrawal authorized & redeemed (Token ${authJson.tokenJti}). No real funds were moved.`
      );
      await onRefreshData();
    } catch (err) {
      setFinalError(err instanceof Error ? err.message : 'Final authorization failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#172554]">New Withdrawal</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Verify customer identity at a visiting branch, validate with the Home Branch, and submit for approval.
          </p>
        </div>
        <button
          type="button"
          onClick={resetWorkflow}
          className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-sm font-medium text-[#172554] cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className="w-4 h-4" />
          Reset Session
        </button>
      </div>

      {/* Main 2-column responsive layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Visiting Branch + Camera + Verification Controls */}
        <div className="lg:col-span-7 space-y-6">
          {/* 1. Dynamic Current Visiting Branch */}
          <section className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#172554]">
                  Current Visiting Branch (Non-Home)
                </h2>
                <p className="text-xs text-[#64748B]">
                  Loaded dynamically from approved banks and active branches.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenBanksDirectory}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#2563EB] text-xs font-medium cursor-pointer"
              >
                <Building2 className="w-3.5 h-3.5" />
                Register a Bank
              </button>
            </div>

            {branchesLoading ? (
              <div className="text-sm text-[#64748B] py-3">Loading approved branches...</div>
            ) : branchesError ? (
              <div className="text-sm text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-4 py-3">
                {branchesError}
              </div>
            ) : branches.length === 0 ? (
              <div className="border border-dashed border-[#CBD5E1] rounded-lg p-5 text-center space-y-2">
                <div className="text-sm font-medium text-[#172554]">No banks registered yet.</div>
                <p className="text-xs text-[#64748B]">
                  Register and approve a bank with an active branch in the Banks Directory before starting a withdrawal.
                </p>
                <button
                  type="button"
                  onClick={onOpenBanksDirectory}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium cursor-pointer"
                >
                  Open Banks Directory
                </button>
              </div>
            ) : (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setBranchMenuOpen((o) => !o)}
                  className="w-full min-h-[48px] flex items-center justify-between gap-2 px-4 py-2.5 rounded-lg border border-[#CBD5E1] bg-white hover:border-[#2563EB] text-left transition-colors cursor-pointer"
                >
                  {selectedBranch ? (
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#172554] truncate">
                        {selectedBranch.branchName} ({selectedBranch.branchCode})
                      </div>
                      <div className="text-xs text-[#64748B] truncate">
                        {selectedBranch.bankName} · {selectedBranch.city}
                      </div>
                    </div>
                  ) : (
                    <span className="text-sm text-[#64748B]">No visiting branch selected.</span>
                  )}
                  <ChevronDown className="w-4 h-4 text-[#64748B] shrink-0" />
                </button>

                {branchMenuOpen && (
                  <div className="absolute z-20 mt-2 w-full bg-white border border-[#E2E8F0] rounded-xl shadow-lg p-2 space-y-2">
                    <div className="relative">
                      <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={branchSearch}
                        onChange={(e) => setBranchSearch(e.target.value)}
                        placeholder="Search branch name, code, city, or bank..."
                        className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm border border-[#E2E8F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
                      />
                    </div>
                    <div className="max-h-56 overflow-y-auto divide-y divide-[#F1F5F9]">
                      {filteredBranches.length === 0 ? (
                        <div className="px-3 py-4 text-xs text-[#64748B] text-center">
                          No matching active branches found.
                        </div>
                      ) : (
                        filteredBranches.map((br) => (
                          <button
                            key={br.branchId}
                            type="button"
                            onClick={() => {
                              onSelectBranch(br.branchId);
                              setBranchMenuOpen(false);
                              setBranchSearch('');
                            }}
                            className={`w-full text-left px-3 py-2.5 rounded-lg hover:bg-[#EFF6FF] transition-colors cursor-pointer ${
                              br.branchId === selectedBranchId ? 'bg-[#EFF6FF]' : ''
                            }`}
                          >
                            <div className="text-sm font-medium text-[#172554]">
                              {br.branchName}{' '}
                              <span className="font-mono text-xs text-[#64748B]">({br.branchCode})</span>
                            </div>
                            <div className="text-xs text-[#64748B]">
                              {br.bankName} · {br.city}
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Amount input */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs font-medium text-[#172554] mb-1.5" htmlFor="withdrawal-amount">
                  Withdrawal Amount (INR)
                </label>
                <input
                  id="withdrawal-amount"
                  type="number"
                  min={1}
                  max={PROTOTYPE_DAILY_LIMIT_INR}
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="Enter amount (max ₹50,000)"
                  className="w-full min-h-[44px] px-3.5 py-2 font-mono text-sm border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
                />
              </div>
              <div className="flex flex-col justify-end">
                <div className="text-xs text-[#64748B]">Daily Prototype Policy Cap</div>
                <div className="font-mono text-lg font-semibold text-[#172554] tabular-nums">
                  {formatINR(PROTOTYPE_DAILY_LIMIT_INR)}
                </div>
              </div>
            </div>
          </section>

          {/* 2. Live Camera Viewport (always mounted in DOM) */}
          <section className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#172554]">Face &amp; Identity Capture</h2>
                <p className="text-xs text-[#64748B]">
                  Supports built-in and external USB webcams. Live preview stays in memory only.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void enumerateCameras()}
                  disabled={refreshingDevices}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs font-medium text-[#172554] cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshingDevices ? 'animate-spin' : ''}`} />
                  Refresh Camera List
                </button>
                {cameraDevices.length > 1 && (
                  <button
                    type="button"
                    onClick={() => void handleSwitchCamera()}
                    disabled={cameraStatus === 'starting'}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-[#2563EB]/30 bg-[#EFF6FF] hover:bg-[#DBEAFE] text-xs font-medium text-[#2563EB] cursor-pointer disabled:opacity-60"
                  >
                    <SwitchCamera className="w-3.5 h-3.5" />
                    Switch Camera
                  </button>
                )}
                {cameraStatus === 'ready' ? (
                  <button
                    type="button"
                    onClick={() => stopCamera('idle', '')}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#FEF2F2] hover:text-[#DC2626] text-xs font-medium text-[#172554] cursor-pointer"
                  >
                    <CameraOff className="w-4 h-4" />
                    Stop Camera
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    disabled={cameraStatus === 'starting'}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs font-medium cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    {cameraStatus === 'starting' ? 'Starting...' : 'Start Camera'}
                  </button>
                )}
              </div>
            </div>

            {/* Camera Selection Dropdown */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-8">
                <label
                  htmlFor="camera-device-select"
                  className="block text-[11px] font-medium text-[#64748B] mb-1"
                >
                  Camera Device ({cameraDevices.length} detected)
                </label>
                <select
                  id="camera-device-select"
                  value={selectedDeviceId}
                  onChange={(e) => void handleCameraSelectChange(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB] text-[#172554]"
                >
                  {cameraDevices.length === 0 ? (
                    <option value="">
                      {devicesChecked
                        ? 'Click Start Camera to grant permission and detect cameras'
                        : 'Checking available video devices...'}
                    </option>
                  ) : (
                    cameraDevices.map((dev) => (
                      <option key={dev.deviceId || `cam-${dev.index}`} value={dev.deviceId}>
                        {dev.label}
                        {dev.isLikelyExternal ? ' [External USB]' : ''}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div className="sm:col-span-4 text-xs text-[#64748B] pb-2 truncate">
                <span className="block text-[11px]">Active Camera</span>
                <span className="font-medium text-[#172554]">
                  {activeCameraLabel || 'None active'}
                </span>
              </div>
            </div>

            {/* Viewport Container — <video> is permanently mounted with opacity toggle */}
            <div className="relative w-full aspect-[4/3] max-h-[360px] rounded-xl overflow-hidden bg-[#0F172A] border border-[#E2E8F0]">
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className={`w-full h-full object-cover transition-opacity duration-200 ${
                  mirrorPreview ? '-scale-x-100' : ''
                } ${cameraStatus === 'ready' ? 'opacity-100' : 'opacity-0'}`}
              />

              {/* Subtle Blue Facial Alignment Guide SVG when live */}
              {cameraStatus === 'ready' && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <svg
                    viewBox="0 0 240 300"
                    className="w-44 sm:w-52 h-auto opacity-85"
                    aria-hidden="true"
                  >
                    <ellipse
                      cx="120"
                      cy="145"
                      rx="76"
                      ry="98"
                      fill="none"
                      stroke="#3B82F6"
                      strokeWidth="2.5"
                      strokeDasharray="8 6"
                    />
                  </svg>
                </div>
              )}

              {/* Overlay message when not ready */}
              {cameraStatus !== 'ready' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6 text-slate-200 bg-[#172554]/90">
                  <Camera className="w-9 h-9 text-[#93C5FD] mb-3" />
                  <div className="text-sm font-medium">
                    {cameraStatus === 'idle' && 'Camera stream inactive'}
                    {cameraStatus === 'starting' && 'Initializing camera stream...'}
                    {cameraStatus === 'permission_denied' && 'Camera permission denied'}
                    {cameraStatus === 'no_camera' && 'No camera device found'}
                    {cameraStatus === 'disconnected' && 'Camera disconnected'}
                    {cameraStatus === 'camera_error' && (cameraError?.title || 'Camera initialization failed')}
                  </div>
                  {cameraMessage && (
                    <p className="mt-1.5 text-xs text-slate-300 max-w-sm">{cameraMessage}</p>
                  )}
                  {(cameraStatus === 'permission_denied' ||
                    cameraStatus === 'camera_error' ||
                    cameraStatus === 'no_camera' ||
                    cameraStatus === 'disconnected') && (
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => void startCamera()}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Retry Camera
                      </button>
                      <button
                        type="button"
                        onClick={() => void enumerateCameras()}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-lg border border-slate-500 text-slate-100 hover:bg-white/10 text-xs font-medium cursor-pointer"
                      >
                        Refresh List
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
            <canvas ref={canvasRef} className="hidden" />

            {cameraStatus === 'ready' && activeVideoDims && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#16A34A]">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Live preview playing ({activeVideoDims.width}×{activeVideoDims.height})
                </span>
                <span className="text-[#64748B]">
                  {activeCameraLabel || 'Camera active'} · Camera ready does not verify identity
                </span>
              </div>
            )}

            {/* Honest Verification Mode Toggle */}
            <div className="border-t border-[#E2E8F0] pt-4 space-y-3">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={devModeEnabled}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setDevModeEnabled(checked);
                    setScenario(checked ? 'SIMULATED_PASS' : 'MODELS_NOT_CONFIGURED');
                  }}
                  className="mt-1 h-4 w-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]"
                />
                <span className="text-xs text-[#172554]">
                  <strong>Enable Development Simulation Mode (SIMULATED_MOCK)</strong>
                  <span className="block text-[#64748B] mt-0.5">
                    When unchecked, the backend runs honestly and reports missing InsightFace / liveness models without fabricating matches.
                  </span>
                </span>
              </label>

              {devModeEnabled && (
                <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-lg p-3.5 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#92400E]">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    Development Mock Mode — Not Real Biometric Verification
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[#78350F] mb-1">
                        Simulation Scenario
                      </label>
                      <select
                        value={scenario}
                        onChange={(e) => setScenario(e.target.value as MockScenario)}
                        className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-white border border-[#FCD34D] rounded-lg"
                      >
                        <option value="SIMULATED_PASS">All Checks Pass (Simulated)</option>
                        <option value="NO_FACE">No Face Detected</option>
                        <option value="MULTIPLE_FACES">Multiple Faces Detected</option>
                        <option value="FACE_MISMATCH">Face Mismatch</option>
                        <option value="LIVENESS_FAIL">Liveness Failed</option>
                        <option value="BIOMETRIC_FAIL">Additional Biometric Failed</option>
                        <option value="UNKNOWN_CUSTOMER">Unknown Customer</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#78350F] mb-1">
                        Synthetic Test Profile
                      </label>
                      <select
                        value={devCustomerId}
                        onChange={(e) => setDevCustomerId(e.target.value)}
                        className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-white border border-[#FCD34D] rounded-lg"
                      >
                        {SYNTHETIC_CUSTOMERS.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.fullName} ({c.customerRef})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-4 text-xs text-[#78350F]">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={simulateHomeTimeout}
                        onChange={(e) => setSimulateHomeTimeout(e.target.checked)}
                      />
                      Simulate Home Branch Timeout
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={simulateFrozenAccount}
                        onChange={(e) => setSimulateFrozenAccount(e.target.checked)}
                      />
                      Simulate Frozen Account
                    </label>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={handleRunVerification}
                disabled={verificationBusy || !selectedBranch || !amountInput}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                {verificationBusy ? 'Running Verification...' : 'Capture & Verify Identity'}
              </button>
            </div>
          </section>
        </div>

        {/* Right: Empty-by-Default Identity, Home Branch, and Approval Tracker */}
        <div className="lg:col-span-5 space-y-6">
          {/* Verification Status Card — Camera status strictly separated from Identity Verification */}
          <section className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#172554]">Camera &amp; Verification Status</h2>
              <StatusText status={verificationStatus} />
            </div>

            <div className="divide-y divide-[#E2E8F0] text-sm">
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-[#64748B]">Camera Permission</span>
                <StatusText status={cameraPermission.toUpperCase()} />
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-[#64748B]">Camera Device Detected</span>
                <StatusText
                  status={
                    !devicesChecked
                      ? 'NOT_CHECKED'
                      : cameraDevices.length > 0
                      ? 'DETECTED'
                      : 'NONE'
                  }
                />
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-[#64748B]">Camera Stream Initialized</span>
                <StatusText
                  status={
                    cameraStatus === 'starting'
                      ? 'INITIALIZING'
                      : cameraStreamInitialized
                      ? 'ACTIVE'
                      : cameraError
                      ? 'ERROR'
                      : 'INACTIVE'
                  }
                />
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-[#64748B]">Live Video Preview</span>
                <StatusText
                  status={
                    cameraStatus === 'ready' && activeVideoDims
                      ? `PLAYING (${activeVideoDims.width}×${activeVideoDims.height})`
                      : cameraStatus === 'disconnected'
                      ? 'DISCONNECTED'
                      : cameraStatus === 'camera_error' || cameraStatus === 'permission_denied'
                      ? 'ERROR'
                      : 'STOPPED'
                  }
                />
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-[#64748B]">Face Detection</span>
                <StatusText status={faceDetectionResult} />
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-[#64748B]">Face Matching</span>
                <StatusText status={faceResult} />
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-[#64748B]">Liveness Verification</span>
                <StatusText status={livenessResult} />
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-[#64748B]">Additional Biometric</span>
                <StatusText status={biometricResult} />
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-[#64748B]">Home Branch Validation</span>
                <StatusText status={homeBranchStatus} />
              </div>
            </div>

            {verificationMessage && (
              <div
                className={`text-xs rounded-lg px-3.5 py-3 border ${
                  verificationFailed
                    ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                    : 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E40AF]'
                }`}
              >
                {verificationMessage}
              </div>
            )}

            {/* Unverified in-memory preview only */}
            {verificationFailed && capturedPreview && (
              <div className="border border-[#FECACA] rounded-lg p-3 bg-[#FEF2F2] space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#DC2626]">
                  <XCircle className="w-4 h-4" />
                  Unverified verification attempt (in-memory only)
                </div>
                <img
                  src={capturedPreview}
                  alt="Unverified verification attempt"
                  className="w-full max-h-40 object-cover rounded-md opacity-80"
                />
              </div>
            )}
          </section>

          {/* Customer Identity Card — strictly hidden until verification + Home Branch pass */}
          <section className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs space-y-3">
            <div className="flex items-center gap-2 text-base font-semibold text-[#172554]">
              <Lock className="w-4 h-4 text-[#2563EB]" />
              Customer Identity &amp; Home Branch
            </div>

            {!verifiedCustomer ? (
              <div className="py-6 text-center space-y-2 border border-dashed border-[#CBD5E1] rounded-lg px-4">
                <ShieldAlert className="w-7 h-7 text-[#94A3B8] mx-auto" />
                <div className="text-sm font-medium text-[#172554]">
                  Customer identity has not been verified.
                </div>
                <p className="text-xs text-[#64748B]">{homeBranchMessage}</p>
              </div>
            ) : (
              <div className="space-y-3 text-sm">
                <div className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg px-3.5 py-2.5 text-xs text-[#166534]">
                  Simulated identity &amp; Home Branch check passed. Minimum masked details unlocked.
                </div>
                <dl className="divide-y divide-[#E2E8F0] text-xs">
                  <div className="py-2 flex justify-between gap-2">
                    <dt className="text-[#64748B]">Customer</dt>
                    <dd className="font-medium text-[#172554] text-right">{verifiedCustomer.customerName}</dd>
                  </div>
                  <div className="py-2 flex justify-between gap-2">
                    <dt className="text-[#64748B]">Masked Account</dt>
                    <dd className="font-mono text-[#172554]">{verifiedCustomer.maskedAccountNumber}</dd>
                  </div>
                  <div className="py-2 flex justify-between gap-2">
                    <dt className="text-[#64748B]">Account Status</dt>
                    <dd><StatusText status={verifiedCustomer.accountStatus} /></dd>
                  </div>
                  <div className="py-2 flex justify-between gap-2">
                    <dt className="text-[#64748B]">Home Branch</dt>
                    <dd className="font-medium text-[#172554] text-right">
                      {verifiedCustomer.homeBranchName} ({verifiedCustomer.homeBranchCode})
                    </dd>
                  </div>
                  <div className="py-2 flex justify-between gap-2">
                    <dt className="text-[#64748B]">Available Balance (Sim)</dt>
                    <dd className="font-mono font-semibold text-[#172554] tabular-nums">
                      {formatINR(verifiedCustomer.availableBalance)}
                    </dd>
                  </div>
                </dl>

                {!activeApplication && (
                  <button
                    type="button"
                    onClick={handleSubmitToHomeBranch}
                    disabled={submittingApp}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-sm font-medium cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    {submittingApp ? 'Submitting...' : 'Submit to Home Branch for Approval'}
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Home Branch Approval Tracker & Final Authorization */}
          {activeApplication && (
            <section className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-[#172554]">Approval Workflow</h2>
                  <p className="font-mono text-xs text-[#64748B]">{activeApplication.transactionRef}</p>
                </div>
                <StatusText status={activeApplication.status} />
              </div>

              <div className="text-xs text-[#64748B] space-y-1">
                <div>Routed to: <strong className="text-[#172554]">{activeApplication.homeBranchName}</strong></div>
                <div>Amount: <strong className="font-mono text-[#172554]">{formatINR(activeApplication.requestedAmount)}</strong></div>
                {activeApplication.decisionReason && (
                  <div>Decision note: <span className="text-[#172554]">{activeApplication.decisionReason}</span></div>
                )}
              </div>

              {activeApplication.status === 'Pending Home-Branch Approval' && (
                <div className="rounded-lg bg-[#FFFBEB] border border-[#FDE68A] px-3.5 py-2.5 text-xs text-[#92400E]">
                  Request routed securely to <strong>{activeApplication.homeBranchName}</strong>. Awaiting authorized Home Branch Officer review. Updates will appear here automatically.
                </div>
              )}

              {activeApplication.status === 'Home-Branch Rejected' && (
                <div className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 text-xs text-[#DC2626] space-y-1">
                  <div className="font-semibold">Rejected by Home Branch</div>
                  <div>{activeApplication.decisionReason || 'No rejection reason recorded.'}</div>
                </div>
              )}

              {activeApplication.status === 'Home-Branch Approved' && (
                <button
                  type="button"
                  onClick={handleFinalAuthorizeAndRedeem}
                  disabled={authBusy}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-50 text-white text-sm font-medium cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {authBusy ? 'Authorizing...' : 'Run Final Security Check & Redeem'}
                </button>
              )}

              {authTokenJti && (
                <div className="text-[11px] font-mono text-[#166534] bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg px-3 py-2 break-all">
                  Single-use Token JTI: {authTokenJti}
                </div>
              )}
              {sessionId && (
                <div className="text-[11px] font-mono text-[#64748B]">
                  Session: {sessionId} {activeTxId ? `· Tx: ${activeTxId}` : ''}
                  {authToken ? ' · Token Issued' : ''}
                </div>
              )}
            </section>
          )}

          {finalMessage && (
            <div className="bg-[#F0FDF4] border border-[#BBF7D0] text-[#166534] text-xs rounded-lg px-4 py-3">
              {finalMessage}
            </div>
          )}
          {finalError && (
            <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-xs rounded-lg px-4 py-3">
              {finalError}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
