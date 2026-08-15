import type {AddressingTuning} from '../../config/tuning.ts';
import {defaultTuning} from '../../config/tuning.ts';

export type ConversationState = {
  lastAgentReplyAt: number | null;
  agentAwaitingAnswerSince: number | null;
  lastUserTurnAt: number | null;
};

const questionEnding = /[?？]\s*$/u;

/**
 * Tracks how "open" the conversation is, which is what lets a follow-up like
 * "and the second one?" work without repeating the wake word - while a bare
 * sentence spoken ten minutes later still needs one.
 */
export class ConversationWindow {
  #state: ConversationState = {lastAgentReplyAt: null, agentAwaitingAnswerSince: null, lastUserTurnAt: null};

  constructor(private readonly tuning: AddressingTuning = defaultTuning.addressing) {}

  get state(): Readonly<ConversationState> {
    return this.#state;
  }

  noteUserTurn(at: number): void {
    this.#state = {...this.#state, lastUserTurnAt: at, agentAwaitingAnswerSince: null};
  }

  noteAgentReply(at: number, replyText: string): void {
    this.#state = {
      ...this.#state,
      lastAgentReplyAt: at,
      agentAwaitingAnswerSince: questionEnding.test(replyText.trim()) ? at : null,
    };
  }

  /** True while a bare follow-up should be treated as continued conversation. */
  isOpen(at: number): boolean {
    const {lastAgentReplyAt} = this.#state;
    if (lastAgentReplyAt == null) return false;
    return at - lastAgentReplyAt <= this.tuning.followUpWindowMs;
  }

  isAwaitingAnswer(at: number): boolean {
    const {agentAwaitingAnswerSince} = this.#state;
    if (agentAwaitingAnswerSince == null) return false;
    return at - agentAwaitingAnswerSince <= this.tuning.awaitingAnswerWindowMs;
  }

  close(): void {
    this.#state = {...this.#state, lastAgentReplyAt: null, agentAwaitingAnswerSince: null};
  }

  reset(): void {
    this.#state = {lastAgentReplyAt: null, agentAwaitingAnswerSince: null, lastUserTurnAt: null};
  }
}
