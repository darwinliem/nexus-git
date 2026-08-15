import {create} from 'zustand';
import {deserializeProfile, serializeProfile, type SerializedSpeakerProfile, type SpeakerProfile} from '../core/speaker/profile.ts';
import type {TurnEvaluation} from '../services/voice-pipeline.ts';
import {readJson, storageKeys, writeJson} from '../services/storage.ts';

/** Recent decisions shown on the Diagnostics feed. */
const evaluationLimit = 40;

export type VoiceRuntimeState = {
  listening: boolean;
  calibrating: boolean;
  speechActive: boolean;
  levelDb: number;
  thresholdDb: number;
  partial: string;
  /** Utterance the gate wants confirmed before it is sent. */
  pendingConfirmation: TurnEvaluation | null;
  evaluations: TurnEvaluation[];
  profiles: SpeakerProfile[];
  error: string | null;
};

type VoiceStore = VoiceRuntimeState & {
  hydrate: () => Promise<void>;
  setRuntime: (patch: Partial<VoiceRuntimeState>) => void;
  recordEvaluation: (evaluation: TurnEvaluation) => void;
  setPendingConfirmation: (evaluation: TurnEvaluation | null) => void;
  saveProfiles: (profiles: SpeakerProfile[]) => Promise<void>;
  clearProfiles: () => Promise<void>;
};

export const useVoiceStore = create<VoiceStore>((set, get) => ({
  listening: false,
  calibrating: false,
  speechActive: false,
  levelDb: -100,
  thresholdDb: -50,
  partial: '',
  pendingConfirmation: null,
  evaluations: [],
  profiles: [],
  error: null,

  hydrate: async () => {
    const stored = await readJson<SerializedSpeakerProfile[]>(storageKeys.speakerProfiles, []);
    set({profiles: stored.map(deserializeProfile)});
  },

  setRuntime: (patch) => set(patch),

  recordEvaluation: (evaluation) => {
    set({evaluations: [evaluation, ...get().evaluations].slice(0, evaluationLimit)});
  },

  setPendingConfirmation: (pendingConfirmation) => set({pendingConfirmation}),

  saveProfiles: async (profiles) => {
    set({profiles});
    await writeJson(storageKeys.speakerProfiles, profiles.map(serializeProfile));
  },

  clearProfiles: async () => {
    set({profiles: []});
    await writeJson(storageKeys.speakerProfiles, []);
  },
}));
