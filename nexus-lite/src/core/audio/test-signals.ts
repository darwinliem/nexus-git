import type {AudioFrame} from './frame-stats.ts';

/**
 * Deterministic synthetic audio for tests: a voiced tone, room tone, and a
 * click. Real recordings would make the VAD tests slow and unreproducible.
 */
export function toneFrame(amplitude: number, length = 320, sampleRate = 16000, frequency = 200, phase = 0): AudioFrame {
  const frame = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    frame[i] = amplitude * Math.sin(2 * Math.PI * frequency * ((i + phase) / sampleRate));
  }
  return frame;
}

/** Low-level room tone; deterministic pseudo-noise, no Math.random. */
export function silenceFrame(amplitude = 0.0008, length = 320, seed = 1): AudioFrame {
  const frame = new Float32Array(length);
  let state = seed;
  for (let i = 0; i < length; i++) {
    state = (state * 1103515245 + 12345) % 2147483648;
    frame[i] = ((state / 2147483648) * 2 - 1) * amplitude;
  }
  return frame;
}

/** High zero-crossing burst: a tap or a keyboard, which must not open the VAD. */
export function clickFrame(amplitude = 0.4, length = 320, seed = 7): AudioFrame {
  const frame = new Float32Array(length);
  let state = seed;
  for (let i = 0; i < length; i++) {
    state = (state * 1103515245 + 12345) % 2147483648;
    const magnitude = 0.5 + (state / 2147483648) * 0.5;
    frame[i] = (i % 2 === 0 ? 1 : -1) * amplitude * magnitude;
  }
  return frame;
}

export function repeatFrames(frame: AudioFrame, count: number): AudioFrame[] {
  return Array.from({length: count}, () => Float32Array.from(frame));
}
