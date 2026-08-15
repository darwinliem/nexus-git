import type {ServerFrame} from './protocol.ts';
import type {SocketFactory, SocketHandlers, SocketLike, TimerHandle, Timers} from './mesh-client.ts';

/** Timers a test drives by hand, so reconnect and heartbeat logic is deterministic. */
export class ManualTimers implements Timers {
  #tasks = new Map<number, {at: number; callback: () => void}>();
  #sequence = 0;
  now = 0;

  setTimeout = (callback: () => void, ms: number): TimerHandle => {
    const id = ++this.#sequence;
    this.#tasks.set(id, {at: this.now + ms, callback});
    return id;
  };

  clearTimeout = (handle: TimerHandle): void => {
    this.#tasks.delete(handle as number);
  };

  /** Runs every callback due within `ms`, in order, including ones scheduled meanwhile. */
  advance(ms: number): void {
    const end = this.now + ms;
    for (;;) {
      const due = [...this.#tasks.entries()]
        .filter(([, task]) => task.at <= end)
        .sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      const [id, task] = due;
      this.#tasks.delete(id);
      this.now = task.at;
      task.callback();
    }
    this.now = end;
  }

  get pending(): number {
    return this.#tasks.size;
  }
}

export class FakeSocket implements SocketLike {
  readonly sent: string[] = [];
  closed: {code?: number; reason?: string} | null = null;

  constructor(readonly url: string, private readonly handlers: SocketHandlers) {}

  send(data: string): void {
    if (this.closed) throw new Error('socket is closed');
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.closed = {...(code === undefined ? {} : {code}), ...(reason === undefined ? {} : {reason})};
  }

  open(): void {
    this.handlers.onOpen();
  }

  deliver(frame: ServerFrame): void {
    this.handlers.onMessage(JSON.stringify(frame));
  }

  deliverRaw(data: string): void {
    this.handlers.onMessage(data);
  }

  fail(reason = 'connection lost'): void {
    this.closed = {reason};
    this.handlers.onClose({reason});
  }

  frames(): Record<string, unknown>[] {
    return this.sent.map((raw) => JSON.parse(raw) as Record<string, unknown>);
  }

  lastFrame(): Record<string, unknown> | undefined {
    return this.frames().at(-1);
  }
}

export function fakeSocketFactory(): {factory: SocketFactory; sockets: FakeSocket[]} {
  const sockets: FakeSocket[] = [];
  const factory: SocketFactory = (url, handlers) => {
    const socket = new FakeSocket(url, handlers);
    sockets.push(socket);
    return socket;
  };
  return {factory, sockets};
}
