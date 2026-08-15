import type {AudioTuning} from '../config/tuning.ts';
import {defaultTuning} from '../config/tuning.ts';
import {concatFrames} from '../core/audio/frame-stats.ts';
import {VoiceActivityDetector} from '../core/audio/vad.ts';
import type {Embedding} from '../core/speaker/vector.ts';
import type {AudioCapture, SpeakerEmbedder} from '../native/types.ts';

export type EnrollmentSample = {
  embedding: Embedding;
  durationMs: number;
  meanDb: number;
};

export type RecordOptions = {
  /** Give up if the user says nothing. */
  timeoutMs?: number;
};

export class EnrollmentTimeout extends Error {
  constructor() {
    super('No speech detected. Tap to try the phrase again.');
    this.name = 'EnrollmentTimeout';
  }
}

/**
 * Records one enrolment phrase and turns it into an embedding.
 *
 * It runs its own VAD instead of borrowing the listening pipeline's: enrolment
 * owns the microphone for the duration of a phrase, and the pipeline's gate
 * must not be evaluating turns while the user is reading calibration sentences.
 */
export class EnrollmentRecorder {
  constructor(
    private readonly capture: AudioCapture,
    private readonly embedder: SpeakerEmbedder,
    private readonly tuning: AudioTuning = defaultTuning.audio,
  ) {}

  async recordSample(options: RecordOptions = {}): Promise<EnrollmentSample> {
    const {timeoutMs = 12000} = options;
    const vad = new VoiceActivityDetector(this.tuning);

    const segment = await new Promise<{audio: Float32Array; durationMs: number; meanDb: number}>((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new EnrollmentTimeout());
      }, timeoutMs);

      const offFrame = this.capture.events.on('frame', ({frame}) => {
        for (const event of vad.push(frame)) {
          if (event.type !== 'speech-end') continue;
          cleanup();
          clearTimeout(timer);
          resolve({
            audio: concatFrames(event.segment.frames),
            durationMs: event.segment.voicedMs,
            meanDb: event.segment.meanDb,
          });
        }
      });

      const offError = this.capture.events.on('error', ({message}) => {
        cleanup();
        clearTimeout(timer);
        reject(new Error(message));
      });

      function cleanup(): void {
        offFrame();
        offError();
      }
    });

    const embedding = await this.embedder.embed(segment.audio, this.tuning.sampleRate);
    return {embedding, durationMs: segment.durationMs, meanDb: segment.meanDb};
  }
}

/** Phrases chosen to cover a spread of vowels and sentence melodies. */
export const enrollmentPhrases: Record<'en' | 'id', string[]> = {
  en: [
    'Hey Nexus, open my inbox and read the first message.',
    'Remind me to call the workshop tomorrow morning.',
    'What is on my calendar for the rest of the week?',
    'Summarise the last three commits on the main branch.',
    'Turn the studio lights down to forty percent.',
  ],
  id: [
    'Hai Nexus, tolong buka email dan bacakan yang pertama.',
    'Ingatkan saya menelepon bengkel besok pagi.',
    'Apa saja agenda saya sampai akhir minggu ini?',
    'Ringkas tiga perubahan terakhir di cabang utama.',
    'Redupkan lampu studio sampai empat puluh persen.',
  ],
};
