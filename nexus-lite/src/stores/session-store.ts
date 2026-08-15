import {create} from 'zustand';
import {ControlClient, ControlError} from '../core/control/client.ts';
import type {NodeSummary, Organization} from '../core/control/types.ts';
import {createDeviceIdentity, type DeviceIdentity} from '../core/identity/device-identity.ts';
import {
  initialProvisioningState,
  provisioningReducer,
  type ProvisioningEvent,
  type ProvisioningState,
  type ProvisioningStep,
} from '../core/provisioning/machine.ts';
import {createIdFactory} from '../core/utils/ids.ts';
import {getEngines} from '../native/index.ts';
import {devicePlatform} from '../native/modules.ts';
import {rnFetch} from '../services/platform.ts';
import {readJson, removeKeys, storageKeys, writeJson} from '../services/storage.ts';
import {useSettingsStore} from './settings-store.ts';

/** Fields worth keeping across restarts; `nodes` and `organizations` are refetched. */
type PersistedSession = Pick<ProvisioningState, 'session' | 'organization' | 'device' | 'binding' | 'voiceEnrolled' | 'voiceSkipped'>;

type SessionStore = ProvisioningState & {
  hydrated: boolean;
  hydrate: () => Promise<void>;
  signIn: (email: string, password: string, otp?: string) => Promise<void>;
  selectOrganization: (organization: Organization) => Promise<void>;
  registerDevice: (label: string) => Promise<void>;
  loadNodes: () => Promise<void>;
  bindNode: (node: NodeSummary) => Promise<void>;
  markVoiceEnrolled: (enrolled: boolean) => Promise<void>;
  skipVoiceEnrollment: () => Promise<void>;
  signOut: () => Promise<void>;
};

const nextDeviceId = createIdFactory('device');

function controlClient(): ControlClient {
  const {controlPlaneUrl, allowPublicControlPlane} = useSettingsStore.getState();
  if (!controlPlaneUrl) throw new ControlError('bad-response', 'Set the Nexus control plane address first.');
  return new ControlClient({baseUrl: controlPlaneUrl, fetch: rnFetch, allowPublic: allowPublicControlPlane});
}

function messageFor(error: unknown): string {
  if (error instanceof ControlError) {
    switch (error.code) {
      case 'invalid-credentials':
        return 'Wrong email or password.';
      case 'mfa-required':
        return 'Enter the code from your authenticator.';
      case 'forbidden':
        return 'Your account cannot access that.';
      case 'network':
        return 'Control plane unreachable - is the mesh up?';
      case 'insecure-endpoint':
        return error.message;
      default:
        return error.message;
    }
  }
  return error instanceof Error ? error.message : 'Something went wrong.';
}

export const useSessionStore = create<SessionStore>((set, get) => {
  const dispatch = (event: ProvisioningEvent): ProvisioningState => {
    const current = get();
    const next = provisioningReducer(current, event, Date.now());
    set(next);
    return next;
  };

  const persist = async (state: ProvisioningState): Promise<void> => {
    const persisted: PersistedSession = {
      session: state.session,
      organization: state.organization,
      device: state.device,
      binding: state.binding,
      voiceEnrolled: state.voiceEnrolled,
      voiceSkipped: state.voiceSkipped,
    };
    await writeJson(storageKeys.session, persisted);
  };

  const guard = async (step: ProvisioningStep, action: () => Promise<ProvisioningState>): Promise<void> => {
    dispatch({type: 'busy', busy: true});
    try {
      const next = await action();
      await persist(next);
    } catch (error) {
      dispatch({type: 'failed', step, message: messageFor(error)});
    } finally {
      // Belt and braces: a step that forgets to clear `busy` would leave the
      // whole onboarding screen disabled with no way out.
      dispatch({type: 'busy', busy: false});
    }
  };

  return {
    ...initialProvisioningState,
    hydrated: false,

    hydrate: async () => {
      const stored = await readJson<Partial<PersistedSession>>(storageKeys.session, {});
      dispatch({type: 'restored', state: stored});
      set({hydrated: true});
    },

    signIn: async (email, password, otp) => {
      await guard('sign-in', async () => {
        const client = controlClient();
        const {session, organizations} = await client.login(email, password, otp);
        return dispatch({type: 'signed-in', session, organizations});
      });
    },

    selectOrganization: async (organization) => {
      await guard('organization', async () => {
        const client = controlClient();
        client.setToken(get().session?.token ?? null);
        const session = await client.selectOrganization(organization.id);
        return dispatch({type: 'organization-selected', organization, session});
      });
    },

    /**
     * Creates the keystore-backed identity on first run and registers it. On
     * later runs the same key is returned, so re-registering a reinstalled app
     * keeps the device recognisable rather than creating a duplicate.
     */
    registerDevice: async (label) => {
      await guard('device', async () => {
        const {organization, device} = get();
        if (!organization) throw new ControlError('forbidden', 'Choose an organisation first.');

        const existing = device;
        const deviceId = existing?.deviceId ?? nextDeviceId();
        const key = await getEngines().keystore.ensureDeviceKey(deviceId);
        const identity: DeviceIdentity =
          existing ?? createDeviceIdentity({deviceId, label, platform: devicePlatform(), key, now: Date.now()});

        const client = controlClient();
        client.setToken(get().session?.token ?? null);
        const record = await client.registerDevice({...identity, label, publicKey: key.publicKey}, organization.id);

        return dispatch({
          type: 'device-ready',
          device: {
            ...identity,
            label,
            publicKey: key.publicKey,
            keyFingerprint: key.keyFingerprint,
            status: record.status,
            registeredAt: record.registeredAt ?? Date.now(),
          },
        });
      });
    },

    loadNodes: async () => {
      await guard('node', async () => {
        const {organization} = get();
        if (!organization) throw new ControlError('forbidden', 'Choose an organisation first.');
        const client = controlClient();
        client.setToken(get().session?.token ?? null);
        const nodes = await client.listNodes(organization.id);
        return dispatch({type: 'nodes-loaded', nodes});
      });
    },

    bindNode: async (node) => {
      await guard('node', async () => {
        const {device} = get();
        if (!device) throw new ControlError('forbidden', 'Register this device first.');
        const client = controlClient();
        client.setToken(get().session?.token ?? null);
        const binding = await client.bindNode(node.id, device.deviceId);
        return dispatch({type: 'node-bound', binding});
      });
    },

    markVoiceEnrolled: async (enrolled) => {
      const next = dispatch(enrolled ? {type: 'voice-enrolled'} : {type: 'voice-cleared'});
      await persist(next);
    },

    skipVoiceEnrollment: async () => {
      const next = dispatch({type: 'voice-skipped'});
      await persist(next);
    },

    signOut: async () => {
      const next = dispatch({type: 'signed-out'});
      // The chat log and any queued turns belong to the session that just ended.
      await removeKeys(storageKeys.chat, storageKeys.outbox);
      await persist(next);
    },
  };
});
