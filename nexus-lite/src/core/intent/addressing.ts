import type {AddressingTuning} from '../../config/tuning.ts';
import {defaultTuning} from '../../config/tuning.ts';
import {mergedLexicon, normalizeText, tokenize, type LocaleCode} from './lexicon.ts';
import {matchWakeWord, tokenSimilarity} from './wake-word.ts';

export type AddressingContext = {
  /** Transcript of the utterance, as produced by the on-device recogniser. */
  transcript: string;
  /** When the utterance ended (epoch ms). */
  at: number;
  /** End of the last Nexus reply, if any. */
  lastAgentReplyAt?: number | null;
  /** Set when the last Nexus turn ended in a question. */
  agentAwaitingAnswerSince?: number | null;
  /** Mean level of the utterance and the room floor, for near/far field. */
  meanDb?: number;
  /** Level the owner typically speaks at when talking to the phone. */
  nearFieldDb?: number;
  /** Names of people around the user; a name mention usually means "not me". */
  knownPeople?: readonly string[];
  /** Configured wake phrase, matched again over the transcript. */
  wakePhrase?: string;
  /** Wake word already confirmed by the native spotter this utterance. */
  wakeWordDetected?: boolean;
  locales?: readonly LocaleCode[];
};

export type AddressingFeature = {
  name: string;
  active: boolean;
  weight: number;
  contribution: number;
  detail?: string;
};

export type AddressingDecision = 'addressed' | 'ambiguous' | 'not-addressed';

export type AddressingResult = {
  decision: AddressingDecision;
  /** Logistic probability that the utterance was aimed at Nexus. */
  probability: number;
  /** Wake phrase stripped, ready to send to the node. */
  text: string;
  wakeWord: boolean;
  features: AddressingFeature[];
  reasons: string[];
};

/**
 * Feature weights of a small logistic model. They are hand-set rather than
 * trained: the model has to be explainable on the Diagnostics screen ("ignored
 * because you said Sarah's name and the room was far-field"), and a phone with
 * no labelled data cannot train anything better on its own.
 */
const weights = {
  bias: -0.45,
  wakeWord: 3.2,
  followUpWindow: 0.95,
  awaitingAnswer: 1.4,
  agentNameMention: 1.15,
  secondPerson: 0.6,
  imperative: 0.75,
  question: 0.45,
  namedOtherPerson: -1.5,
  relayCue: -1.2,
  greetingToPerson: -1.1,
  farField: -1.0,
  backchannelOnly: -0.95,
  tooShort: -0.7,
} as const;

/**
 * Scores whether a transcript was spoken *to Nexus* rather than to somebody
 * else in the room. Speaker identity is handled separately by the verifier;
 * this stage answers "the right person spoke, but were they talking to us?".
 */
export function classifyAddressing(
  context: AddressingContext,
  tuning: AddressingTuning = defaultTuning.addressing,
): AddressingResult {
  const locales = (context.locales ?? ['en']) as LocaleCode[];
  const lexicon = mergedLexicon(locales);
  const wakePhrase = context.wakePhrase ?? 'hey nexus';
  const agentName = tokenize(wakePhrase).at(-1) ?? 'nexus';

  const wake = matchWakeWord(context.transcript, wakePhrase);
  const wakeWord = context.wakeWordDetected === true || wake.matched;
  const text = wake.matched ? wake.remainder : normalizeText(context.transcript);
  const words = tokenize(text);
  const normalized = words.join(' ');

  const followUpOpen =
    context.lastAgentReplyAt != null && context.at - context.lastAgentReplyAt <= tuning.followUpWindowMs;
  const awaitingAnswer =
    context.agentAwaitingAnswerSince != null &&
    context.at - context.agentAwaitingAnswerSince <= tuning.awaitingAnswerWindowMs;

  const mentionsAgent = !wake.matched && words.some((word) => tokenSimilarity(word, agentName) >= 0.85);
  const secondPerson = words.some((word) => lexicon.secondPerson.includes(word));
  const imperative = words.length > 0 && lexicon.imperatives.includes(words[0]!);
  const question = words.length > 0 && (lexicon.questionWords.includes(words[0]!) || context.transcript.trim().endsWith('?'));

  const namedPerson = findKnownPerson(words, context.knownPeople ?? []);
  const relayCue = lexicon.relayCues.find((cue) => normalized.includes(cue)) ?? null;
  const greetingToPerson = words.length > 0 && lexicon.greetings.includes(words[0]!) && namedPerson !== null;

  const farField =
    context.meanDb != null &&
    context.nearFieldDb != null &&
    context.meanDb < context.nearFieldDb - tuning.farFieldDropDb;

  const backchannelOnly = words.length > 0 && words.every((word) => lexicon.backchannels.includes(word));
  const tooShort = normalized.length < tuning.minMeaningfulChars;

  const features: AddressingFeature[] = [
    feature('wake-word', wakeWord, weights.wakeWord, wake.matched ? `matched "${wakePhrase}"` : 'native spotter'),
    feature('follow-up-window', followUpOpen && !wakeWord, weights.followUpWindow, 'Nexus replied moments ago'),
    feature('awaiting-answer', awaitingAnswer, weights.awaitingAnswer, 'Nexus asked a question'),
    feature('agent-name', mentionsAgent, weights.agentNameMention, `"${agentName}" mentioned mid-sentence`),
    feature('second-person', secondPerson, weights.secondPerson),
    feature('imperative', imperative, weights.imperative, imperative ? `starts with "${words[0]}"` : undefined),
    feature('question', question, weights.question),
    feature('named-other-person', namedPerson !== null, weights.namedOtherPerson, namedPerson ?? undefined),
    feature('relay-cue', relayCue !== null, weights.relayCue, relayCue ?? undefined),
    feature('greeting-to-person', greetingToPerson, weights.greetingToPerson),
    feature('far-field', farField, weights.farField, farField ? `${context.meanDb?.toFixed(1)} dB` : undefined),
    // A bare "yeah" is an answer only when Nexus is actually waiting for one.
    feature('backchannel-only', backchannelOnly && !awaitingAnswer, weights.backchannelOnly),
    feature('too-short', tooShort && !wakeWord && !followUpOpen && !awaitingAnswer, weights.tooShort),
  ];

  const logit = features.reduce<number>((sum, item) => sum + item.contribution, weights.bias);
  const probability = sigmoid(logit);

  let decision: AddressingDecision;
  if (probability >= tuning.acceptScore) decision = 'addressed';
  else if (probability >= tuning.ignoreScore) decision = 'ambiguous';
  else decision = 'not-addressed';

  return {
    decision,
    probability,
    text: wake.matched ? wake.remainder : context.transcript.trim(),
    wakeWord,
    features,
    reasons: explain(features, decision),
  };
}

function feature(name: string, active: boolean, weight: number, detail?: string): AddressingFeature {
  return {name, active, weight, contribution: active ? weight : 0, ...(detail ? {detail} : {})};
}

function explain(features: readonly AddressingFeature[], decision: AddressingDecision): string[] {
  const active = features.filter((item) => item.active);
  if (active.length === 0) return ['No addressing cues found.'];
  const wanted = decision === 'not-addressed' ? -1 : 1;
  const ranked = [...active].sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
  const aligned = ranked.filter((item) => Math.sign(item.contribution) === wanted);
  return (aligned.length ? aligned : ranked)
    .slice(0, 3)
    .map((item) => (item.detail ? `${item.name} (${item.detail})` : item.name));
}

function findKnownPerson(words: readonly string[], people: readonly string[]): string | null {
  for (const person of people) {
    const personTokens = tokenize(person);
    if (personTokens.length === 0) continue;
    for (const token of personTokens) {
      if (words.some((word) => tokenSimilarity(word, token) >= 0.9)) return person;
    }
  }
  return null;
}

function sigmoid(value: number): number {
  return 1 / (1 + Math.exp(-value));
}
