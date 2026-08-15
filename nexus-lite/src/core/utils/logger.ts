export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogEntry = {
  at: number;
  level: LogLevel;
  scope: string;
  message: string;
  data?: Record<string, unknown>;
};

const levelRank: Record<LogLevel, number> = {debug: 10, info: 20, warn: 30, error: 40};

/**
 * Ring-buffered logger. The Diagnostics screen renders the buffer, which is the
 * only way to debug the voice pipeline on a phone with no console attached.
 */
export class RingLogger {
  #entries: LogEntry[] = [];
  #minLevel: LogLevel = 'debug';

  constructor(private readonly capacity = 300, private readonly now: () => number = Date.now) {}

  setMinLevel(level: LogLevel): void {
    this.#minLevel = level;
  }

  scoped(scope: string) {
    return {
      debug: (message: string, data?: Record<string, unknown>) => this.log('debug', scope, message, data),
      info: (message: string, data?: Record<string, unknown>) => this.log('info', scope, message, data),
      warn: (message: string, data?: Record<string, unknown>) => this.log('warn', scope, message, data),
      error: (message: string, data?: Record<string, unknown>) => this.log('error', scope, message, data),
    };
  }

  log(level: LogLevel, scope: string, message: string, data?: Record<string, unknown>): void {
    if (levelRank[level] < levelRank[this.#minLevel]) return;
    this.#entries.push({at: this.now(), level, scope, message, ...(data ? {data} : {})});
    if (this.#entries.length > this.capacity) {
      this.#entries.splice(0, this.#entries.length - this.capacity);
    }
  }

  entries(): readonly LogEntry[] {
    return this.#entries;
  }

  clear(): void {
    this.#entries = [];
  }
}

export type ScopedLogger = ReturnType<RingLogger['scoped']>;

export const appLogger = new RingLogger();
