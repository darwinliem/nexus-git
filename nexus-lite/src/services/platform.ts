import type {HttpFetch} from '../core/control/client.ts';
import type {Prober} from '../core/transport/discovery.ts';
import type {SocketFactory} from '../core/transport/mesh-client.ts';

/** React Native's fetch, adapted to the shape `ControlClient` expects. */
export const rnFetch: HttpFetch = async (url, request) => {
  const response = await fetch(url, {
    method: request.method,
    headers: request.headers,
    ...(request.body === undefined ? {} : {body: request.body}),
  });
  return {ok: response.ok, status: response.status, text: () => response.text()};
};

/** React Native's WebSocket, adapted to the shape `MeshClient` expects. */
export const rnSocketFactory: SocketFactory = (url, handlers) => {
  const socket = new WebSocket(url);
  socket.onopen = () => handlers.onOpen();
  socket.onmessage = (event: WebSocketMessageEvent) => {
    if (typeof event.data === 'string') handlers.onMessage(event.data);
  };
  socket.onclose = (event: WebSocketCloseEvent) => {
    handlers.onClose({
      ...(event.code === undefined ? {} : {code: event.code}),
      ...(event.reason === undefined ? {} : {reason: event.reason}),
    });
  };
  socket.onerror = () => handlers.onError(new Error('websocket error'));
  return {
    send: (data) => socket.send(data),
    close: (code, reason) => socket.close(code, reason),
  };
};

/**
 * Health probe used to choose between a node's mesh addresses. It measures
 * round-trip time rather than just reachability, because a node answering on
 * both Wi-Fi and a relayed mesh path is reachable twice at very different costs.
 */
export function createProber(): Prober {
  return async (url, timeoutMs) => {
    const origin = url.replace(/^ws/u, 'http').replace(/\/[^/]*$/u, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const startedAt = Date.now();
    try {
      const response = await fetch(`${origin}/healthz`, {signal: controller.signal});
      return {ok: response.ok, latencyMs: Date.now() - startedAt};
    } catch (error) {
      return {
        ok: false,
        latencyMs: Number.POSITIVE_INFINITY,
        detail: error instanceof Error ? error.message : 'probe failed',
      };
    } finally {
      clearTimeout(timer);
    }
  };
}
