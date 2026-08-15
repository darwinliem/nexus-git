import type {AddressingResult} from '../intent/addressing.ts';
import type {SpeakerVerification} from '../speaker/verifier.ts';

export type ListenMode =
  /** Mic only runs while the user holds the button; every turn is intentional. */
  | 'push-to-talk'
  /** Always listening, but a turn needs the wake phrase or an open window. */
  | 'wake-word'
  /** Always listening, wake phrase optional - the addressing model carries it. */
  | 'open-mic';

export type GateAction = 'dispatch' | 'confirm' | 'drop';

export type GatePolicy = {
  mode: ListenMode;
  /** Drop turns from voices that are not the enrolled owner. */
  requireSpeakerMatch: boolean;
  /** Refuse to act at all until a voice profile exists. */
  requireEnrollment: boolean;
  /** Allow "did you mean me?" confirmations instead of silently dropping. */
  allowConfirm: boolean;
};

export type GateInput = {
  policy: GatePolicy;
  speaker: SpeakerVerification;
  addressing: AddressingResult;
  /** Utterance duration in ms, straight from the VAD segment. */
  durationMs: number;
  /** True when the window is open because Nexus just spoke. */
  conversationOpen: boolean;
};

export type GateDecision = {
  action: GateAction;
  /** Machine-readable cause; the Diagnostics screen groups by this. */
  code:
    | 'push-to-talk'
    | 'wake-word'
    | 'follow-up'
    | 'addressed'
    | 'not-addressed'
    | 'ambiguous'
    | 'speaker-mismatch'
    | 'speaker-mixed'
    | 'speaker-uncertain'
    | 'not-enrolled'
    | 'too-short';
  text: string;
  reasons: string[];
};

export const defaultGatePolicy: GatePolicy = {
  mode: 'wake-word',
  requireSpeakerMatch: true,
  requireEnrollment: false,
  allowConfirm: true,
};

/**
 * Final arbiter over a captured utterance: *who* spoke (verifier) and *whom
 * they spoke to* (addressing) combine into one action.
 *
 * Order matters. Identity is checked before addressing, because a perfectly
 * phrased command from a stranger must never reach the node, while a badly
 * phrased one from the owner is only ever a "did you mean me?".
 */
export function evaluateTurn(input: GateInput): GateDecision {
  const {policy, speaker, addressing} = input;
  const text = addressing.text.trim();

  if (policy.mode === 'push-to-talk') {
    // The user physically held the button: intent is not in question.
    return {action: 'dispatch', code: 'push-to-talk', text, reasons: ['Push-to-talk turn.']};
  }

  if (text.length === 0) {
    return {action: 'drop', code: 'too-short', text, reasons: ['Empty transcript.']};
  }

  switch (speaker.decision) {
    case 'mixed':
      return {action: 'drop', code: 'speaker-mixed', text, reasons: speaker.reasons};
    case 'rejected':
      if (policy.requireSpeakerMatch) {
        return {action: 'drop', code: 'speaker-mismatch', text, reasons: speaker.reasons};
      }
      break;
    case 'unenrolled':
      if (policy.requireEnrollment) {
        return {
          action: 'drop',
          code: 'not-enrolled',
          text,
          reasons: ['Enrol your voice before Nexus will act on speech.'],
        };
      }
      break;
    case 'uncertain':
      if (policy.requireSpeakerMatch) {
        // Never act on a half-match; ask, or stay quiet.
        const uncertain: GateDecision = {
          action: policy.allowConfirm && addressing.decision === 'addressed' ? 'confirm' : 'drop',
          code: 'speaker-uncertain',
          text,
          reasons: speaker.reasons,
        };
        return uncertain;
      }
      break;
    case 'accepted':
      break;
  }

  if (addressing.wakeWord) {
    return {action: 'dispatch', code: 'wake-word', text, reasons: ['Wake phrase detected.']};
  }

  if (policy.mode === 'wake-word' && !input.conversationOpen) {
    return {
      action: 'drop',
      code: 'not-addressed',
      text,
      reasons: ['No wake phrase and no open conversation.'],
    };
  }

  switch (addressing.decision) {
    case 'addressed':
      return {
        action: 'dispatch',
        code: input.conversationOpen && !addressing.wakeWord ? 'follow-up' : 'addressed',
        text,
        reasons: addressing.reasons,
      };
    case 'ambiguous':
      return {
        action: policy.allowConfirm ? 'confirm' : 'drop',
        code: 'ambiguous',
        text,
        reasons: addressing.reasons,
      };
    case 'not-addressed':
      return {action: 'drop', code: 'not-addressed', text, reasons: addressing.reasons};
  }
}
