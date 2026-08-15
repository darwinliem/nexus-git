# Nexus Lite

Mobile companion for **Nexus Node**, the AI agent running on your desktop or laptop.

Nexus Lite is a React Native (Expo) app for Android and iOS. It is deliberately *not* a
standalone assistant: the model, the tools and the history live on your Nexus Node, and the
phone reaches it over your private mesh (WireGuard, Tailscale, Nebula). Speech never leaves the
device — recognition, synthesis and speaker identification all run locally, and the mesh only
ever carries text.

```
┌──────────────────────── phone ────────────────────────┐        ┌──── your machine ────┐
│  mic ─▶ VAD ─▶ speaker verification ─▶ on-device STT  │        │                      │
│                      │                        │      │        │                      │
│                      ▼                        ▼      │  NMP   │                      │
│                 [ turn gate ] ─── addressed? ────────────ws────▶     Nexus Node       │
│                      │                               │  text  │   model · tools ·    │
│  speaker ◀── on-device TTS ◀── streamed reply ◀──────────only──│       history        │
└───────────────────────────────────────────────────────┘        └──────────────────────┘
                          ▲ audio never crosses this line
```

## What it does

- **Text chat** with the node, with streamed replies and an offline outbox.
- **Voice chat**, fully on-device: VAD → speaker verification → speech-to-text → intent gate.
- **Speaker identification** so another person's voice cannot drive your agent. Non-matching
  speech is dropped *before it is transcribed*, and an utterance containing two voices at once is
  rejected rather than half-trusted.
- **Addressing detection** so speech aimed at somebody else in the room is ignored: the app
  distinguishes "hey nexus, open my inbox" from "Sarah, can you pass me the charger", including
  bare follow-ups while a conversation is still open.
- **Mesh-only transport**, with reconnects, heartbeats, turn de-duplication, and a refusal to dial
  addresses outside your mesh unless you explicitly override it.

## First run

Onboarding has five steps, in dependency order — each produces the credential the next needs:

1. **Sign in** against your organisation's Nexus control plane.
2. **Choose the organisation** whose nodes and device policy apply.
3. **Register this device**: a key pair is created in the platform keystore (Secure Enclave /
   Android Keystore) and the public half is registered. A stolen token alone is not enough to
   impersonate the phone.
4. **Pick the Nexus Node** this phone extends, which returns the credential the mesh client uses.
5. **Enrol your voice** — last, because it is the only step that changes what the microphone does.

The current step is *derived* from what the app holds, not stored as a cursor: an expired token, a
revoked device or a node that was unbound on the desktop each drop you back to exactly the step
that needs redoing.

## Running it

```sh
pnpm install                    # inside nexus-lite/
pnpm run node-stub              # reference Nexus Node on :8787 (dev fixture, see below)
pnpm start                      # Expo dev server
```

Sign in with `owner@example.com` / `nexus` and point the control plane at the stub
(`127.0.0.1:8787`, or your machine's mesh address when running on a real handset — set
`NEXUS_NODE_ADDRESS` so the stub advertises an address the phone can reach).

`tools/nexus-node-stub.mjs` implements the control-plane API and NMP well enough to exercise the
whole app: sign-in, organisations, device registration, node binding, streamed turns, heartbeats,
and turn de-duplication. It is a development fixture — hard-coded credentials, unsigned tokens,
in-memory state. Never expose it beyond your own mesh.

Native builds:

```sh
pnpm exec expo prebuild         # generates android/ and ios/
pnpm run android                # or: pnpm run ios
```

### Browser preview

The UI, onboarding, text chat and the intent gate also run under React Native Web, which is the
quickest way to look at the app without a device:

```sh
pnpm run node-stub              # terminal 1
pnpm run web                    # terminal 2 - or `pnpm run export-web` for a static bundle in dist/
```

What the browser cannot do is the part that needs native code: microphone capture, speech
recognition, synthesis, speaker embedding and the hardware keystore all fall back to mocks, and
Settings labels each one. Voice enrolment and the listening loop therefore need a real device
build; everything else behaves exactly as it does on the phone.

## On-device engines

Every engine has a native implementation and a mock fallback, chosen at runtime. Without the
native modules the app still runs — it just cannot really hear or speak, and Settings says so per
engine. Native contracts are specified in [`docs/native-modules.md`](docs/native-modules.md).

| Engine | Native (suggested) | Mock fallback |
| --- | --- | --- |
| Speech to text | whisper.cpp / Vosk | scripted transcripts |
| Text to speech | Piper, or the platform voice | silent, real-time timing |
| Speaker ID | ECAPA-TDNN via ONNX Runtime | signal-shape vector (**not** a voiceprint) |
| Microphone | platform recorder | silent frames |
| Keystore | Secure Enclave / Android Keystore | in-memory (**insecure**) |

## How the voice gate decides

Full description in [`docs/voice-gate.md`](docs/voice-gate.md). In short, every utterance passes:

1. **VAD** — energy + zero-crossing detection with an adaptive noise floor, 400 ms of pre-roll so
   the first syllable survives, and a calibration pass when the mic opens.
2. **Speaker verification** — cosine similarity against your enrolled voiceprint, with a threshold
   calibrated from how tightly your enrolment clustered, plus an overlap check that rejects
   segments containing two voices.
3. **Addressing** — a small, explainable logistic model over the transcript: wake phrase, open
   conversation window, imperatives, second-person address, other people's names, relayed messages
   ("tell him…"), far-field level, bare backchannels.
4. **Turn gate** — combines the two into `dispatch`, `confirm` ("did you mean me?") or `drop`.
   Push-to-talk bypasses both gates, because holding a button *is* the intent.

Diagnostics shows the feature weights behind every recent decision and lets you test a sentence
without saying it out loud.

## Layout

```
src/core/        platform-free logic, unit tested under node
  audio/         VAD, framing, ring buffer
  speaker/       embeddings, profiles, verification
  intent/        wake word, lexicons (en/id), addressing model
  session/       turn gate, conversation window
  transport/     NMP protocol, mesh client, discovery, outbox, endpoint rules
  control/       control-plane client and types
  provisioning/  onboarding state machine
  chat/          conversation reducer
src/native/      engine interfaces, native bridges, mock implementations
src/services/    voice pipeline, enrolment, storage, composition root
src/stores/      zustand stores (session, settings, chat, voice)
src/ui/          screens and components
tools/           Nexus Node reference stub
```

## Development

```sh
pnpm test          # 123 unit tests over src/core and src/services
pnpm run typecheck
```

`src/core` and `src/services` import no React Native code — engines and sockets are injected — so
they run unmodified under vitest. UI code is not unit tested; run it against the stub instead.

## Privacy model

- Audio is processed on the phone and discarded; only text crosses the mesh.
- Enrolment stores a voiceprint (a vector), never the recordings.
- Speech from unrecognised voices is dropped before transcription, so other people's conversations
  leave no transcript on the device.
- The app refuses public endpoints by default; the control plane and the node are expected to be
  mesh addresses.
