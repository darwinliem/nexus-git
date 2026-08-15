import {NativeModules, Platform} from 'react-native';

/**
 * Shapes of the native modules Nexus Lite expects. They are optional: when a
 * module is missing (Expo Go, simulator, CI) the app falls back to the mock
 * engines instead of crashing, and the Settings screen says which is in use.
 *
 * The Kotlin/Swift side of these contracts is specified in
 * `docs/native-modules.md`.
 */

export type NativeSttModule = {
  prepare(options: {locale: string; modelPath?: string}): Promise<{implementation: string}>;
  transcribe(base64Pcm: string, sampleRate: number): Promise<{text: string; confidence: number; locale: string}>;
  pushFrame(base64Pcm: string): void;
  dispose(): Promise<void>;
};

export type NativeTtsModule = {
  prepare(options: {locale?: string; voice?: string}): Promise<{implementation: string}>;
  speak(utteranceId: string, text: string, options: {rate?: number; pitch?: number; voice?: string}): Promise<void>;
  stop(): Promise<void>;
  dispose(): Promise<void>;
};

export type NativeSpeakerModule = {
  prepare(): Promise<{implementation: string; dimensions: number}>;
  embed(base64Pcm: string, sampleRate: number): Promise<number[]>;
  dispose(): Promise<void>;
};

export type NativeCaptureModule = {
  start(options: {sampleRate: number; frameSize: number}): Promise<void>;
  stop(): Promise<void>;
};

export type NativeKeystoreModule = {
  ensureDeviceKey(alias: string): Promise<{publicKey: string; keyFingerprint: string}>;
  sign(alias: string, payload: string): Promise<string>;
};

type NativeRegistry = {
  NexusStt?: NativeSttModule;
  NexusTts?: NativeTtsModule;
  NexusSpeakerId?: NativeSpeakerModule;
  NexusAudioCapture?: NativeCaptureModule;
  NexusKeystore?: NativeKeystoreModule;
};

const registry = NativeModules as NativeRegistry;

export const nativeStt = registry.NexusStt ?? null;
export const nativeTts = registry.NexusTts ?? null;
export const nativeSpeakerId = registry.NexusSpeakerId ?? null;
export const nativeCapture = registry.NexusAudioCapture ?? null;
export const nativeKeystore = registry.NexusKeystore ?? null;

export const nativeEventNames = {
  sttPartial: 'nexus.stt.partial',
  ttsStart: 'nexus.tts.start',
  ttsDone: 'nexus.tts.done',
  captureFrame: 'nexus.capture.frame',
  captureError: 'nexus.capture.error',
} as const;

export function devicePlatform(): 'ios' | 'android' | 'unknown' {
  if (Platform.OS === 'ios') return 'ios';
  if (Platform.OS === 'android') return 'android';
  return 'unknown';
}

/** Base64 is how PCM crosses the bridge; the New Architecture would use an ArrayBuffer. */
export function encodePcm(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(i * 2, Math.round(clamped * 32767), true);
  }
  return base64FromBytes(bytes);
}

export function decodePcm(base64: string): Float32Array {
  const bytes = bytesFromBase64(base64);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const samples = new Float32Array(bytes.byteLength / 2);
  for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
  return samples;
}

const base64Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function base64FromBytes(bytes: Uint8Array): string {
  let output = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const chunk = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    output += base64Alphabet[(chunk >> 18) & 63];
    output += base64Alphabet[(chunk >> 12) & 63];
    output += i + 1 < bytes.length ? base64Alphabet[(chunk >> 6) & 63] : '=';
    output += i + 2 < bytes.length ? base64Alphabet[chunk & 63] : '=';
  }
  return output;
}

function bytesFromBase64(base64: string): Uint8Array {
  const cleaned = base64.replace(/[^A-Za-z0-9+/]/gu, '');
  const bytes = new Uint8Array((cleaned.length * 3) >> 2);
  let byteIndex = 0;
  for (let i = 0; i < cleaned.length; i += 4) {
    const chunk =
      (base64Alphabet.indexOf(cleaned[i]!) << 18) |
      (base64Alphabet.indexOf(cleaned[i + 1] ?? 'A') << 12) |
      (base64Alphabet.indexOf(cleaned[i + 2] ?? 'A') << 6) |
      base64Alphabet.indexOf(cleaned[i + 3] ?? 'A');
    if (byteIndex < bytes.length) bytes[byteIndex++] = (chunk >> 16) & 255;
    if (byteIndex < bytes.length) bytes[byteIndex++] = (chunk >> 8) & 255;
    if (byteIndex < bytes.length) bytes[byteIndex++] = chunk & 255;
  }
  return bytes;
}
