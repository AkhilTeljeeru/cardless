export type CameraPermissionState = 'prompt' | 'granted' | 'denied' | 'unsupported';

export type CameraDeviceOption = {
  deviceId: string;
  label: string;
  isLikelyExternal: boolean;
  index: number;
};

export type CameraErrorCode =
  | 'UNSUPPORTED_API'
  | 'INSECURE_CONTEXT'
  | 'NOT_ALLOWED'
  | 'NOT_FOUND'
  | 'NOT_READABLE'
  | 'OVERCONSTRAINED'
  | 'SECURITY_ERROR'
  | 'ABORT_ERROR'
  | 'METADATA_TIMEOUT'
  | 'PLAYBACK_FAILED'
  | 'NO_ACTIVE_TRACK'
  | 'EMPTY_DIMENSIONS'
  | 'UNKNOWN';

export interface CameraErrorInfo {
  code: CameraErrorCode;
  title: string;
  message: string;
  permissionState?: CameraPermissionState;
}

const EXTERNAL_LABEL_HINTS = /\b(usb|external|logitech|hd pro|brio|c920|c922|c930|c270|elgato|obs|cam link|microsoft lifecam|razer|creative|web ?cam)\b/i;
const INTEGRATED_LABEL_HINTS = /\b(integrated|built[- ]?in|internal|facetime|ir camera)\b/i;

export function isLikelyExternalCamera(label: string): boolean {
  if (!label) return false;
  if (EXTERNAL_LABEL_HINTS.test(label) && !INTEGRATED_LABEL_HINTS.test(label)) {
    return true;
  }
  return false;
}

export function normalizeVideoDevices(devices: MediaDeviceInfo[]): CameraDeviceOption[] {
  const videoInputs = devices.filter((d) => d.kind === 'videoinput');
  return videoInputs.map((d, index) => {
    const cleanLabel = d.label?.trim();
    const label = cleanLabel || `Camera ${index + 1} (label hidden until permission granted)`;
    return {
      deviceId: d.deviceId,
      label,
      isLikelyExternal: isLikelyExternalCamera(cleanLabel || ''),
      index,
    };
  });
}

/**
 * Builds constraints compatible with built-in laptop cameras AND external USB webcams.
 * Never forces facingMode: 'user' as a hard requirement, because many USB webcams
 * omit facingMode metadata and get excluded or throw OverconstrainedError.
 */
export function buildVideoConstraints(
  preferredDeviceId?: string,
  relaxed = false
): MediaStreamConstraints {
  if (!preferredDeviceId) {
    return { video: true, audio: false };
  }
  if (relaxed) {
    return {
      video: { deviceId: { ideal: preferredDeviceId } },
      audio: false,
    };
  }
  return {
    video: { deviceId: { exact: preferredDeviceId } },
    audio: false,
  };
}

export function isFallbackEligibleError(err: unknown): boolean {
  const name = err instanceof Error ? err.name : (err as { name?: string })?.name || '';
  return name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError' || name === 'NotFoundError';
}

export function classifyCameraError(err: unknown): CameraErrorInfo {
  const name = err instanceof Error ? err.name : (err as { name?: string })?.name || '';
  const rawMessage = err instanceof Error ? err.message : String(err || '');

  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return {
        code: 'NOT_ALLOWED',
        title: 'Camera permission denied',
        message:
          'Browser camera permission was denied. Allow camera access in your browser site settings and click Start Camera again.',
        permissionState: 'denied',
      };
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return {
        code: 'NOT_FOUND',
        title: 'No camera device found',
        message:
          'No video input device was found by the browser. Check that your external USB webcam is securely plugged in and recognized by the operating system, then click Refresh Camera List.',
      };
    case 'NotReadableError':
    case 'TrackStartError':
      return {
        code: 'NOT_READABLE',
        title: 'Camera is busy or unreadable',
        message:
          'The selected camera could not be opened because it is in use by another application (e.g., Zoom, Teams, OBS, or another browser tab) or experienced a hardware driver error.',
      };
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return {
        code: 'OVERCONSTRAINED',
        title: 'Selected camera unavailable',
        message:
          'The requested camera constraint could not be satisfied by the connected devices. Try clicking Refresh Camera List and selecting another camera.',
      };
    case 'SecurityError':
      return {
        code: 'SECURITY_ERROR',
        title: 'Camera blocked by security policy',
        message:
          'Camera access was blocked due to browser security policy or an insecure origin. Ensure SecureCross is served over HTTPS (or localhost) and not blocked by Permissions-Policy headers.',
        permissionState: 'unsupported',
      };
    case 'AbortError':
      return {
        code: 'ABORT_ERROR',
        title: 'Camera initialization aborted',
        message:
          'Camera startup was interrupted before a live stream could begin. Click Start Camera or Switch Camera to retry.',
      };
    default:
      return {
        code: 'UNKNOWN',
        title: 'Camera initialization failed',
        message: rawMessage || 'Unable to start the video stream from the selected camera.',
      };
  }
}

export function getCameraSupportError(): CameraErrorInfo | null {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return {
      code: 'INSECURE_CONTEXT',
      title: 'HTTPS required for camera access',
      message:
        'Browsers restrict camera access to secure contexts (HTTPS or localhost). Open SecureCross over HTTPS to use your webcam.',
      permissionState: 'unsupported',
    };
  }
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    return {
      code: 'UNSUPPORTED_API',
      title: 'Camera API unsupported',
      message:
        'This browser does not expose navigator.mediaDevices.getUserMedia. Use an up-to-date version of Chrome, Edge, Firefox, or Safari.',
      permissionState: 'unsupported',
    };
  }
  return null;
}

export function chooseNextCameraId(
  devices: CameraDeviceOption[],
  currentDeviceId: string
): string | null {
  if (devices.length < 2) return null;
  const idx = devices.findIndex((d) => d.deviceId === currentDeviceId);
  const nextIndex = idx === -1 ? 0 : (idx + 1) % devices.length;
  return devices[nextIndex]?.deviceId ?? null;
}

export function getPreferredCameraPreference(): string {
  try {
    return window.localStorage.getItem('securecross_preferred_camera_id') || '';
  } catch {
    return '';
  }
}

export function setPreferredCameraPreference(deviceId: string): void {
  try {
    if (deviceId) {
      window.localStorage.setItem('securecross_preferred_camera_id', deviceId);
    } else {
      window.localStorage.removeItem('securecross_preferred_camera_id');
    }
  } catch {
    // Ignore storage quota/privacy restrictions
  }
}
