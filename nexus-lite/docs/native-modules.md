# Native module contracts

Nexus Lite runs speech recognition, synthesis and speaker identification on the device. Those need
native code; this document is the contract the TypeScript side already codes against
(`src/native/`). Until a module is present, the app falls back to a mock and labels it as such in
Settings — so you can build and ship these one at a time.

Registered module names: `NexusStt`, `NexusTts`, `NexusSpeakerId`, `NexusAudioCapture`,
`NexusKeystore`.

## Conventions

- **Audio** crosses the bridge as base64-encoded 16-bit little-endian mono PCM at 16 kHz
  (`encodePcm` / `decodePcm` in `src/native/modules.ts`). On the New Architecture, prefer an
  `ArrayBuffer` and update both sides together.
- **Events** are emitted through `NativeEventEmitter` with the names in `nativeEventNames`.
- **Work happens off the JS thread.** Every `Promise` below resolves from a background queue;
  inference must never block the UI thread.
- **Failures reject** with a message the user can act on ("model not found", "microphone denied").

## `NexusStt` — speech to text

```ts
prepare({locale, modelPath?}): Promise<{implementation: string}>
transcribe(base64Pcm: string, sampleRate: number): Promise<{text, confidence, locale}>
pushFrame(base64Pcm: string): void          // optional, drives interim results
dispose(): Promise<void>
```

Emits `nexus.stt.partial` → `{text}` for interim text while an utterance is still open.

`implementation` is shown in Settings; return something specific like `whisper.cpp base.en q5_1`.

Suggested engines: **whisper.cpp** (ggml, `base`/`small` quantised) on both platforms, or **Vosk**
on Android when latency matters more than accuracy. The pipeline calls `transcribe` once per closed
utterance — segmentation is already done by the JS VAD, so a streaming recogniser is optional.

## `NexusTts` — text to speech

```ts
prepare({locale?, voice?}): Promise<{implementation: string}>
speak(utteranceId: string, text: string, {rate?, pitch?, voice?}): Promise<void>
stop(): Promise<void>
dispose(): Promise<void>
```

Emits `nexus.tts.start` → `{utteranceId}` and `nexus.tts.done` → `{utteranceId, interrupted}`.

`speak` resolves when playback finishes **or** when `stop` interrupts it — barge-in depends on
`stop` taking effect within a few tens of milliseconds. Suggested engines: **Piper** for a
consistent offline voice, or `AVSpeechSynthesizer` / Android `TextToSpeech` with an offline voice
installed.

Configure the audio session for playback that ducks and resumes cleanly, and keep the recorder
alive while speaking so barge-in works (iOS: `.playAndRecord` with `.duckOthers`; Android:
`AudioManager` focus with `AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK`).

## `NexusSpeakerId` — speaker embeddings

```ts
prepare(): Promise<{implementation: string; dimensions: number}>
embed(base64Pcm: string, sampleRate: number): Promise<number[]>
dispose(): Promise<void>
```

Returns a speaker embedding, ideally L2-normalised (the JS side normalises defensively). Suggested
model: **ECAPA-TDNN** (192-d) or a WeSpeaker export, run through ONNX Runtime Mobile; `sherpa-onnx`
ships ready-made speaker-embedding models for both platforms.

The pipeline calls `embed` once for the whole utterance and once per ~600 ms window; the windows
feed the two-voices-in-one-segment check, so windowed calls must be cheap. Batch them natively if
the model allows.

Latency budget: the whole verification step runs before transcription, so aim for well under
150 ms for a 3 s utterance on a mid-range phone.

## `NexusAudioCapture` — microphone

```ts
start({sampleRate, frameSize}): Promise<void>
stop(): Promise<void>
```

Emits `nexus.capture.frame` → `{pcm: base64, at: epochMillis}` and `nexus.capture.error` →
`{message}`.

Deliver **exactly `frameSize` samples per event** (320 at 16 kHz = 20 ms); the VAD derives all its
timing from frame counts. Enable platform echo cancellation and noise suppression
(`VOICE_COMMUNICATION` on Android, `AVAudioSession` voice-chat mode on iOS) — the VAD's noise floor
tracker assumes AEC has already removed the app's own playback.

Request `RECORD_AUDIO` before calling `start`, and run a foreground service with
`FOREGROUND_SERVICE_MICROPHONE` on Android if listening should survive the screen turning off.

## `NexusKeystore` — device identity

```ts
ensureDeviceKey(alias: string): Promise<{publicKey: string; keyFingerprint: string}>
sign(alias: string, payload: string): Promise<string>
```

Creates a non-extractable key pair on first call and returns the same one afterwards — a
reinstalled app that keeps the alias stays recognisable rather than registering a duplicate.

- iOS: `SecKeyCreateRandomKey` with `kSecAttrTokenIDSecureEnclave`, P-256.
- Android: `KeyPairGenerator` with `setIsStrongBoxBacked(true)` where available, EC P-256.

`publicKey` is base64 SPKI; `keyFingerprint` is the hex SHA-256 of that SPKI, computed natively
(the UI only formats it into quads for the "is this your phone?" check). `sign` produces a base64
signature over a control-plane challenge.

## Wake word

The transcript-level fuzzy matcher in `src/core/intent/wake-word.ts` is a second gate, not the
primary one — it tolerates "hey next us" and "hai neksus" from a small recogniser. If you add a
dedicated keyword spotter (openWakeWord, Porcupine), report its detections by setting
`wakeWordDetected` on the addressing context; the model already carries a feature for it.
