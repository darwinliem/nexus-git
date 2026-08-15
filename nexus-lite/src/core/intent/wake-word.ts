import {tokenize} from './lexicon.ts';

export type WakeWordMatch = {
  matched: boolean;
  /** 0..1 similarity of the best window against the wake phrase. */
  confidence: number;
  /** Token index where the phrase started, -1 when unmatched. */
  index: number;
  /** Transcript with the wake phrase removed, e.g. "hey nexus open mail" -> "open mail". */
  remainder: string;
};

export type WakeWordOptions = {
  /** Minimum similarity to count as a match; ASR mangles wake words constantly. */
  threshold?: number;
  /** Only match the phrase near the start of the utterance. */
  leadingTokens?: number;
};

const defaultOptions: Required<WakeWordOptions> = {threshold: 0.78, leadingTokens: 4};

/**
 * Fuzzy wake-phrase spotting over an ASR transcript.
 *
 * This is a *second* gate, not the primary one: a native always-on wake word
 * engine may fire first, but the transcript check catches "hey nexus" that the
 * keyword spotter missed, and tolerates "hey next us" / "hai neksus" that a
 * small on-device recogniser produces.
 */
export function matchWakeWord(transcript: string, phrase: string, options: WakeWordOptions = {}): WakeWordMatch {
  const {threshold, leadingTokens} = {...defaultOptions, ...options};
  const words = tokenize(transcript);
  const phraseWords = tokenize(phrase);
  const miss: WakeWordMatch = {matched: false, confidence: 0, index: -1, remainder: transcript.trim()};
  if (words.length === 0 || phraseWords.length === 0) return miss;

  let best = {score: 0, index: -1};
  const lastStart = Math.min(words.length - 1, leadingTokens);
  for (let start = 0; start <= lastStart; start++) {
    const window = words.slice(start, start + phraseWords.length);
    if (window.length < phraseWords.length) break;
    const score = windowSimilarity(window, phraseWords);
    if (score > best.score) best = {score, index: start};
  }

  if (best.score < threshold) return {...miss, confidence: best.score};

  const remainder = [...words.slice(0, best.index), ...words.slice(best.index + phraseWords.length)].join(' ');
  return {matched: true, confidence: best.score, index: best.index, remainder};
}

function windowSimilarity(window: readonly string[], phrase: readonly string[]): number {
  let total = 0;
  for (let i = 0; i < phrase.length; i++) total += tokenSimilarity(window[i]!, phrase[i]!);
  return total / phrase.length;
}

/** 1 - normalised edit distance. */
export function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const longest = Math.max(a.length, b.length);
  if (longest === 0) return 1;
  return 1 - levenshtein(a, b) / longest;
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  // Single-row DP: wake phrases are short, and this runs per utterance.
  let previous = Array.from({length: b.length + 1}, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(current[j - 1]! + 1, previous[j]! + 1, previous[j - 1]! + cost);
    }
    previous = current;
  }
  return previous[b.length]!;
}
