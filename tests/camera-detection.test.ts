import { describe, expect, it } from 'vitest';
import {
  buildVideoConstraints,
  chooseNextCameraId,
  classifyCameraError,
  isFallbackEligibleError,
  isLikelyExternalCamera,
  normalizeVideoDevices,
} from '../src/lib/camera.ts';

function mockDevice(deviceId: string, kind: MediaDeviceKind, label: string): MediaDeviceInfo {
  return {
    deviceId,
    groupId: 'grp-1',
    kind,
    label,
    toJSON: () => ({ deviceId, groupId: 'grp-1', kind, label }),
  };
}

describe('External USB Webcam Detection & MediaDevices Helpers', () => {
  it('filters only videoinput devices and identifies external USB webcams', () => {
    const devices = normalizeVideoDevices([
      mockDevice('mic-1', 'audioinput', 'Built-in Microphone'),
      mockDevice('cam-int', 'videoinput', 'Integrated Camera (04f2:b725)'),
      mockDevice('cam-usb', 'videoinput', 'Logitech HD Pro Webcam C920 (046d:082d)'),
      mockDevice('spk-1', 'audiooutput', 'Speakers'),
    ]);

    expect(devices).toHaveLength(2);
    expect(devices[0]?.isLikelyExternal).toBe(false);
    expect(devices[1]?.isLikelyExternal).toBe(true);
    expect(isLikelyExternalCamera('USB 2.0 Webcam')).toBe(true);
    expect(isLikelyExternalCamera('Integrated Webcam')).toBe(false);
  });

  it('handles pre-permission blank device labels honestly', () => {
    const devices = normalizeVideoDevices([mockDevice('', 'videoinput', '')]);
    expect(devices[0]?.label).toContain('label hidden until permission granted');
  });

  it('builds USB-compatible constraints without forcing facingMode: user', () => {
    expect(buildVideoConstraints()).toEqual({ video: true, audio: false });
    expect(buildVideoConstraints('usb-123', false)).toEqual({
      video: { deviceId: { exact: 'usb-123' } },
      audio: false,
    });
    expect(buildVideoConstraints('usb-123', true)).toEqual({
      video: { deviceId: { ideal: 'usb-123' } },
      audio: false,
    });
  });

  it('cycles across built-in and external webcams cleanly', () => {
    const list = normalizeVideoDevices([
      mockDevice('cam-int', 'videoinput', 'Integrated Camera'),
      mockDevice('cam-usb', 'videoinput', 'Logitech C920 USB'),
    ]);
    expect(chooseNextCameraId(list, 'cam-int')).toBe('cam-usb');
    expect(chooseNextCameraId(list, 'cam-usb')).toBe('cam-int');
    expect(chooseNextCameraId([list[0]!], 'cam-int')).toBeNull();
  });

  it('classifies camera errors accurately without blaming hardware for permission or busy issues', () => {
    expect(classifyCameraError({ name: 'NotAllowedError', message: 'denied' }).code).toBe('NOT_ALLOWED');
    expect(classifyCameraError({ name: 'NotAllowedError', message: 'denied' }).title).toBe('Camera permission denied');
    expect(classifyCameraError({ name: 'NotFoundError', message: 'missing' }).code).toBe('NOT_FOUND');
    expect(classifyCameraError({ name: 'NotReadableError', message: 'busy' }).code).toBe('NOT_READABLE');
    expect(classifyCameraError({ name: 'OverconstrainedError', message: 'bad constraint' }).code).toBe('OVERCONSTRAINED');
    expect(classifyCameraError({ name: 'SecurityError', message: 'insecure' }).code).toBe('SECURITY_ERROR');
    expect(classifyCameraError({ name: 'AbortError', message: 'aborted' }).code).toBe('ABORT_ERROR');
  });

  it('only permits fallback constraints on OverconstrainedError or NotFoundError', () => {
    expect(isFallbackEligibleError({ name: 'OverconstrainedError' })).toBe(true);
    expect(isFallbackEligibleError({ name: 'NotFoundError' })).toBe(true);
    expect(isFallbackEligibleError({ name: 'NotAllowedError' })).toBe(false);
    expect(isFallbackEligibleError({ name: 'NotReadableError' })).toBe(false);
    expect(isFallbackEligibleError({ name: 'SecurityError' })).toBe(false);
  });
});
