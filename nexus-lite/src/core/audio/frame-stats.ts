/** Mono PCM frame, samples normalised to [-1, 1]. */
export type AudioFrame = Float32Array;

export function rms(frame: AudioFrame): number {
  if (frame.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < frame.length; i++) sum += frame[i]! * frame[i]!;
  return Math.sqrt(sum / frame.length);
}

/** Full-scale decibels, floored at -100 dB so silence stays a finite number. */
export function toDbfs(amplitude: number): number {
  if (amplitude <= 1e-10) return -100;
  return Math.max(-100, 20 * Math.log10(amplitude));
}

export function frameDbfs(frame: AudioFrame): number {
  return toDbfs(rms(frame));
}

/**
 * Zero-crossing rate separates voiced speech (low) from fricatives and
 * broadband noise (high); the VAD uses it to reject key clicks and taps.
 */
export function zeroCrossingRate(frame: AudioFrame): number {
  if (frame.length < 2) return 0;
  let crossings = 0;
  for (let i = 1; i < frame.length; i++) {
    if ((frame[i]! >= 0) !== (frame[i - 1]! >= 0)) crossings += 1;
  }
  return crossings / (frame.length - 1);
}

export function concatFrames(frames: readonly AudioFrame[]): AudioFrame {
  let total = 0;
  for (const frame of frames) total += frame.length;
  const out = new Float32Array(total);
  let offset = 0;
  for (const frame of frames) {
    out.set(frame, offset);
    offset += frame.length;
  }
  return out;
}

/** Splits a segment into fixed windows, used for per-window speaker embedding. */
export function windowFrames(frames: readonly AudioFrame[], framesPerWindow: number): AudioFrame[] {
  if (framesPerWindow <= 0) throw new Error('framesPerWindow must be > 0');
  const windows: AudioFrame[] = [];
  for (let i = 0; i < frames.length; i += framesPerWindow) {
    windows.push(concatFrames(frames.slice(i, i + framesPerWindow)));
  }
  return windows;
}
