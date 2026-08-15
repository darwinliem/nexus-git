# The voice gate

An always-listening phone on a table hears three kinds of speech: you talking to Nexus, you talking
to somebody else, and somebody else talking. Only the first should reach the node. The gate is the
chain that decides, and every stage is unit tested in `src/core`.

```
frames ─▶ VAD ─▶ speaker verification ─▶ [reject: stop here, never transcribe]
                        │
                        ▼
                   on-device STT ─▶ addressing model ─▶ turn gate ─▶ dispatch / confirm / drop
```

Two orderings are deliberate:

- **Identity before transcription.** A stranger's speech is never converted to text — it costs less
  battery, and other people's conversations leave no transcript on the device.
- **Addressing after transcription.** "Was this meant for me?" is a question about language, not
  about volume, so it runs on words, with the audio level as one feature among many.

## 1. Voice activity detection

`src/core/audio/vad.ts` — a frame-level state machine, 20 ms frames at 16 kHz.

- **Energy + zero-crossing rate.** A frame counts as speech when it is `speechMarginDb` (9 dB) above
  the tracked noise floor *and* its ZCR is below 0.55 — that second test rejects taps, keyboard
  clicks and wind, which are loud but not voiced.
- **Calibration.** The first 300 ms after the mic opens only measure the room. Without it the first
  breath in a noisy space registers as an utterance.
- **Asymmetric noise floor.** The floor drops quickly when the room quiets and creeps upward slowly,
  capped at −35 dB, so a fan cannot deafen the detector. It is frozen while an utterance is open —
  otherwise a long sentence drags the threshold up until its own tail falls below it.
- **Pre-roll.** 400 ms of audio before onset is kept, so the syllable that *caused* the trigger is
  still in the segment handed to the recogniser.
- **Voiced duration.** Segments report `voicedMs` (speech frames only) separately from `durationMs`
  (including pre-roll and hangover). The minimum-length test uses `voicedMs`, and `meanDb` is
  averaged over voiced frames only — averaging in the silence would make every turn look far-field.

## 2. Speaker verification

`src/core/speaker/` — cosine similarity between the utterance embedding and your enrolled
voiceprint.

- **Enrolment** takes five phrases, averages their normalised embeddings into a centroid, and
  *calibrates the threshold from the spread*: `mean − 1.5σ`, clamped to `[0.45, 0.80]`. A consistent
  enrolment in a quiet room earns a strict gate; a noisy one gets a lenient gate but can never open
  it to everyone. Enrolment quality (`strong` / `usable` / `weak`) is reported back to the user.
- **Four outcomes**, not two: `accepted`, `rejected`, `uncertain` (between the thresholds — ask,
  never act) and `mixed`.
- **`mixed`** comes from embedding ~600 ms windows separately and taking the lowest pairwise
  cosine. When two windows of one utterance disagree sharply, two people were talking at once, and
  the turn is dropped rather than half-trusted.
- **Adaptation** nudges the centroid toward accepted turns so it tracks a cold or a new headset —
  but only for turns comfortably above threshold (`+0.10`), so an impostor who squeaks past cannot
  walk the profile toward their own voice.

## 3. Addressing

`src/core/intent/addressing.ts` — a small logistic model over the transcript. The weights are
hand-set rather than trained, because the decision has to be explainable on the Diagnostics screen
("ignored because you said Sarah's name and the room was far-field") and a phone with no labelled
data cannot train anything better on its own.

| Feature | Weight | Fires when |
| --- | --- | --- |
| `wake-word` | +3.20 | Wake phrase matched (fuzzy) or reported by a native spotter |
| `awaiting-answer` | +1.40 | Nexus's last reply ended in a question, within 20 s |
| `agent-name` | +1.15 | "nexus" appears mid-sentence rather than as the wake phrase |
| `follow-up-window` | +0.95 | Nexus replied within 8 s |
| `imperative` | +0.75 | Utterance starts with a command verb |
| `second-person` | +0.60 | "you", "your", "kamu", "anda" … |
| `question` | +0.45 | Starts with a question word, or ends in "?" |
| `named-other-person` | −1.50 | A name from your "people around you" list is mentioned |
| `relay-cue` | −1.20 | "tell him…", "bilang ke…" |
| `greeting-to-person` | −1.10 | A greeting followed by somebody's name |
| `far-field` | −1.00 | Level is 12 dB below your near-field baseline |
| `backchannel-only` | −0.95 | Just "yeah" / "oke", and Nexus is not awaiting an answer |
| `too-short` | −0.70 | Under 6 characters with no wake word and no open window |

Bias −0.45; the sum goes through a sigmoid. ≥ 0.60 is `addressed`, ≤ 0.35 is `not-addressed`, and
the band between them is `ambiguous`. Lexicons ship for English and Bahasa Indonesia
(`src/core/intent/lexicon.ts`) and can be combined.

## 4. Turn gate

`src/core/session/turn-gate.ts` — identity and addressing combine into one action.

| Situation | Action |
| --- | --- |
| Push-to-talk | `dispatch` — holding the button *is* the intent |
| Two voices (`mixed`) | `drop` |
| Unknown voice, matching required | `drop` (before transcription) |
| Near-match (`uncertain`) | `confirm` if it also looked addressed, else `drop` |
| Wake phrase present | `dispatch` |
| Wake-word mode, no phrase, window closed | `drop` |
| `addressed` | `dispatch` |
| `ambiguous` | `confirm` ("did you mean me?") |
| `not-addressed` | `drop` |

Listening modes: **push-to-talk** (mic only while held), **wake-word** (always listening, a turn
needs the phrase or an open conversation), **open-mic** (no phrase; the addressing model carries
it). Every decision carries a machine-readable `code` — `wake-word`, `follow-up`, `speaker-mixed`,
`not-addressed`, … — which is what the badges in the UI and the Diagnostics feed group by.

## Tuning

All thresholds live in `src/config/tuning.ts`, in one place so Diagnostics can show one
authoritative set of numbers and tests can override them per case. The ones worth adjusting first:

- `audio.speechMarginDb` — raise it in a noisy room to stop the VAD triggering on chatter.
- `speaker.acceptThreshold` / `calibrationSigma` — raise for stricter identity, at the cost of more
  `uncertain` turns on hoarse days.
- `addressing.acceptScore` / `ignoreScore` — widen the gap for more confirmations and fewer
  silent drops.
- `addressing.followUpWindowMs` — how long a bare follow-up stays valid after a reply.
