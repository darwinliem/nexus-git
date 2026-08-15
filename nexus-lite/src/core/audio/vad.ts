import type {AudioTuning} from '../../config/tuning.ts';
import {defaultTuning} from '../../config/tuning.ts';
import {frameDbfs, zeroCrossingRate, type AudioFrame} from './frame-stats.ts';
import {FrameRingBuffer} from './ring-buffer.ts';

export type SpeechSegment = {
  frames: AudioFrame[];
  startedAtMs: number;
  endedAtMs: number;
  durationMs: number;
  /** Milliseconds actually classified as speech, excluding pre-roll and hangover. */
  voicedMs: number;
  peakDb: number;
  meanDb: number;
  /** Mean level of the voiced frames only; the addressing model uses it. */
  noiseFloorDb: number;
  /** True when `maxSegmentMs` cut the utterance rather than a real pause. */
  truncated: boolean;
};

export type VadEvent =
  | {type: 'speech-start'; atMs: number}
  | {type: 'speech-end'; segment: SpeechSegment}
  | {type: 'speech-discarded'; reason: 'too-short'; durationMs: number};

/** ZCR above this with little energy is a click, a keyboard, or wind - not speech. */
const maxVoicedZcr = 0.55;

/**
 * Energy + zero-crossing voice activity detector with an adaptive noise floor.
 *
 * It is deliberately a plain state machine over pushed frames: the same code
 * runs against the microphone on device and against synthetic frames in tests,
 * and it never needs a wall clock (time is derived from frames consumed).
 */
export class VoiceActivityDetector {
  readonly #tuning: AudioTuning;
  readonly #frameMs: number;
  readonly #preRoll: FrameRingBuffer;

  #noiseFloorDb = -60;
  #calibrationFrames: number;
  #calibrationSum = 0;
  #calibrationCount = 0;
  #frameIndex = 0;
  #onsetRun = 0;
  #silenceRunMs = 0;
  #active = false;
  #segmentFrames: AudioFrame[] = [];
  #segmentStartMs = 0;
  #segmentPeakDb = -100;
  #segmentDbSum = 0;
  #segmentVoicedFrames = 0;
  #segmentOnsetNoiseFloorDb = -60;

  constructor(tuning: AudioTuning = defaultTuning.audio) {
    this.#tuning = tuning;
    this.#frameMs = (tuning.frameSize / tuning.sampleRate) * 1000;
    const preRollFrames = Math.max(1, Math.round(tuning.preRollMs / this.#frameMs));
    this.#preRoll = new FrameRingBuffer(preRollFrames);
    this.#calibrationFrames = Math.max(1, Math.round(tuning.calibrationMs / this.#frameMs));
  }

  /** True while the detector is still measuring the room and will not trigger. */
  get isCalibrating(): boolean {
    return this.#calibrationCount < this.#calibrationFrames;
  }

  get isActive(): boolean {
    return this.#active;
  }

  get noiseFloorDb(): number {
    return this.#noiseFloorDb;
  }

  get speechThresholdDb(): number {
    return this.#noiseFloorDb + this.#tuning.speechMarginDb;
  }

  /** Milliseconds of audio consumed so far; also the timestamp base for events. */
  get elapsedMs(): number {
    return this.#frameIndex * this.#frameMs;
  }

  push(frame: AudioFrame): VadEvent[] {
    const events: VadEvent[] = [];
    const db = frameDbfs(frame);
    const zcr = zeroCrossingRate(frame);
    const isSpeechFrame = db >= this.speechThresholdDb && zcr <= maxVoicedZcr;
    const nowMs = this.elapsedMs;
    this.#frameIndex += 1;

    if (this.isCalibrating) {
      // The mic just opened and the floor is still a guess; measure the room
      // rather than reporting the first breath as an utterance.
      this.#calibrationSum += db;
      this.#calibrationCount += 1;
      this.#preRoll.push(frame);
      if (!this.isCalibrating) {
        const measured = this.#calibrationSum / this.#calibrationCount;
        this.#noiseFloorDb = Math.min(measured, this.#tuning.noiseFloorCeilingDb);
      }
      return events;
    }

    if (!this.#active) this.#adaptNoiseFloor(db);

    if (!this.#active) {
      this.#preRoll.push(frame);
      if (isSpeechFrame) {
        this.#onsetRun += 1;
        if (this.#onsetRun >= this.#tuning.onsetFrames) {
          this.#openSegment(nowMs);
          events.push({type: 'speech-start', atMs: this.#segmentStartMs});
        }
      } else {
        this.#onsetRun = 0;
      }
      return events;
    }

    this.#appendFrame(frame, db, isSpeechFrame);
    if (isSpeechFrame) this.#segmentVoicedFrames += 1;
    this.#silenceRunMs = isSpeechFrame ? 0 : this.#silenceRunMs + this.#frameMs;

    const durationMs = nowMs + this.#frameMs - this.#segmentStartMs;
    if (this.#silenceRunMs >= this.#tuning.hangoverMs) {
      events.push(this.#closeSegment(nowMs + this.#frameMs, false));
    } else if (durationMs >= this.#tuning.maxSegmentMs) {
      events.push(this.#closeSegment(nowMs + this.#frameMs, true));
    }
    return events;
  }

  /** Ends any open utterance, e.g. when the user releases push-to-talk. */
  flush(): VadEvent[] {
    if (!this.#active) return [];
    return [this.#closeSegment(this.elapsedMs, false)];
  }

  /** Call when the mic reopens: the room may be a different one by then. */
  reset(): void {
    this.#calibrationSum = 0;
    this.#calibrationCount = 0;
    this.#preRoll.clear();
    this.#segmentFrames = [];
    this.#active = false;
    this.#onsetRun = 0;
    this.#silenceRunMs = 0;
    this.#segmentPeakDb = -100;
    this.#segmentDbSum = 0;
    this.#segmentVoicedFrames = 0;
  }

  #adaptNoiseFloor(db: number): void {
    // Asymmetric tracking: the floor drops quickly when the room goes quiet but
    // creeps upward, so a fan or a passing bus does not swallow the next
    // sentence. The ceiling caps how deaf a loud room may make the detector.
    const alpha = db > this.#noiseFloorDb ? this.#tuning.noiseFloorAlpha * 0.25 : this.#tuning.noiseFloorAlpha;
    const target = Math.min(db, this.#tuning.noiseFloorCeilingDb);
    this.#noiseFloorDb = (1 - alpha) * this.#noiseFloorDb + alpha * target;
  }

  #openSegment(nowMs: number): void {
    const preRoll = this.#preRoll.drain();
    this.#active = true;
    this.#segmentFrames = preRoll;
    this.#segmentStartMs = Math.max(0, nowMs + this.#frameMs - preRoll.length * this.#frameMs);
    this.#segmentPeakDb = -100;
    this.#segmentDbSum = 0;
    this.#segmentOnsetNoiseFloorDb = this.#noiseFloorDb;
    // The onset run is speech that already happened; it lives in the pre-roll.
    this.#segmentVoicedFrames = this.#tuning.onsetFrames;
    this.#silenceRunMs = 0;
    this.#onsetRun = 0;
    // Only the tail of the pre-roll was loud enough to confirm onset; the rest
    // is the room, and averaging it in would make every turn look far-field.
    const firstVoiced = preRoll.length - this.#tuning.onsetFrames;
    preRoll.forEach((frame, index) => this.#accumulateDb(frameDbfs(frame), index >= firstVoiced));
  }

  #appendFrame(frame: AudioFrame, db: number, voiced: boolean): void {
    this.#segmentFrames.push(frame);
    this.#accumulateDb(db, voiced);
  }

  #accumulateDb(db: number, voiced: boolean): void {
    this.#segmentPeakDb = Math.max(this.#segmentPeakDb, db);
    if (voiced) this.#segmentDbSum += db;
  }

  #closeSegment(endedAtMs: number, truncated: boolean): VadEvent {
    const frames = this.#segmentFrames;
    const startedAtMs = this.#segmentStartMs;
    const durationMs = Math.round(endedAtMs - startedAtMs);
    // Measured from speech frames only: pre-roll and hangover are context, not
    // speech, and counting them would let a cough through as an utterance.
    const voicedFrames = this.#segmentVoicedFrames;
    const voicedMs = Math.round(voicedFrames * this.#frameMs);

    this.#active = false;
    this.#segmentFrames = [];
    this.#silenceRunMs = 0;
    this.#onsetRun = 0;
    this.#segmentVoicedFrames = 0;

    if (voicedMs < this.#tuning.minSegmentMs) {
      return {type: 'speech-discarded', reason: 'too-short', durationMs: voicedMs};
    }

    return {
      type: 'speech-end',
      segment: {
        frames,
        startedAtMs,
        endedAtMs,
        durationMs,
        voicedMs,
        peakDb: this.#segmentPeakDb,
        meanDb: voicedFrames > 0 ? this.#segmentDbSum / voicedFrames : -100,
        noiseFloorDb: this.#segmentOnsetNoiseFloorDb,
        truncated,
      },
    };
  }
}
