import {createAudioCapture} from './capture.ts';
import {createSpeakerEmbedder} from './embedder.ts';
import {createKeystore} from './keystore.ts';
import {createSttEngine} from './stt.ts';
import {createTtsEngine} from './tts.ts';
import type {Engines} from './types.ts';

let engines: Engines | null = null;

/** Single set of engines for the whole app; native where available, mock otherwise. */
export function getEngines(): Engines {
  engines ??= {
    stt: createSttEngine(),
    tts: createTtsEngine(),
    embedder: createSpeakerEmbedder(),
    capture: createAudioCapture(),
    keystore: createKeystore(),
  };
  return engines;
}

/** Replaces the engine set; used by tests and by the Diagnostics simulator. */
export function setEngines(replacement: Engines | null): void {
  engines = replacement;
}

/** True when any engine is a mock, i.e. the app cannot really hear or speak. */
export function hasMockEngines(current = getEngines()): boolean {
  return [current.stt, current.tts, current.embedder, current.capture, current.keystore].some(
    (engine) => engine.info.kind === 'mock',
  );
}

export * from './types.ts';
