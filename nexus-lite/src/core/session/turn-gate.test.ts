import {describe, expect, test} from 'vitest';
import type {AddressingResult} from '../intent/addressing.ts';
import type {SpeakerVerification} from '../speaker/verifier.ts';
import {defaultGatePolicy, evaluateTurn, type GateInput, type GatePolicy} from './turn-gate.ts';

function speaker(overrides: Partial<SpeakerVerification> = {}): SpeakerVerification {
  return {
    decision: 'accepted',
    score: 0.8,
    normalizedScore: 1.2,
    profileId: 'owner',
    profileLabel: 'Owner',
    threshold: 0.62,
    windowCohesion: 0.9,
    reasons: ['Matched Owner (0.80 >= 0.62).'],
    ...overrides,
  };
}

function addressing(overrides: Partial<AddressingResult> = {}): AddressingResult {
  return {
    decision: 'addressed',
    probability: 0.9,
    text: 'open my inbox',
    wakeWord: false,
    features: [],
    reasons: ['imperative'],
    ...overrides,
  };
}

function input(overrides: Partial<GateInput> = {}, policy: Partial<GatePolicy> = {}): GateInput {
  return {
    policy: {...defaultGatePolicy, mode: 'open-mic', ...policy},
    speaker: speaker(),
    addressing: addressing(),
    durationMs: 1200,
    conversationOpen: false,
    ...overrides,
  };
}

describe('evaluateTurn', () => {
  test('dispatches an addressed turn from the enrolled speaker', () => {
    const decision = evaluateTurn(input());

    expect(decision.action).toBe('dispatch');
    expect(decision.code).toBe('addressed');
  });

  test('push-to-talk bypasses both gates', () => {
    const decision = evaluateTurn(
      input({speaker: speaker({decision: 'rejected'}), addressing: addressing({decision: 'not-addressed'})}, {mode: 'push-to-talk'}),
    );

    expect(decision.action).toBe('dispatch');
    expect(decision.code).toBe('push-to-talk');
  });

  test('drops a perfectly phrased command from a stranger', () => {
    const decision = evaluateTurn(input({speaker: speaker({decision: 'rejected', score: 0.2})}));

    expect(decision.action).toBe('drop');
    expect(decision.code).toBe('speaker-mismatch');
  });

  test('drops an utterance with two voices mixed in', () => {
    const decision = evaluateTurn(input({speaker: speaker({decision: 'mixed', windowCohesion: 0.3})}));

    expect(decision.action).toBe('drop');
    expect(decision.code).toBe('speaker-mixed');
  });

  test('asks for confirmation when the voice is a near match', () => {
    const decision = evaluateTurn(input({speaker: speaker({decision: 'uncertain', score: 0.55})}));

    expect(decision.action).toBe('confirm');
    expect(decision.code).toBe('speaker-uncertain');
  });

  test('stays silent on a near match when confirmations are off', () => {
    const decision = evaluateTurn(
      input({speaker: speaker({decision: 'uncertain'})}, {allowConfirm: false}),
    );

    expect(decision.action).toBe('drop');
  });

  test('ignores speech aimed at another person', () => {
    const decision = evaluateTurn(
      input({addressing: addressing({decision: 'not-addressed', probability: 0.1, reasons: ['named-other-person (Sarah)']})}),
    );

    expect(decision.action).toBe('drop');
    expect(decision.code).toBe('not-addressed');
    expect(decision.reasons[0]).toContain('Sarah');
  });

  test('confirms an ambiguous utterance instead of guessing', () => {
    const decision = evaluateTurn(input({addressing: addressing({decision: 'ambiguous', probability: 0.45})}));

    expect(decision.action).toBe('confirm');
    expect(decision.code).toBe('ambiguous');
  });

  test('wake-word mode requires the phrase unless the conversation is open', () => {
    const withoutWake = evaluateTurn(input({}, {mode: 'wake-word'}));
    const openWindow = evaluateTurn(input({conversationOpen: true}, {mode: 'wake-word'}));
    const withWake = evaluateTurn(input({addressing: addressing({wakeWord: true})}, {mode: 'wake-word'}));

    expect(withoutWake.action).toBe('drop');
    expect(openWindow.action).toBe('dispatch');
    expect(openWindow.code).toBe('follow-up');
    expect(withWake.code).toBe('wake-word');
  });

  test('blocks every voice turn until enrolment when configured to', () => {
    const decision = evaluateTurn(
      input({speaker: speaker({decision: 'unenrolled', profileId: null})}, {requireEnrollment: true}),
    );

    expect(decision.action).toBe('drop');
    expect(decision.code).toBe('not-enrolled');
  });

  test('runs unverified when speaker matching is disabled', () => {
    const decision = evaluateTurn(
      input({speaker: speaker({decision: 'rejected'})}, {requireSpeakerMatch: false}),
    );

    expect(decision.action).toBe('dispatch');
  });

  test('drops an empty transcript', () => {
    const decision = evaluateTurn(input({addressing: addressing({text: '   '})}));

    expect(decision.action).toBe('drop');
    expect(decision.code).toBe('too-short');
  });
});
