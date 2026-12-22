import type { AppNotification } from '../types/domain.ts';

export type NotificationConnectionState = 'connecting' | 'live' | 'polling' | 'offline';

export interface NotificationClientOptions {
  uid: string;
  role: 'home_branch' | 'non_home_branch' | 'platform_admin';
  branchId: string;
  getAuthToken?: () => Promise<string | null>;
  onEvent: (event: AppNotification) => void;
  onStateChange: (state: NotificationConnectionState) => void;
  onPollFallback: () => Promise<void> | void;
}

const MAX_RECONNECT_ATTEMPTS = 5;
const BASE_RETRY_DELAY_MS = 1500;
const PING_INTERVAL_MS = 25000;
const POLL_INTERVAL_MS = 15000;

/**
 * Resolves the WebSocket endpoint URL based on runtime environment variables:
 * 1. Explicit VITE_WS_URL
 * 2. Derived from VITE_API_BASE_URL (https -> wss, http -> ws)
 * 3. Same-origin fallback (wss:// or ws:// matching window.location.protocol)
 */
export function resolveNotificationsWsUrl(params: {
  uid: string;
  role: string;
  branchId: string;
  wsUrlEnv?: string;
  apiBaseUrlEnv?: string;
  locationProtocol?: string;
  locationHost?: string;
}): string {
  const query = new URLSearchParams({
    uid: params.uid,
    role: params.role,
    branchId: params.branchId,
  }).toString();

  const explicitWs = (params.wsUrlEnv ?? import.meta.env.VITE_WS_URL ?? '').trim();
  if (explicitWs) {
    const clean = explicitWs.replace(/\/+$/, '');
    const withPath = clean.endsWith('/ws/notifications') ? clean : `${clean}/ws/notifications`;
    return `${withPath}?${query}`;
  }

  const apiBase = (params.apiBaseUrlEnv ?? import.meta.env.VITE_API_BASE_URL ?? '').trim();
  if (apiBase) {
    try {
      const parsed = new URL(apiBase);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${parsed.host}/ws/notifications?${query}`;
    } catch {
      // Fall through to same-origin
    }
  }

  const proto = params.locationProtocol ?? (typeof window !== 'undefined' ? window.location.protocol : 'http:');
  const host = params.locationHost ?? (typeof window !== 'undefined' ? window.location.host : 'localhost:3000');
  const wsProto = proto === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${host}/ws/notifications?${query}`;
}

export function resolveApiBaseUrl(): string {
  const envBase = (import.meta.env.VITE_API_BASE_URL ?? '').trim();
  if (!envBase) return '';
  return envBase.replace(/\/+$/, '');
}

export class NotificationStreamClient {
  private socket: WebSocket | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private pollTimer: number | null = null;
  private disposed = false;
  private opts: NotificationClientOptions;

  constructor(options: NotificationClientOptions) {
    this.opts = options;
  }

  start(): void {
    this.disposed = false;
    this.connect();
  }

  stop(): void {
    this.disposed = true;
    this.clearTimers();
    if (this.socket) {
      this.socket.onopen = null;
      this.socket.onmessage = null;
      this.socket.onerror = null;
      this.socket.onclose = null;
      try {
        this.socket.close(1000, 'Client disconnected');
      } catch {
        // Ignore close errors
      }
      this.socket = null;
    }
    this.opts.onStateChange('offline');
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private startPollingFallback(): void {
    if (this.pollTimer !== null || this.disposed) return;
    this.opts.onStateChange('polling');
    void this.opts.onPollFallback();
    this.pollTimer = window.setInterval(() => {
      if (!this.disposed) {
        void this.opts.onPollFallback();
      }
    }, POLL_INTERVAL_MS);
  }

  private stopPollingFallback(): void {
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private connect(): void {
    if (this.disposed) return;
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      return;
    }

    if (typeof WebSocket === 'undefined') {
      this.startPollingFallback();
      return;
    }

    this.opts.onStateChange(this.reconnectAttempts === 0 ? 'connecting' : 'polling');

    const url = resolveNotificationsWsUrl({
      uid: this.opts.uid,
      role: this.opts.role,
      branchId: this.opts.branchId,
    });

    try {
      const ws = new WebSocket(url);
      this.socket = ws;

      ws.onopen = async () => {
        if (this.disposed) {
          ws.close();
          return;
        }
        try {
          const token = this.opts.getAuthToken ? await this.opts.getAuthToken() : null;
          if (!token || this.disposed || ws.readyState !== WebSocket.OPEN) {
            ws.close();
            return;
          }
          ws.send(JSON.stringify({ type: 'auth', token }));
        } catch {
          this.startPollingFallback();
          return;
        }
        this.reconnectAttempts = 0;
        this.stopPollingFallback();
        this.opts.onStateChange('live');

        if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
        this.pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, PING_INTERVAL_MS);
      };

      ws.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data)) as {
            type?: string;
            data?: Partial<AppNotification>;
          };
          if (parsed.type === 'notification:new' && parsed.data) {
            const event: AppNotification = {
              notificationId: parsed.data.notificationId || `ws-${Date.now()}`,
              recipientUid: parsed.data.recipientUid || this.opts.uid,
              targetBranchId: parsed.data.targetBranchId || this.opts.branchId,
              targetRole: parsed.data.targetRole || 'home_branch',
              applicationId: parsed.data.applicationId,
              title: parsed.data.title || 'Update received',
              message: parsed.data.message || '',
              severity: parsed.data.severity || 'info',
              read: false,
              createdAt: parsed.data.createdAt || new Date().toISOString(),
            };
            this.opts.onEvent(event);
          }
        } catch {
          // Ignore malformed WS payloads
        }
      };

      ws.onerror = () => {
        // Error is followed by onclose which handles backoff/polling
      };

      ws.onclose = () => {
        if (this.pingTimer !== null) {
          window.clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        this.socket = null;
        if (this.disposed) return;

        this.startPollingFallback();

        if (this.reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
          const delay = Math.min(30000, BASE_RETRY_DELAY_MS * Math.pow(2, this.reconnectAttempts));
          this.reconnectAttempts += 1;
          this.reconnectTimer = window.setTimeout(() => this.connect(), delay);
        }
      };
    } catch {
      this.startPollingFallback();
    }
  }
}

export async function dispatchRealtimeNotification(payload: {
  notificationId?: string;
  recipientUid?: string;
  targetBranchId?: string;
  targetRole?: 'home_branch' | 'non_home_branch' | 'platform_admin';
  applicationId?: string;
  title: string;
  message: string;
  severity: 'info' | 'success' | 'warning' | 'error';
  authToken?: string | null;
}): Promise<void> {
  try {
    const base = resolveApiBaseUrl();
    const { authToken, ...body } = payload;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) {
      headers['Authorization'] = `Bearer ${authToken}`;
    }
    await fetch(`${base}/api/v1/notifications/dispatch`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
  } catch {
    // Non-blocking: backend persistence already holds the authoritative notification
  }
}
