import {describe, expect, test} from 'vitest';
import {chatReducer, initialChatState, pruneHistory, type ChatEvent, type ChatState} from './conversation.ts';

function apply(events: ChatEvent[], from: ChatState = initialChatState): ChatState {
  return events.reduce(chatReducer, from);
}

const userTurn: ChatEvent = {
  type: 'user-turn',
  turnId: 't1',
  text: 'what is on my calendar',
  at: 100,
  source: 'voice',
  queued: false,
  gate: 'wake-word',
};

describe('chatReducer', () => {
  test('renders a streamed reply progressively', () => {
    const state = apply([
      userTurn,
      {type: 'delta', turnId: 't1', text: 'Two ', at: 110},
      {type: 'delta', turnId: 't1', text: 'meetings.', at: 120},
    ]);

    expect(state.messages.map((message) => message.role)).toEqual(['user', 'agent']);
    expect(state.messages[1]!.text).toBe('Two meetings.');
    expect(state.messages[1]!.status).toBe('streaming');
    expect(state.activeTurnId).toBe('t1');
  });

  test('prefers the final text over accumulated deltas', () => {
    const state = apply([
      userTurn,
      {type: 'delta', turnId: 't1', text: 'Two mee', at: 110},
      {type: 'done', turnId: 't1', text: 'Two meetings today.', at: 130},
    ]);

    expect(state.messages[1]!.text).toBe('Two meetings today.');
    expect(state.messages[1]!.status).toBe('complete');
    expect(state.activeTurnId).toBeNull();
  });

  test('creates the agent message when only a done frame arrives', () => {
    const state = apply([userTurn, {type: 'done', turnId: 't1', text: 'Nothing today.', at: 130}]);

    expect(state.messages).toHaveLength(2);
    expect(state.messages[1]!.text).toBe('Nothing today.');
  });

  test('marks a queued turn as sent once it leaves the outbox', () => {
    const state = apply([
      {...userTurn, queued: true},
      {type: 'turn-sent', turnId: 't1', at: 150},
    ]);

    expect(state.messages[0]!.status).toBe('sent');
  });

  test('records a failure on both sides of the turn', () => {
    const state = apply([
      userTurn,
      {type: 'delta', turnId: 't1', text: 'Two ', at: 110},
      {type: 'failed', turnId: 't1', message: 'node busy', at: 140},
    ]);

    expect(state.messages[0]!.status).toBe('failed');
    expect(state.messages[1]!.error).toBe('node busy');
    expect(state.activeTurnId).toBeNull();
  });

  test('cancels an in-flight reply', () => {
    const state = apply([
      userTurn,
      {type: 'delta', turnId: 't1', text: 'Two ', at: 110},
      {type: 'cancelled', turnId: 't1', at: 150},
    ]);

    expect(state.messages[1]!.status).toBe('cancelled');
    expect(state.activeTurnId).toBeNull();
  });

  test('keeps voice metadata for the gate badge', () => {
    const state = apply([userTurn]);

    expect(state.messages[0]!.source).toBe('voice');
    expect(state.messages[0]!.gate).toBe('wake-word');
  });

  test('interleaves two turns without crossing their text', () => {
    const state = apply([
      userTurn,
      {type: 'user-turn', turnId: 't2', text: 'and tomorrow', at: 200, source: 'text', queued: false},
      {type: 'delta', turnId: 't1', text: 'Two meetings.', at: 210},
      {type: 'delta', turnId: 't2', text: 'One meeting.', at: 220},
    ]);

    const byTurn = Object.fromEntries(
      state.messages.filter((message) => message.role === 'agent').map((message) => [message.turnId, message.text]),
    );
    expect(byTurn).toEqual({t1: 'Two meetings.', t2: 'One meeting.'});
  });

  test('prunes history to a bounded window', () => {
    const events: ChatEvent[] = Array.from({length: 20}, (_, i) => ({
      type: 'system',
      id: `s${i}`,
      text: `note ${i}`,
      at: i,
    }));

    const state = pruneHistory(apply(events), 5);

    expect(state.messages).toHaveLength(5);
    expect(state.messages[0]!.text).toBe('note 15');
  });
});
