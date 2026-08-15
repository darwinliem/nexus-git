import {create} from 'zustand';
import type {LocaleCode} from '../core/intent/lexicon.ts';
import {defaultGatePolicy, type GatePolicy, type ListenMode} from '../core/session/turn-gate.ts';
import {defaultVoiceSettings, type VoiceSettings} from '../services/voice-pipeline.ts';
import {readJson, storageKeys, writeJson} from '../services/storage.ts';

export type Settings = {
  /** Control-plane address; expected to be on the mesh. */
  controlPlaneUrl: string;
  /** Escape hatch for a control plane that is not on the mesh. */
  allowPublicControlPlane: boolean;
  voice: VoiceSettings;
  policy: GatePolicy;
};

export const defaultSettings: Settings = {
  controlPlaneUrl: '',
  allowPublicControlPlane: false,
  voice: defaultVoiceSettings,
  policy: defaultGatePolicy,
};

type SettingsStore = Settings & {
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setControlPlane: (url: string, allowPublic?: boolean) => Promise<void>;
  setVoice: (patch: Partial<VoiceSettings>) => Promise<void>;
  setListenMode: (mode: ListenMode) => Promise<void>;
  setPolicy: (patch: Partial<GatePolicy>) => Promise<void>;
  setLocales: (locales: LocaleCode[]) => Promise<void>;
};

export const useSettingsStore = create<SettingsStore>((set, get) => {
  const persist = async (next: Settings): Promise<void> => {
    set(next);
    await writeJson(storageKeys.settings, next);
  };

  const snapshot = (): Settings => {
    const {controlPlaneUrl, allowPublicControlPlane, voice, policy} = get();
    return {controlPlaneUrl, allowPublicControlPlane, voice, policy};
  };

  return {
    ...defaultSettings,
    hydrated: false,

    hydrate: async () => {
      const stored = await readJson<Partial<Settings>>(storageKeys.settings, {});
      set({
        ...defaultSettings,
        ...stored,
        voice: {...defaultVoiceSettings, ...stored.voice},
        policy: {...defaultGatePolicy, ...stored.policy},
        hydrated: true,
      });
    },

    setControlPlane: async (url, allowPublic) => {
      await persist({
        ...snapshot(),
        controlPlaneUrl: url.trim(),
        allowPublicControlPlane: allowPublic ?? get().allowPublicControlPlane,
      });
    },

    setVoice: async (patch) => {
      await persist({...snapshot(), voice: {...get().voice, ...patch}});
    },

    setListenMode: async (mode) => {
      await persist({...snapshot(), policy: {...get().policy, mode}});
    },

    setPolicy: async (patch) => {
      await persist({...snapshot(), policy: {...get().policy, ...patch}});
    },

    setLocales: async (locales) => {
      await persist({...snapshot(), voice: {...get().voice, locales}});
    },
  };
});
