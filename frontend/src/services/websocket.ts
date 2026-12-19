import { pyrotechApi } from './api.ts';

export type WsConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface BackendEvent {
  type: string;
  emitted_at?: string;
  data: Record<string, unknown>;
}

export interface StreamOptions {
  mode: 'simulation' | 'hardware';
  writeToken?: string;
  onEvent: (event: BackendEvent) => void;
  onStateChange: (state: WsConnectionState, detail?: string) => void;
  connectTimeoutMs?: number;
  heartbeatIntervalMs?: number;
  heartbeatTimeoutMs?: number;
}

export function createEventStream(options: StreamOptions): () => void {
  let active = true;
  let socket: WebSocket | undefined;
  let reconnectTimer: number | undefined;
  let connectTimer: number | undefined;
  let heartbeatTimer: number | undefined;
  let attempt = 0;
  let handshakeComplete = false;
  let lastMessageAt = 0;

  const connectTimeoutMs = options.connectTimeoutMs ?? 8000;
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 10000;
  const heartbeatTimeoutMs = options.heartbeatTimeoutMs ?? 20000;

  const clearTimers = () => {
    if (reconnectTimer !== undefined) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = undefined;
    }
    if (connectTimer !== undefined) {
      window.clearTimeout(connectTimer);
      connectTimer = undefined;
    }
    if (heartbeatTimer !== undefined) {
      window.clearTimeout(heartbeatTimer);
      heartbeatTimer = undefined;
    }
  };

  const scheduleReconnect = (detail?: string) => {
    if (!active) return;
    clearTimers();
    attempt += 1;
    const delayMs = Math.min(10000, Math.round(1000 * Math.pow(1.5, Math.min(attempt, 6))));
    options.onStateChange('reconnecting', detail);
    reconnectTimer = window.setTimeout(() => {
      void connect();
    }, delayMs);
  };

  const scheduleHeartbeat = (current: WebSocket) => {
    if (!active || current.readyState !== WebSocket.OPEN) return;
    heartbeatTimer = window.setTimeout(() => {
      if (!active || current.readyState !== WebSocket.OPEN) return;
      if (Date.now() - lastMessageAt > heartbeatTimeoutMs) {
        current.close(4000, 'Heartbeat timeout');
        return;
      }
      try {
        current.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
      } catch {
        current.close(4001, 'Heartbeat send failed');
        return;
      }
      scheduleHeartbeat(current);
    }, heartbeatIntervalMs);
  };

  const connect = async () => {
    if (!active) return;
    clearTimers();
    handshakeComplete = false;
    options.onStateChange(attempt === 0 ? 'connecting' : 'reconnecting');

    const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.host;
    let url = `${scheme}//${host}/ws/simulation`;

    if (options.writeToken) {
      try {
        const { ticket } = await pyrotechApi.createWsTicket(options.writeToken);
        if (!active) return;
        url = `${scheme}//${host}/ws/events?ticket=${encodeURIComponent(ticket)}`;
      } catch {
        if (!active) return;
        if (options.mode === 'hardware') {
          scheduleReconnect('Unable to obtain WebSocket ticket');
          return;
        }
      }
    } else if (options.mode === 'hardware') {
      options.onStateChange('disconnected', 'Write token required for hardware /ws/events stream');
      return;
    }

    try {
      const current = new WebSocket(url);
      socket = current;

      connectTimer = window.setTimeout(() => {
        if (!handshakeComplete && active) {
          current.close(4002, 'Connection handshake timeout');
        }
      }, connectTimeoutMs);

      current.onopen = () => {
        lastMessageAt = Date.now();
        // Do not mark connected until the backend sends connection.ready
      };

      current.onmessage = (message) => {
        lastMessageAt = Date.now();
        try {
          const parsed = JSON.parse(message.data) as BackendEvent;
          if (parsed.type === 'connection.ready') {
            handshakeComplete = true;
            attempt = 0;
            if (connectTimer !== undefined) {
              window.clearTimeout(connectTimer);
              connectTimer = undefined;
            }
            options.onStateChange('connected');
            scheduleHeartbeat(current);
            options.onEvent(parsed);
            return;
          }
          if (parsed.type === 'ping') {
            if (current.readyState === WebSocket.OPEN) {
              current.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
            }
            return;
          }
          if (parsed.type === 'pong') {
            return;
          }
          options.onEvent(parsed);
        } catch {
          // Ignore malformed frames; keep stream alive
        }
      };

      current.onerror = () => {
        current.close();
      };

      current.onclose = (event) => {
        if (connectTimer !== undefined) {
          window.clearTimeout(connectTimer);
          connectTimer = undefined;
        }
        if (heartbeatTimer !== undefined) {
          window.clearTimeout(heartbeatTimer);
          heartbeatTimer = undefined;
        }
        if (!active) {
          options.onStateChange('disconnected');
          return;
        }
        const reason = event.reason || `Stream closed (${event.code})`;
        scheduleReconnect(reason);
      };
    } catch {
      scheduleReconnect('WebSocket connection error');
    }
  };

  void connect();

  return () => {
    active = false;
    clearTimers();
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
      socket.close();
    }
    options.onStateChange('disconnected');
  };
}
