import {
  COPILOT_WRITE_TOOLS,
  type CopilotClientMessage,
  type CopilotCommandMessage,
  type CopilotConnectionStatus,
  type CopilotPermissionMode,
  type CopilotRoomCreateResponse,
  type CopilotServerEvent,
} from './copilotTypes';

const HEARTBEAT_INTERVAL_MS = 25_000;
const MAX_RECONNECT_ATTEMPTS = 5;
const BASE_RECONNECT_DELAY_MS = 1_000;
const MAX_RECONNECT_DELAY_MS = 16_000;
const TAB_SESSION_KEY = 'ef-copilot-tab-session-v1';

interface StoredTabCopilotSession {
  roomId: string;
  browserSecret: string;
  pairToken: string;
  wsPath: string;
  expiresAtMs: number;
}

function saveTabSession(data: StoredTabCopilotSession): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(TAB_SESSION_KEY, JSON.stringify(data));
  } catch {
    // ignore storage errors
  }
}

function loadTabSession(): StoredTabCopilotSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(TAB_SESSION_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<StoredTabCopilotSession>;
    if (
      typeof p.roomId !== 'string' ||
      typeof p.browserSecret !== 'string' ||
      typeof p.pairToken !== 'string' ||
      typeof p.wsPath !== 'string' ||
      typeof p.expiresAtMs !== 'number' ||
      Date.now() >= p.expiresAtMs - 15_000
    ) {
      window.sessionStorage.removeItem(TAB_SESSION_KEY);
      return null;
    }
    return p as StoredTabCopilotSession;
  } catch {
    return null;
  }
}

function clearTabSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(TAB_SESSION_KEY);
  } catch {
    // ignore
  }
}

const READ_ONLY_BLOCKED_ERROR =
  'Browser tab is in READ-ONLY mode. Ask the user to switch AI Co-Pilot to VIEW + EDIT mode to allow updates.';

export interface CopilotClientState {
  status: CopilotConnectionStatus;
  permissionMode: CopilotPermissionMode;
  roomId: string | null;
  pairToken: string | null;
  clientName: string | null;
  pairedAt: string | null;
  expiresInSec: number | null;
  error: string | null;
  reconnectAttempt: number;
}

export interface CopilotClientCallbacks {
  onStateChange?: (state: CopilotClientState) => void;
  onCommand?: (msg: CopilotCommandMessage) => Promise<unknown> | unknown;
  onBlocked?: (msg: CopilotCommandMessage, reason: string) => void;
  onAgentPaired?: (info: { clientName: string; pairedAt: string }) => void;
  onTokenRotated?: (pairToken: string) => void;
  onError?: (message: string) => void;
}

function resolveWsUrl(wsPath: string): string {
  if (wsPath.startsWith('ws://') || wsPath.startsWith('wss://')) {
    return wsPath;
  }
  const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const normalizedPath = wsPath.startsWith('/') ? wsPath : `/${wsPath}`;
  return `${wsProto}//${window.location.host}${normalizedPath}`;
}

export class CopilotClient {
  private callbacks: CopilotClientCallbacks;
  private state: CopilotClientState;
  private ws: WebSocket | null = null;
  private browserSecret: string | null = null;
  private wsPath: string | null = null;
  private heartbeatTimer: ReturnType<typeof globalThis.setInterval> | null =
    null;
  private reconnectTimer: ReturnType<typeof globalThis.setTimeout> | null =
    null;
  private intentionalClose = false;
  private sessionGen = 0;
  private commandQueue: Promise<void> = Promise.resolve();

  constructor(
    callbacks: CopilotClientCallbacks = {},
    initialPermissionMode: CopilotPermissionMode = 'view_edit'
  ) {
    this.callbacks = { ...callbacks };
    this.state = {
      status: 'offline',
      permissionMode: initialPermissionMode,
      roomId: null,
      pairToken: null,
      clientName: null,
      pairedAt: null,
      expiresInSec: null,
      error: null,
      reconnectAttempt: 0,
    };
  }

  public setCallbacks(callbacks: Partial<CopilotClientCallbacks>): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  public getState(): CopilotClientState {
    return { ...this.state };
  }

  public getBrowserSecret(): string | null {
    return this.browserSecret;
  }

  public setPermissionMode(mode: CopilotPermissionMode): void {
    if (this.state.permissionMode === mode) return;
    this.updateState({ permissionMode: mode });
  }

  public async startSession(): Promise<CopilotClientState> {
    const gen = ++this.sessionGen;
    this.teardownSocket(true);
    this.intentionalClose = false;
    this.browserSecret = null;
    this.wsPath = null;

    this.updateState({
      status: 'connecting',
      roomId: null,
      pairToken: null,
      clientName: null,
      pairedAt: null,
      expiresInSec: null,
      error: null,
      reconnectAttempt: 0,
    });

    let created: CopilotRoomCreateResponse;
    try {
      const res = await fetch('/api/copilot/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      if (gen !== this.sessionGen) {
        return this.getState();
      }

      if (!res.ok) {
        let message = `Unable to create AI Co-Pilot session (HTTP ${res.status}).`;
        try {
          const errBody = (await res.json()) as { error?: string };
          if (typeof errBody?.error === 'string' && errBody.error.trim()) {
            message = errBody.error.trim();
          }
        } catch {
          // ignore non-JSON error body
        }
        this.updateState({ status: 'error', error: message });
        this.callbacks.onError?.(message);
        return this.getState();
      }

      created = (await res.json()) as CopilotRoomCreateResponse;
    } catch (err) {
      if (gen !== this.sessionGen) {
        return this.getState();
      }
      const message =
        err instanceof Error
          ? `Failed to reach AI Co-Pilot relay: ${err.message}`
          : 'Failed to reach AI Co-Pilot relay.';
      this.updateState({ status: 'error', error: message });
      this.callbacks.onError?.(message);
      return this.getState();
    }

    if (gen !== this.sessionGen) {
      return this.getState();
    }

    if (
      !created?.roomId ||
      !created?.browserSecret ||
      !created?.pairToken ||
      !created?.wsPath
    ) {
      const message = 'AI Co-Pilot relay returned an incomplete session payload.';
      this.updateState({ status: 'error', error: message });
      this.callbacks.onError?.(message);
      return this.getState();
    }

    this.browserSecret = created.browserSecret;
    this.wsPath = created.wsPath;
    const ttlSec = typeof created.expiresInSec === 'number' ? created.expiresInSec : 7200;
    saveTabSession({
      roomId: created.roomId,
      browserSecret: created.browserSecret,
      pairToken: created.pairToken,
      wsPath: created.wsPath,
      expiresAtMs: Date.now() + ttlSec * 1000,
    });

    this.updateState({
      roomId: created.roomId,
      pairToken: created.pairToken,
      expiresInSec: ttlSec,
      error: null,
    });

    this.attachWakeListeners();
    this.openWebSocket(gen);
    return this.getState();
  }

  /**
   * Automatically reconnects an active tab-scoped Co-Pilot session across F5 refreshes
   * (stored strictly in sessionStorage — cleared on tab close, disconnect, or expiry).
   */
  public resumeStoredSession(): boolean {
    const stored = loadTabSession();
    if (!stored) return false;
    const gen = ++this.sessionGen;
    this.teardownSocket(true);
    this.intentionalClose = false;
    this.browserSecret = stored.browserSecret;
    this.wsPath = stored.wsPath;
    this.updateState({
      status: 'connecting',
      roomId: stored.roomId,
      pairToken: stored.pairToken,
      expiresInSec: Math.max(1, Math.floor((stored.expiresAtMs - Date.now()) / 1000)),
      error: null,
      reconnectAttempt: 0,
    });
    this.attachWakeListeners();
    this.openWebSocket(gen);
    return true;
  }

  private wakeHandler: (() => void) | null = null;

  private attachWakeListeners(): void {
    if (this.wakeHandler || typeof document === 'undefined') return;
    this.wakeHandler = () => {
      if (document.visibilityState === 'hidden') return;
      if (this.intentionalClose || !this.wsPath) return;
      // If socket dropped while tab slept or browser went offline, immediately retry once awake
      if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
        this.updateState({ reconnectAttempt: 0, error: null });
        this.openWebSocket(this.sessionGen);
      }
    };
    document.addEventListener('visibilitychange', this.wakeHandler);
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.wakeHandler);
    }
  }

  private detachWakeListeners(): void {
    if (!this.wakeHandler) return;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.wakeHandler);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.wakeHandler);
    }
    this.wakeHandler = null;
  }

  /** Detach local WS listeners on React unmount without revoking DO room or clearing tab sessionStorage */
  public detach(): void {
    this.sessionGen += 1;
    this.intentionalClose = true;
    this.detachWakeListeners();
    this.teardownSocket(true);
  }

  public stopSession(): void {
    this.sessionGen += 1;
    this.intentionalClose = true;
    this.detachWakeListeners();
    clearTabSession();
    // Revoke any active paired MCP session on the Durable Object before closing WS
    this.send({ type: 'disconnect_agent' });
    this.teardownSocket(true);
    this.browserSecret = null;
    this.wsPath = null;

    this.updateState({
      status: 'offline',
      roomId: null,
      pairToken: null,
      clientName: null,
      pairedAt: null,
      expiresInSec: null,
      error: null,
      reconnectAttempt: 0,
    });
  }

  public rotateToken(): boolean {
    return this.send({ type: 'rotate_token' });
  }

  public disconnectAgent(): boolean {
    return this.send({ type: 'disconnect_agent' });
  }

  private openWebSocket(gen: number): void {
    if (gen !== this.sessionGen || !this.wsPath || this.intentionalClose) {
      return;
    }

    this.clearReconnectTimer();
    this.teardownSocket(false);

    let socket: WebSocket;
    try {
      socket = new WebSocket(resolveWsUrl(this.wsPath));
    } catch (err) {
      const message =
        err instanceof Error
          ? `WebSocket connection failed: ${err.message}`
          : 'WebSocket connection failed.';
      this.updateState({ status: 'error', error: message });
      this.callbacks.onError?.(message);
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket || gen !== this.sessionGen) return;
      this.startHeartbeat();
      this.updateState({
        status: this.state.status === 'paired' ? 'paired' : 'waiting',
        error: null,
        reconnectAttempt: 0,
      });
    };

    socket.onmessage = (event) => {
      if (this.ws !== socket || gen !== this.sessionGen) return;
      if (typeof event.data !== 'string') return;
      let parsed: CopilotServerEvent;
      try {
        parsed = JSON.parse(event.data) as CopilotServerEvent;
      } catch {
        return;
      }
      this.handleServerEvent(parsed);
    };

    socket.onerror = () => {
      // `onclose` always follows and drives reconnect / terminal error transitions.
    };

    socket.onclose = () => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.stopHeartbeat();

      if (this.intentionalClose || gen !== this.sessionGen) {
        return;
      }

      const nextAttempt = this.state.reconnectAttempt + 1;
      if (nextAttempt <= MAX_RECONNECT_ATTEMPTS && this.wsPath) {
        const delayMs = Math.min(
          BASE_RECONNECT_DELAY_MS * 2 ** (nextAttempt - 1),
          MAX_RECONNECT_DELAY_MS
        );
        this.updateState({
          status: 'connecting',
          reconnectAttempt: nextAttempt,
          error: null,
        });
        this.reconnectTimer = globalThis.setTimeout(() => {
          this.reconnectTimer = null;
          this.openWebSocket(gen);
        }, delayMs);
      } else {
        // Gracefully retire expired/idle sessions to offline instead of leaving a harsh red AI · ERR badge
        this.detachWakeListeners();
        clearTabSession();
        this.browserSecret = null;
        this.wsPath = null;
        const message =
          'Previous Co-Pilot session expired while idle or disconnected — click Enable to start a fresh link.';
        this.updateState({
          status: 'offline',
          roomId: null,
          pairToken: null,
          clientName: null,
          pairedAt: null,
          expiresInSec: null,
          reconnectAttempt: 0,
          error: message,
        });
      }
    };
  }

  private handleServerEvent(evt: CopilotServerEvent): void {
    switch (evt.type) {
      case 'status': {
        this.updateState({
          status: evt.status,
          pairToken: evt.pairToken ?? this.state.pairToken,
          clientName:
            evt.status === 'waiting'
              ? null
              : (evt.clientName ?? this.state.clientName),
          pairedAt: evt.status === 'waiting' ? null : this.state.pairedAt,
          error: null,
        });
        break;
      }

      case 'agent_paired': {
        this.updateState({
          status: 'paired',
          clientName: evt.clientName,
          pairedAt: evt.pairedAt,
          error: null,
        });
        this.callbacks.onAgentPaired?.({
          clientName: evt.clientName,
          pairedAt: evt.pairedAt,
        });
        break;
      }

      case 'token_rotated': {
        const stored = loadTabSession();
        if (stored) {
          saveTabSession({ ...stored, pairToken: evt.pairToken });
        }
        this.updateState({
          status: 'waiting',
          pairToken: evt.pairToken,
          clientName: null,
          pairedAt: null,
          error: null,
        });
        this.callbacks.onTokenRotated?.(evt.pairToken);
        break;
      }

      case 'error': {
        this.updateState({ error: evt.message });
        this.callbacks.onError?.(evt.message);
        break;
      }

      case 'pong': {
        break;
      }

      case 'command': {
        // Execute incoming MCP commands strictly sequentially so back-to-back mutations never race
        this.commandQueue = this.commandQueue
          .then(() => this.handleCommand(evt))
          .catch(() => {
            // Errors are already handled & replied inside handleCommand
          });
        break;
      }
    }
  }

  private async handleCommand(msg: CopilotCommandMessage): Promise<void> {
    if (
      COPILOT_WRITE_TOOLS.has(msg.tool) &&
      this.state.permissionMode === 'read_only'
    ) {
      this.send({
        type: 'reply',
        reqId: msg.reqId,
        ok: false,
        error: READ_ONLY_BLOCKED_ERROR,
      });
      this.callbacks.onBlocked?.(msg, READ_ONLY_BLOCKED_ERROR);
      return;
    }

    if (!this.callbacks.onCommand) {
      this.send({
        type: 'reply',
        reqId: msg.reqId,
        ok: false,
        error: 'No browser command executor is registered.',
      });
      return;
    }

    try {
      const result = await this.callbacks.onCommand(msg);
      this.send({
        type: 'reply',
        reqId: msg.reqId,
        ok: true,
        result,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : String(err || 'Command failed.');
      this.send({
        type: 'reply',
        reqId: msg.reqId,
        ok: false,
        error: message,
      });
    }
  }

  private send(payload: CopilotClientMessage): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = globalThis.setInterval(() => {
      this.send({ type: 'ping' });
    }, HEARTBEAT_INTERVAL_MS);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      globalThis.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      globalThis.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private teardownSocket(clearReconnect: boolean): void {
    this.stopHeartbeat();
    if (clearReconnect) {
      this.clearReconnectTimer();
    }
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.close(1000, 'Session closed');
      } catch {
        // ignore close error on already-closed socket
      }
    }
  }

  private updateState(patch: Partial<CopilotClientState>): void {
    this.state = { ...this.state, ...patch };
    this.callbacks.onStateChange?.(this.getState());
  }
}
