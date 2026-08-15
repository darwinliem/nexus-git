// Every tunable the voice stack reads lives here so the Diagnostics screen can
// show one authoritative set of numbers, and tests can override them per case.

export type AudioTuning = {
  /** Mic capture rate the native engines are configured for. */
  sampleRate: number;
  /** Samples per analysis frame; 320 @ 16 kHz = 20 ms. */
  frameSize: number;
  /** Audio kept before speech onset so the first syllable is not clipped. */
  preRollMs: number;
  /** Frames above threshold before a segment is declared open. */
  onsetFrames: number;
  /** Silence tolerated inside one utterance before the segment closes. */
  hangoverMs: number;
  /** Segments shorter than this are noise, not speech. */
  minSegmentMs: number;
  /** Hard cap so a stuck VAD cannot buffer forever. */
  maxSegmentMs: number;
  /** How far above the tracked noise floor a frame must be to count as speech. */
  speechMarginDb: number;
  /** Noise floor tracker smoothing (0..1); higher adapts faster. */
  noiseFloorAlpha: number;
  /** Upper bound on the tracked noise floor, so a loud room cannot deafen the VAD. */
  noiseFloorCeilingDb: number;
  /** Audio measured at mic start to seed the noise floor before detecting anything. */
  calibrationMs: number;
};

export type SpeakerTuning = {
  /** Utterances needed before a profile is considered enrolled. */
  enrollmentSamples: number;
  /** Cosine floor for accepting a voice as the owner. */
  acceptThreshold: number;
  /** Below `acceptThreshold` but above this is "uncertain", not "rejected". */
  uncertainThreshold: number;
  /** Threshold auto-calibration clamps into this window. */
  minThreshold: number;
  maxThreshold: number;
  /** Std-devs below the enrollment mean used as the calibrated threshold. */
  calibrationSigma: number;
  /** Only adapt a profile centroid on comfortably-above-threshold turns. */
  adaptationMargin: number;
  /** Weight of a new sample when adapting the centroid. */
  adaptationWeight: number;
  /** Sub-segment windows whose mutual cosine drops below this look like two voices. */
  mixThreshold: number;
  /** Minimum sub-segment embeddings required before overlap analysis runs. */
  minWindowsForMixCheck: number;
};

export type AddressingTuning = {
  /** Score above which a transcript is treated as addressed to Nexus. */
  acceptScore: number;
  /** Score below which it is dropped outright; between the two = confirm. */
  ignoreScore: number;
  /** How long after a Nexus turn a bare follow-up still counts as addressed. */
  followUpWindowMs: number;
  /** Longer window when Nexus asked a question and is awaiting an answer. */
  awaitingAnswerWindowMs: number;
  /** Speech quieter than (nearFieldDb - farFieldDropDb) reads as across-the-room. */
  farFieldDropDb: number;
  /** Transcripts shorter than this are only accepted inside an open window. */
  minMeaningfulChars: number;
};

export type TransportTuning = {
  /** Heartbeat cadence on an idle socket. */
  pingIntervalMs: number;
  /** Missing pong for this long tears the socket down. */
  pongTimeoutMs: number;
  /** Reconnect backoff bounds. */
  backoffMinMs: number;
  backoffMaxMs: number;
  backoffFactor: number;
  /** Per-attempt jitter as a fraction of the delay. */
  backoffJitter: number;
  /** Handshake must complete within this or the attempt is failed. */
  handshakeTimeoutMs: number;
  /** Turns held while the node is unreachable. */
  outboxLimit: number;
  /** Endpoint probe timeout during discovery. */
  probeTimeoutMs: number;
};

export type Tuning = {
  audio: AudioTuning;
  speaker: SpeakerTuning;
  addressing: AddressingTuning;
  transport: TransportTuning;
};

export const defaultTuning: Tuning = {
  audio: {
    sampleRate: 16000,
    frameSize: 320,
    preRollMs: 400,
    onsetFrames: 5,
    hangoverMs: 700,
    minSegmentMs: 320,
    maxSegmentMs: 20000,
    speechMarginDb: 9,
    noiseFloorAlpha: 0.05,
    noiseFloorCeilingDb: -35,
    calibrationMs: 300,
  },
  speaker: {
    enrollmentSamples: 5,
    acceptThreshold: 0.62,
    uncertainThreshold: 0.5,
    minThreshold: 0.45,
    maxThreshold: 0.8,
    calibrationSigma: 1.5,
    adaptationMargin: 0.1,
    adaptationWeight: 0.08,
    mixThreshold: 0.45,
    minWindowsForMixCheck: 3,
  },
  addressing: {
    acceptScore: 0.6,
    ignoreScore: 0.35,
    followUpWindowMs: 8000,
    awaitingAnswerWindowMs: 20000,
    farFieldDropDb: 12,
    minMeaningfulChars: 6,
  },
  transport: {
    pingIntervalMs: 15000,
    pongTimeoutMs: 10000,
    backoffMinMs: 500,
    backoffMaxMs: 30000,
    backoffFactor: 2,
    backoffJitter: 0.3,
    handshakeTimeoutMs: 8000,
    outboxLimit: 100,
    probeTimeoutMs: 2500,
  },
};

export function withTuning(overrides: DeepPartial<Tuning>): Tuning {
  return {
    audio: {...defaultTuning.audio, ...overrides.audio},
    speaker: {...defaultTuning.speaker, ...overrides.speaker},
    addressing: {...defaultTuning.addressing, ...overrides.addressing},
    transport: {...defaultTuning.transport, ...overrides.transport},
  };
}

export type DeepPartial<T> = {[K in keyof T]?: Partial<T[K]>};
