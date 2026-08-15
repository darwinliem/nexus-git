import type {TransportTuning} from '../../config/tuning.ts';
import {defaultTuning} from '../../config/tuning.ts';
import {Backoff} from '../utils/backoff.ts';
import {Emitter} from '../utils/emitter.ts';
import {createIdFactory, type IdFactory} from '../utils/ids.ts';
import {inspectEndpoint} from './endpoint.ts';
import {Outbox, type OutboxEntry} from './outbox.ts';
import {
  decodeFrame,
  encodeFrame,
  protocolVersion,
  ProtocolError,
  type ClientFrame,
  type ProtocolErrorCode,
  type ServerFrame,
  type TurnContext,
} from './protocol.ts';

export type SocketHandlers = {
  onOpen: () => void;
  onMessage: (data: string) => void;
  onClose: (info: {code?: number; reason?: string}) => void;
  onError: (error: Error) => void;
};

export type SocketLike = {
  send(data: string): void;
  close(code?: number, reason?: string): void;
};

/** Injected so tests drive a fake socket and RN supplies a real WebSocket. */
export type SocketFactory = (url: string, handlers: SocketHandlers) => SocketLike;

export type TimerHandle = unknown;

export type Timers = {
  setTimeout: (callback: () => void, ms: number) => TimerHandle;
  clearTimeout: (handle: TimerHandle) => void;
};

export const systemTimers: Timers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export type MeshCredentials = {
  orgId: string;
  nodeId: string;
  deviceId: string;
  deviceToken: string;
};

export type ClientIdentity = {name: string; version: string; platform: string};

export type MeshStatus = 'idle' | 'connecting' | 'handshaking' | 'ready' | 'backoff' | 'closed';

export type NodeSession = {
  nodeId: string;
  nodeName: string;
  model: string;
  capabilities: string[];
  heartbeatSeconds?: number;
};

export type MeshEvents = {
  status: {status: MeshStatus; detail?: string};
  ready: NodeSession;
  delta: {turnId: string; text: string};
  done: {turnId: string; text: string; endedWithQuestion: boolean};
  error: {code: ProtocolErrorCode; message: string; turnId?: string};
  notice: {level: 'info' | 'warn'; message: string};
  queued: {turnId: string; size: number};
  dropped: {entries: OutboxEntry[]};
};

export type MeshClientOptions = {
  endpoint: string;
  credentials: MeshCredentials;
  client: ClientIdentity;
  capabilities?: string[];
  tuning?: TransportTuning;
  socketFactory: SocketFactory;
  timers?: Timers;
  now?: () => number;
  random?: () => number;
  idFactory?: IdFactory;
  /** Delivery attempts before a queued turn is abandoned. */
  maxTurnAttempts?: number;
};

export type SendResult = {turnId: string; queued: boolean};

/**
 * Long-lived connection to one Nexus Node over the mesh.
 *
 * Responsibilities: authenticate the device, keep the socket alive through
 * mobile network churn, stream reply deltas back, and hold turns in an outbox
 * whenever the node is unreachable so nothing the user said is lost.
 */
export class MeshClient {
  readonly events = new Emitter<MeshEvents>();
  readonly #outbox: Outbox;
  readonly #tuning: TransportTuning;
  readonly #timers: Timers;
  readonly #now: () => number;
  readonly #nextId: IdFactory;
  readonly #backoff: Backoff;
  readonly #maxTurnAttempts: number;

  #socket: SocketLike | null = null;
  #status: MeshStatus = 'idle';
  #enabled = false;
  #session: NodeSession | null = null;
  #helloId: string | null = null;
  #handshakeTimer: TimerHandle = null;
  #pingTimer: TimerHandle = null;
  #pongTimer: TimerHandle = null;
  #reconnectTimer: TimerHandle = null;
  #inFlight = new Set<string>();

  constructor(private readonly options: MeshClientOptions) {
    this.#tuning = options.tuning ?? defaultTuning.transport;
    this.#timers = options.timers ?? systemTimers;
    this.#now = options.now ?? Date.now;
    this.#nextId = options.idFactory ?? createIdFactory('f');
    this.#outbox = new Outbox(this.#tuning.outboxLimit);
    this.#maxTurnAttempts = options.maxTurnAttempts ?? 3;
    this.#backoff = new Backoff({
      minMs: this.#tuning.backoffMinMs,
      maxMs: this.#tuning.backoffMaxMs,
      factor: this.#tuning.backoffFactor,
      jitter: this.#tuning.backoffJitter,
      ...(options.random ? {random: options.random} : {}),
    });
  }

  get status(): MeshStatus {
    return this.#status;
  }

  get session(): NodeSession | null {
    return this.#session;
  }

  get pending(): readonly OutboxEntry[] {
    return this.#outbox.entries();
  }

  restoreOutbox(entries: readonly OutboxEntry[]): void {
    this.#outbox.restore({entries: entries.map((entry) => ({...entry}))});
  }

  connect(): void {
    this.#enabled = true;
    if (this.#socket || this.#status === 'connecting' || this.#status === 'handshaking') return;
    this.#openSocket();
  }

  close(): void {
    this.#enabled = false;
    this.#clearTimers();
    this.#teardownSocket(1000, 'client closed');
    this.#setStatus('closed');
  }

  /**
   * Queues a turn and sends it when possible. The turn id is stable across
   * retries so the node can deduplicate a turn it already answered.
   */
  sendTurn(text: string, context: TurnContext, turnId = this.#nextId()): SendResult {
    const entry = this.#outbox.enqueue({turnId, text, context, queuedAt: this.#now()});
    if (this.#status === 'ready') {
      this.#deliver(entry);
      return {turnId, queued: false};
    }
    this.events.emit('queued', {turnId, size: this.#outbox.size});
    if (this.#enabled) this.connect();
    return {turnId, queued: true};
  }

  cancel(turnId: string): void {
    this.#outbox.remove(turnId);
    this.#inFlight.delete(turnId);
    if (this.#status === 'ready') this.#write({t: 'cancel', id: this.#nextId(), turnId});
  }

  #openSocket(): void {
    const endpoint = inspectEndpoint(this.options.endpoint);
    if (endpoint.kind === 'invalid') {
      this.events.emit('error', {code: 'internal', message: endpoint.reason});
      this.#scheduleReconnect();
      return;
    }

    this.#setStatus('connecting');
    try {
      this.#socket = this.options.socketFactory(endpoint.url, {
        onOpen: () => this.#onOpen(),
        onMessage: (data) => this.#onMessage(data),
        onClose: (info) => this.#onClose(info.reason ?? 'socket closed'),
        onError: (error) => this.#onClose(error.message),
      });
    } catch (error) {
      this.#onClose(error instanceof Error ? error.message : 'socket failed to open');
    }
  }

  #onOpen(): void {
    this.#setStatus('handshaking');
    this.#helloId = this.#nextId();
    const {credentials, client, capabilities} = this.options;
    this.#write({
      t: 'hello',
      v: protocolVersion,
      id: this.#helloId,
      orgId: credentials.orgId,
      nodeId: credentials.nodeId,
      deviceId: credentials.deviceId,
      deviceToken: credentials.deviceToken,
      capabilities: capabilities ?? ['text', 'voice', 'local-stt', 'local-tts', 'speaker-id'],
      client,
    });
    this.#handshakeTimer = this.#timers.setTimeout(() => {
      this.#onClose('handshake timed out');
    }, this.#tuning.handshakeTimeoutMs);
  }

  #onMessage(data: string): void {
    let frame: ServerFrame;
    try {
      frame = decodeFrame(data);
    } catch (error) {
      const protocolError = error instanceof ProtocolError ? error : new ProtocolError('bad-frame', String(error));
      this.events.emit('error', {code: protocolError.code, message: protocolError.message});
      return;
    }
    this.#handleFrame(frame);
  }

  #handleFrame(frame: ServerFrame): void {
    switch (frame.t) {
      case 'ready': {
        this.#timers.clearTimeout(this.#handshakeTimer);
        this.#handshakeTimer = null;
        this.#session = frame.session;
        this.#backoff.reset();
        this.#setStatus('ready');
        this.events.emit('ready', frame.session);
        this.#startHeartbeat();
        this.#flushOutbox();
        break;
      }
      case 'pong':
        this.#timers.clearTimeout(this.#pongTimer);
        this.#pongTimer = null;
        break;
      case 'delta':
        this.events.emit('delta', {turnId: frame.turnId, text: frame.text});
        break;
      case 'done':
        this.#outbox.remove(frame.turnId);
        this.#inFlight.delete(frame.turnId);
        this.events.emit('done', {
          turnId: frame.turnId,
          text: frame.text,
          endedWithQuestion: frame.endedWithQuestion === true,
        });
        break;
      case 'error': {
        if (frame.turnId) {
          // Retrying a turn the node refused would just loop; drop it.
          this.#outbox.remove(frame.turnId);
          this.#inFlight.delete(frame.turnId);
        }
        this.events.emit('error', {
          code: frame.code,
          message: frame.message,
          ...(frame.turnId ? {turnId: frame.turnId} : {}),
        });
        if (isFatal(frame.code)) {
          this.#enabled = false;
          this.#clearTimers();
          this.#teardownSocket(4001, frame.code);
          this.#setStatus('closed', frame.message);
        }
        break;
      }
      case 'notice':
        this.events.emit('notice', {level: frame.level, message: frame.message});
        break;
    }
  }

  #onClose(detail: string): void {
    this.#clearTimers();
    this.#teardownSocket();
    this.#session = null;
    this.#inFlight.clear();
    if (!this.#enabled) {
      this.#setStatus('closed', detail);
      return;
    }
    this.#scheduleReconnect(detail);
  }

  #scheduleReconnect(detail?: string): void {
    const delay = this.#backoff.next();
    this.#setStatus('backoff', detail ? `${detail} - retrying in ${delay}ms` : `retrying in ${delay}ms`);
    this.#reconnectTimer = this.#timers.setTimeout(() => {
      this.#reconnectTimer = null;
      if (this.#enabled) this.#openSocket();
    }, delay);
  }

  #startHeartbeat(): void {
    this.#timers.clearTimeout(this.#pingTimer);
    const interval = this.#session?.heartbeatSeconds
      ? this.#session.heartbeatSeconds * 1000
      : this.#tuning.pingIntervalMs;
    this.#pingTimer = this.#timers.setTimeout(() => {
      if (this.#status !== 'ready') return;
      this.#write({t: 'ping', id: this.#nextId(), at: this.#now()});
      this.#pongTimer = this.#timers.setTimeout(() => {
        this.#onClose('heartbeat timed out');
      }, this.#tuning.pongTimeoutMs);
      this.#startHeartbeat();
    }, interval);
  }

  #flushOutbox(): void {
    const dropped = this.#outbox.pruneFailed(this.#maxTurnAttempts);
    if (dropped.length) this.events.emit('dropped', {entries: dropped});
    for (const entry of this.#outbox.entries()) this.#deliver(entry);
  }

  #deliver(entry: OutboxEntry): void {
    this.#outbox.markAttempt(entry.turnId, this.#now());
    this.#inFlight.add(entry.turnId);
    this.#write({
      t: 'turn',
      id: this.#nextId(),
      turnId: entry.turnId,
      text: entry.text,
      context: entry.context,
      at: entry.queuedAt,
    });
  }

  #write(frame: ClientFrame): void {
    if (!this.#socket) return;
    try {
      this.#socket.send(encodeFrame(frame));
    } catch (error) {
      this.#onClose(error instanceof Error ? error.message : 'socket write failed');
    }
  }

  #teardownSocket(code?: number, reason?: string): void {
    const socket = this.#socket;
    this.#socket = null;
    if (!socket) return;
    try {
      socket.close(code, reason);
    } catch {
      // A socket that throws on close is already gone.
    }
  }

  #clearTimers(): void {
    for (const handle of [this.#handshakeTimer, this.#pingTimer, this.#pongTimer, this.#reconnectTimer]) {
      if (handle != null) this.#timers.clearTimeout(handle);
    }
    this.#handshakeTimer = null;
    this.#pingTimer = null;
    this.#pongTimer = null;
    this.#reconnectTimer = null;
  }

  #setStatus(status: MeshStatus, detail?: string): void {
    this.#status = status;
    this.events.emit('status', {status, ...(detail ? {detail} : {})});
  }
}

function isFatal(code: ProtocolErrorCode): boolean {
  return code === 'unauthorized' || code === 'unknown-device' || code === 'unknown-node' || code === 'version-mismatch';
}
