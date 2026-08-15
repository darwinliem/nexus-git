import type {TurnContext} from './protocol.ts';

export type OutboxEntry = {
  turnId: string;
  text: string;
  context: TurnContext;
  queuedAt: number;
  attempts: number;
  lastAttemptAt: number | null;
};

export type OutboxSnapshot = {entries: OutboxEntry[]};

/**
 * Turns captured while the node is unreachable.
 *
 * A phone on a mesh loses the node constantly - lock screen, cell handover,
 * VPN re-key. Speech is transcribed on device regardless, so the text survives
 * the outage and is delivered in order once the node is back.
 */
export class Outbox {
  #entries: OutboxEntry[] = [];

  constructor(private readonly limit: number) {}

  get size(): number {
    return this.#entries.length;
  }

  entries(): readonly OutboxEntry[] {
    return this.#entries;
  }

  enqueue(entry: Omit<OutboxEntry, 'attempts' | 'lastAttemptAt'>): OutboxEntry {
    const queued: OutboxEntry = {...entry, attempts: 0, lastAttemptAt: null};
    this.#entries.push(queued);
    // Drop the oldest turns first: a stale question is worth less than a fresh one.
    if (this.#entries.length > this.limit) this.#entries.splice(0, this.#entries.length - this.limit);
    return queued;
  }

  peek(): OutboxEntry | null {
    return this.#entries[0] ?? null;
  }

  markAttempt(turnId: string, at: number): void {
    const entry = this.#entries.find((item) => item.turnId === turnId);
    if (!entry) return;
    entry.attempts += 1;
    entry.lastAttemptAt = at;
  }

  remove(turnId: string): boolean {
    const index = this.#entries.findIndex((entry) => entry.turnId === turnId);
    if (index === -1) return false;
    this.#entries.splice(index, 1);
    return true;
  }

  /** Gives up on turns that keep failing so a poison entry cannot block the queue. */
  pruneFailed(maxAttempts: number): OutboxEntry[] {
    const dropped = this.#entries.filter((entry) => entry.attempts >= maxAttempts);
    this.#entries = this.#entries.filter((entry) => entry.attempts < maxAttempts);
    return dropped;
  }

  clear(): void {
    this.#entries = [];
  }

  serialize(): OutboxSnapshot {
    return {entries: this.#entries.map((entry) => ({...entry}))};
  }

  restore(snapshot: OutboxSnapshot): void {
    this.#entries = snapshot.entries.slice(-this.limit).map((entry) => ({...entry}));
  }
}
