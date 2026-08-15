import {describe, expect, test} from 'vitest';
import {defaultTuning} from '../../config/tuning.ts';
import {clickFrame, repeatFrames, silenceFrame, toneFrame} from './test-signals.ts';
import {VoiceActivityDetector, type VadEvent} from './vad.ts';

function drive(vad: VoiceActivityDetector, frames: Float32Array[]): VadEvent[] {
  return frames.flatMap((frame) => vad.push(frame));
}

describe('VoiceActivityDetector', () => {
  test('opens on speech and closes after the hangover', () => {
    const vad = new VoiceActivityDetector();
    const events = drive(vad, [
      ...repeatFrames(silenceFrame(), 30),
      ...repeatFrames(toneFrame(0.3), 40),
      ...repeatFrames(silenceFrame(), 40),
    ]);

    expect(events.map((event) => event.type)).toEqual(['speech-start', 'speech-end']);
    const end = events[1]!;
    expect(end.type).toBe('speech-end');
    if (end.type !== 'speech-end') throw new Error('unreachable');
    expect(end.segment.durationMs).toBeGreaterThan(defaultTuning.audio.minSegmentMs);
    expect(end.segment.peakDb).toBeGreaterThan(-20);
    expect(end.segment.truncated).toBe(false);
  });

  test('includes pre-roll frames so the first syllable survives', () => {
    const vad = new VoiceActivityDetector();
    const preRollFrames = defaultTuning.audio.preRollMs / 20;
    drive(vad, repeatFrames(silenceFrame(), 40));
    const events = drive(vad, [...repeatFrames(toneFrame(0.3), 30), ...repeatFrames(silenceFrame(), 40)]);
    const end = events.find((event) => event.type === 'speech-end');

    expect(end).toBeDefined();
    if (end?.type !== 'speech-end') throw new Error('unreachable');
    // 30 speech frames were pushed, yet the segment is longer: the ring buffer
    // contributed the audio captured before onset was confirmed.
    expect(end.segment.frames.length).toBeGreaterThan(30);
    expect(end.segment.frames.length).toBeLessThanOrEqual(preRollFrames + 30 + defaultTuning.audio.hangoverMs / 20);
  });

  test('discards blips shorter than the minimum segment', () => {
    const vad = new VoiceActivityDetector();
    const events = drive(vad, [
      ...repeatFrames(silenceFrame(), 30),
      ...repeatFrames(toneFrame(0.3), 7),
      ...repeatFrames(silenceFrame(), 45),
    ]);

    expect(events.map((event) => event.type)).toEqual(['speech-start', 'speech-discarded']);
  });

  test('ignores broadband clicks despite their level', () => {
    const vad = new VoiceActivityDetector();
    const events = drive(vad, [
      ...repeatFrames(silenceFrame(), 30),
      ...repeatFrames(clickFrame(), 20),
      ...repeatFrames(silenceFrame(), 40),
    ]);

    expect(events).toEqual([]);
    expect(vad.isActive).toBe(false);
  });

  test('adapts the noise floor to a louder room', () => {
    const vad = new VoiceActivityDetector();
    const quietThreshold = vad.speechThresholdDb;
    drive(vad, repeatFrames(silenceFrame(0.02), 200));

    expect(vad.noiseFloorDb).toBeGreaterThan(-60);
    expect(vad.speechThresholdDb).toBeGreaterThan(quietThreshold);
  });

  test('truncates an utterance that never ends', () => {
    const vad = new VoiceActivityDetector({...defaultTuning.audio, maxSegmentMs: 400});
    const events = drive(vad, [...repeatFrames(silenceFrame(), 30), ...repeatFrames(toneFrame(0.3), 60)]);
    const end = events.find((event) => event.type === 'speech-end');

    if (end?.type !== 'speech-end') throw new Error('expected a truncated segment');
    expect(end.segment.truncated).toBe(true);
  });

  test('flush closes an open utterance, e.g. on push-to-talk release', () => {
    const vad = new VoiceActivityDetector();
    drive(vad, [...repeatFrames(silenceFrame(), 30), ...repeatFrames(toneFrame(0.3), 30)]);

    expect(vad.isActive).toBe(true);
    const flushed = vad.flush();
    expect(flushed.map((event) => event.type)).toEqual(['speech-end']);
    expect(vad.isActive).toBe(false);
  });
});
