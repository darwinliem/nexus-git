import {describe, expect, test} from 'vitest';
import {classifyAddressing, type AddressingContext} from './addressing.ts';

const now = 1_000_000;

function context(overrides: Partial<AddressingContext> & {transcript: string}): AddressingContext {
  return {at: now, wakePhrase: 'hey nexus', ...overrides};
}

describe('classifyAddressing', () => {
  test('accepts a wake-word command', () => {
    const result = classifyAddressing(context({transcript: 'hey nexus summarise my unread mail'}));

    expect(result.decision).toBe('addressed');
    expect(result.wakeWord).toBe(true);
    expect(result.text).toBe('summarise my unread mail');
  });

  test('ignores a sentence aimed at somebody in the room', () => {
    const result = classifyAddressing(
      context({transcript: 'Sarah can you pass me that cable', knownPeople: ['Sarah', 'Budi']}),
    );

    expect(result.decision).toBe('not-addressed');
    expect(result.reasons.join(' ')).toContain('named-other-person');
  });

  test('ignores a relayed message to a third party', () => {
    const result = classifyAddressing(context({transcript: 'tell him the meeting moved to four'}));

    expect(result.decision).toBe('not-addressed');
  });

  test('accepts a bare follow-up inside the conversation window', () => {
    const result = classifyAddressing(
      context({transcript: 'open the second one', lastAgentReplyAt: now - 3000}),
    );

    expect(result.decision).toBe('addressed');
  });

  test('drops the same follow-up once the window has closed', () => {
    const result = classifyAddressing(
      context({transcript: 'open the second one', lastAgentReplyAt: now - 60_000}),
    );

    expect(result.decision).not.toBe('addressed');
  });

  test('accepts a bare "yes" only while Nexus is awaiting an answer', () => {
    const answering = classifyAddressing(
      context({transcript: 'yes', agentAwaitingAnswerSince: now - 4000, lastAgentReplyAt: now - 4000}),
    );
    const idle = classifyAddressing(context({transcript: 'yes'}));

    expect(answering.decision).toBe('addressed');
    expect(idle.decision).toBe('not-addressed');
  });

  test('discounts far-field speech', () => {
    const near = classifyAddressing(context({transcript: 'open the door log', meanDb: -20, nearFieldDb: -20}));
    const far = classifyAddressing(context({transcript: 'open the door log', meanDb: -40, nearFieldDb: -20}));

    expect(far.probability).toBeLessThan(near.probability);
  });

  test('a wake word still wins in a noisy room full of people', () => {
    const result = classifyAddressing(
      context({
        transcript: 'hey nexus tell Sarah I am running late',
        knownPeople: ['Sarah'],
        meanDb: -42,
        nearFieldDb: -20,
      }),
    );

    expect(result.decision).toBe('addressed');
  });

  test('handles Bahasa Indonesia commands', () => {
    const result = classifyAddressing(
      context({transcript: 'hai nexus tolong ringkas email hari ini', wakePhrase: 'hai nexus', locales: ['id']}),
    );

    expect(result.decision).toBe('addressed');
    expect(result.text).toBe('tolong ringkas email hari ini');
  });

  test('an ambiguous command lands between the thresholds', () => {
    const result = classifyAddressing(context({transcript: 'open that'}));

    expect(result.decision).toBe('ambiguous');
    expect(result.probability).toBeGreaterThan(0.35);
    expect(result.probability).toBeLessThan(0.6);
  });

  test('exposes the features that drove the decision', () => {
    const result = classifyAddressing(context({transcript: 'hey nexus what is on my calendar'}));
    const active = result.features.filter((feature) => feature.active).map((feature) => feature.name);

    expect(active).toContain('wake-word');
    expect(result.features.every((feature) => feature.active || feature.contribution === 0)).toBe(true);
  });
});
