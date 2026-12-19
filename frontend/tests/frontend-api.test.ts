import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError, pyrotechApi } from '../src/services/api.ts';
import { createEventStream } from '../src/services/websocket.ts';

test('pyrotechApi sends GET and authenticated POST requests and handles errors', async () => {
  const calls: Array<{ url: string; method: string; token: string | null; body: string | null }> = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({
      url,
      method: init?.method ?? 'GET',
      token: headers.get('X-API-Token'),
      body: typeof init?.body === 'string' ? init.body : null,
    });
    if (url.endsWith('/api/simulation/stop')) {
      return new Response(JSON.stringify({ detail: 'Invalid token' }), { status: 401 });
    }
    return new Response(JSON.stringify({ ok: true, service: 'pyrotech-fastapi', scenario: 'NORMAL', running: true }), {
      status: 200,
    });
  }) as typeof fetch;

  try {
    const health = await pyrotechApi.getHealth();
    assert.equal(health.ok, true);
    assert.equal(calls[0].url, '/api/system/health');
    assert.equal(calls[0].method, 'GET');

    const started = await pyrotechApi.startSimulation('secret-token', 'POSSIBLE_FIRE');
    assert.equal(started.running, true);
    assert.equal(calls[1].url, '/api/simulation/start');
    assert.equal(calls[1].method, 'POST');
    assert.equal(calls[1].token, 'secret-token');
    assert.equal(calls[1].body, JSON.stringify({ scenario: 'POSSIBLE_FIRE' }));

    await assert.rejects(
      () => pyrotechApi.stopSimulation('bad-token'),
      (err: unknown) => err instanceof ApiError && err.status === 401 && err.message === 'Invalid token',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('createEventStream connects, parses events, and reconnects on close', async () => {
  const originalWindow = (globalThis as Record<string, unknown>).window;
  const originalWebSocket = (globalThis as Record<string, unknown>).WebSocket;

  const createdUrls: string[] = [];
  const states: string[] = [];
  const receivedEvents: Array<{ type: string }> = [];
  let scheduledReconnect: (() => void) | null = null;
  let nextTimerId = 1;
  let lastCreatedSocket: MockWebSocket | null = null;

  class MockWebSocket {
    static OPEN = 1;
    static CONNECTING = 0;
    readyState = MockWebSocket.CONNECTING;
    onopen: (() => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    onerror: (() => void) | null = null;
    onclose: ((event: { code: number; reason: string }) => void) | null = null;

    constructor(url: string) {
      createdUrls.push(url);
      lastCreatedSocket = this;
      queueMicrotask(() => {
        this.readyState = MockWebSocket.OPEN;
        this.onopen?.();
        this.onmessage?.({
          data: JSON.stringify({ type: 'connection.ready', data: { mode: 'simulation' } }),
        });
        this.onmessage?.({
          data: JSON.stringify({ type: 'telemetry.sample', data: { dataOrigin: 'SIMULATED' } }),
        });
      });
    }

    send() {}

    close() {
      this.readyState = 3;
      this.onclose?.({ code: 1006, reason: 'closed' });
    }
  }

  (globalThis as Record<string, unknown>).window = {
    location: { protocol: 'http:', host: 'localhost:5173' },
    setTimeout: (fn: () => void, delay?: number) => {
      // Reconnect backoff is <= 10000 and != 8000 (connect timeout) and != 10000 (heartbeat)
      if (delay !== 8000 && delay !== 10000) {
        scheduledReconnect = fn;
      }
      return nextTimerId++;
    },
    clearTimeout: () => {},
  };
  (globalThis as Record<string, unknown>).WebSocket = MockWebSocket;

  try {
    const disconnect = createEventStream({
      mode: 'simulation',
      onEvent: (ev) => receivedEvents.push({ type: ev.type }),
      onStateChange: (state) => states.push(state),
    });

    await new Promise((r) => setTimeout(r, 20));
    assert.equal(createdUrls[0], 'ws://localhost:5173/ws/simulation');
    assert.ok(states.includes('connected'));
    assert.deepEqual(receivedEvents, [{ type: 'connection.ready' }, { type: 'telemetry.sample' }]);
    assert.equal(scheduledReconnect, null);

    // Simulate unexpected disconnect -> should transition to reconnecting and schedule backoff
    lastCreatedSocket?.close();
    assert.ok(states.includes('reconnecting'));
    assert.equal(typeof scheduledReconnect, 'function');

    disconnect();
    assert.ok(states.includes('disconnected'));
  } finally {
    (globalThis as Record<string, unknown>).window = originalWindow;
    (globalThis as Record<string, unknown>).WebSocket = originalWebSocket;
  }
});
