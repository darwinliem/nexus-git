import type {TurnSource} from '../transport/protocol.ts';

export type MessageRole = 'user' | 'agent' | 'system';

export type MessageStatus = 'queued' | 'sent' | 'streaming' | 'complete' | 'failed' | 'cancelled';

export type ChatMessage = {
  id: string;
  turnId: string;
  role: MessageRole;
  text: string;
  status: MessageStatus;
  at: number;
  updatedAt: number;
  source?: TurnSource;
  /** Gate code for voice turns, e.g. `wake-word` - rendered as a small badge. */
  gate?: string;
  error?: string;
};

export type ChatState = {
  messages: ChatMessage[];
  /** Turn currently streaming a reply, if any. */
  activeTurnId: string | null;
};

export type ChatEvent =
  | {type: 'user-turn'; turnId: string; text: string; at: number; source: TurnSource; queued: boolean; gate?: string}
  | {type: 'turn-sent'; turnId: string; at: number}
  | {type: 'delta'; turnId: string; text: string; at: number}
  | {type: 'done'; turnId: string; text: string; at: number}
  | {type: 'failed'; turnId: string; message: string; at: number}
  | {type: 'cancelled'; turnId: string; at: number}
  | {type: 'system'; id: string; text: string; at: number}
  | {type: 'clear'};

export const initialChatState: ChatState = {messages: [], activeTurnId: null};

/**
 * Pure chat reducer.
 *
 * Deltas are appended to a placeholder agent message created on the first
 * delta, so a reply renders progressively without the UI having to track
 * partial buffers of its own.
 */
export function chatReducer(state: ChatState, event: ChatEvent): ChatState {
  switch (event.type) {
    case 'user-turn': {
      const message: ChatMessage = {
        id: `u:${event.turnId}`,
        turnId: event.turnId,
        role: 'user',
        text: event.text,
        status: event.queued ? 'queued' : 'sent',
        at: event.at,
        updatedAt: event.at,
        source: event.source,
        ...(event.gate ? {gate: event.gate} : {}),
      };
      return {...state, messages: [...state.messages, message], activeTurnId: event.turnId};
    }

    case 'turn-sent':
      return mapMessages(state, event.turnId, 'user', (message) =>
        message.status === 'queued' ? {...message, status: 'sent', updatedAt: event.at} : message,
      );

    case 'delta': {
      const existing = findAgentMessage(state, event.turnId);
      if (!existing) {
        const message: ChatMessage = {
          id: `a:${event.turnId}`,
          turnId: event.turnId,
          role: 'agent',
          text: event.text,
          status: 'streaming',
          at: event.at,
          updatedAt: event.at,
        };
        return {...state, messages: [...state.messages, message], activeTurnId: event.turnId};
      }
      return mapMessages(state, event.turnId, 'agent', (message) => ({
        ...message,
        text: message.text + event.text,
        status: 'streaming',
        updatedAt: event.at,
      }));
    }

    case 'done': {
      const withAgent = findAgentMessage(state, event.turnId)
        ? state
        : chatReducer(state, {type: 'delta', turnId: event.turnId, text: '', at: event.at});
      const settled = mapMessages(withAgent, event.turnId, 'agent', (message) => ({
        ...message,
        // The final frame carries the authoritative text; deltas may have been dropped.
        text: event.text.length > 0 ? event.text : message.text,
        status: 'complete',
        updatedAt: event.at,
      }));
      return {
        ...mapMessages(settled, event.turnId, 'user', (message) => ({...message, status: 'sent'})),
        activeTurnId: settled.activeTurnId === event.turnId ? null : settled.activeTurnId,
      };
    }

    case 'failed': {
      const marked = mapMessages(state, event.turnId, 'user', (message) => ({
        ...message,
        status: 'failed',
        error: event.message,
        updatedAt: event.at,
      }));
      const withAgent = mapMessages(marked, event.turnId, 'agent', (message) => ({
        ...message,
        status: 'failed',
        error: event.message,
        updatedAt: event.at,
      }));
      return {...withAgent, activeTurnId: withAgent.activeTurnId === event.turnId ? null : withAgent.activeTurnId};
    }

    case 'cancelled': {
      const cancelled = mapMessages(state, event.turnId, 'agent', (message) => ({
        ...message,
        status: 'cancelled',
        updatedAt: event.at,
      }));
      return {
        ...mapMessages(cancelled, event.turnId, 'user', (message) =>
          message.status === 'queued' ? {...message, status: 'cancelled', updatedAt: event.at} : message,
        ),
        activeTurnId: null,
      };
    }

    case 'system': {
      const message: ChatMessage = {
        id: event.id,
        turnId: event.id,
        role: 'system',
        text: event.text,
        status: 'complete',
        at: event.at,
        updatedAt: event.at,
      };
      return {...state, messages: [...state.messages, message]};
    }

    case 'clear':
      return initialChatState;
  }
}

function findAgentMessage(state: ChatState, turnId: string): ChatMessage | undefined {
  return state.messages.find((message) => message.turnId === turnId && message.role === 'agent');
}

function mapMessages(
  state: ChatState,
  turnId: string,
  role: MessageRole,
  update: (message: ChatMessage) => ChatMessage,
): ChatState {
  let changed = false;
  const messages = state.messages.map((message) => {
    if (message.turnId !== turnId || message.role !== role) return message;
    const updated = update(message);
    if (updated !== message) changed = true;
    return updated;
  });
  return changed ? {...state, messages} : state;
}

/** Trims history so a long-running session cannot grow without bound. */
export function pruneHistory(state: ChatState, keep: number): ChatState {
  if (state.messages.length <= keep) return state;
  return {...state, messages: state.messages.slice(-keep)};
}
