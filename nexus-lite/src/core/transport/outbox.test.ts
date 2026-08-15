import {describe, expect, test} from 'vitest';
import {Outbox} from './outbox.ts';

function entry(turnId: string, at = 0) {
  return {turnId, text: `turn ${turnId}`, context: {source: 'text' as const}, queuedAt: at};
}

describe('Outbox', () => {
  test('keeps turns in order and removes them once answered', () => {
    const outbox = new Outbox(10);
    outbox.enqueue(entry('a'));
    outbox.enqueue(entry('b'));

    expect(outbox.peek()?.turnId).toBe('a');
    expect(outbox.remove('a')).toBe(true);
    expect(outbox.peek()?.turnId).toBe('b');
    expect(outbox.remove('missing')).toBe(false);
  });

  test('drops the oldest turns when the queue is full', () => {
    const outbox = new Outbox(2);
    outbox.enqueue(entry('a'));
    outbox.enqueue(entry('b'));
    outbox.enqueue(entry('c'));

    expect(outbox.entries().map((item) => item.turnId)).toEqual(['b', 'c']);
  });

  test('abandons a turn that keeps failing', () => {
    const outbox = new Outbox(10);
    outbox.enqueue(entry('a'));
    outbox.enqueue(entry('b'));
    for (let i = 0; i < 3; i++) outbox.markAttempt('a', i);

    const dropped = outbox.pruneFailed(3);

    expect(dropped.map((item) => item.turnId)).toEqual(['a']);
    expect(outbox.entries().map((item) => item.turnId)).toEqual(['b']);
  });

  test('survives a restart', () => {
    const outbox = new Outbox(10);
    outbox.enqueue(entry('a', 5));
    const snapshot = outbox.serialize();

    const restored = new Outbox(10);
    restored.restore(snapshot);

    expect(restored.entries()).toEqual(outbox.entries());
  });

  test('restoring more than the limit keeps the newest turns', () => {
    const source = new Outbox(10);
    source.enqueue(entry('a'));
    source.enqueue(entry('b'));
    source.enqueue(entry('c'));

    const restored = new Outbox(2);
    restored.restore(source.serialize());

    expect(restored.entries().map((item) => item.turnId)).toEqual(['b', 'c']);
  });
});
