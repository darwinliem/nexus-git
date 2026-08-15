/**
 * Nexus Mesh Protocol (NMP) v1.
 *
 * Newline-free JSON frames over a single WebSocket, carried inside the private
 * mesh (WireGuard / Tailscale / Nebula). The mesh provides transport encryption
 * and peer authentication; this layer adds device authorisation, turn
 * correlation and streaming.
 */
export const protocolVersion = 1;

export type TurnSource = 'text' | 'voice';

/** Everything Nexus Lite knows about how a voice turn was captured. */
export type TurnContext = {
  source: TurnSource;
  /** Speaker profile that was matched, when the turn came from voice. */
  speakerId?: string | null;
  speakerScore?: number;
  /** Gate code that let the turn through, e.g. `wake-word`. */
  gate?: string;
  /** Probability the utterance was addressed to Nexus. */
  addressingScore?: number;
  /** Locale hint for the node's own tooling. */
  locale?: string;
};

export type ClientFrame =
  | {
      t: 'hello';
      v: number;
      id: string;
      orgId: string;
      nodeId: string;
      deviceId: string;
      deviceToken: string;
      /** Client feature flags the node may switch behaviour on. */
      capabilities: string[];
      client: {name: string; version: string; platform: string};
    }
  | {t: 'ping'; id: string; at: number}
  | {t: 'turn'; id: string; turnId: string; text: string; context: TurnContext; at: number}
  | {t: 'cancel'; id: string; turnId: string}
  | {t: 'ack'; id: string; turnId: string};

export type ServerFrame =
  | {
      t: 'ready';
      id: string;
      replyTo: string;
      session: {
        nodeId: string;
        nodeName: string;
        model: string;
        capabilities: string[];
        /** Seconds; the node may ask for a slower heartbeat than we default to. */
        heartbeatSeconds?: number;
      };
    }
  | {t: 'pong'; id: string; replyTo: string; at: number}
  | {t: 'delta'; id: string; turnId: string; text: string}
  | {t: 'done'; id: string; turnId: string; text: string; endedWithQuestion?: boolean}
  | {t: 'error'; id: string; turnId?: string; replyTo?: string; code: ProtocolErrorCode; message: string}
  | {t: 'notice'; id: string; level: 'info' | 'warn'; message: string};

export type ProtocolErrorCode =
  | 'unauthorized'
  | 'unknown-device'
  | 'unknown-node'
  | 'version-mismatch'
  | 'rate-limited'
  | 'node-busy'
  | 'internal'
  | 'bad-frame';

export class ProtocolError extends Error {
  constructor(readonly code: ProtocolErrorCode, message: string) {
    super(message);
    this.name = 'ProtocolError';
  }
}

export function encodeFrame(frame: ClientFrame): string {
  return JSON.stringify(frame);
}

export function decodeFrame(raw: string): ServerFrame {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ProtocolError('bad-frame', 'frame is not valid JSON');
  }
  return validateServerFrame(parsed);
}

export function validateServerFrame(value: unknown): ServerFrame {
  if (typeof value !== 'object' || value === null) throw new ProtocolError('bad-frame', 'frame is not an object');
  const frame = value as Record<string, unknown>;
  const type = frame.t;
  if (typeof type !== 'string') throw new ProtocolError('bad-frame', 'frame has no type');
  if (typeof frame.id !== 'string') throw new ProtocolError('bad-frame', `${type} frame has no id`);

  switch (type) {
    case 'ready':
      requireString(frame, 'replyTo', type);
      requireObject(frame, 'session', type);
      return frame as unknown as ServerFrame;
    case 'pong':
      requireString(frame, 'replyTo', type);
      return frame as unknown as ServerFrame;
    case 'delta':
      requireString(frame, 'turnId', type);
      requireString(frame, 'text', type);
      return frame as unknown as ServerFrame;
    case 'done':
      requireString(frame, 'turnId', type);
      requireString(frame, 'text', type);
      return frame as unknown as ServerFrame;
    case 'error':
      requireString(frame, 'code', type);
      requireString(frame, 'message', type);
      return frame as unknown as ServerFrame;
    case 'notice':
      requireString(frame, 'message', type);
      return frame as unknown as ServerFrame;
    default:
      throw new ProtocolError('bad-frame', `unknown frame type "${type}"`);
  }
}

function requireString(frame: Record<string, unknown>, key: string, type: string): void {
  if (typeof frame[key] !== 'string') throw new ProtocolError('bad-frame', `${type} frame is missing "${key}"`);
}

function requireObject(frame: Record<string, unknown>, key: string, type: string): void {
  if (typeof frame[key] !== 'object' || frame[key] === null) {
    throw new ProtocolError('bad-frame', `${type} frame is missing "${key}"`);
  }
}
