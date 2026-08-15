import {describe, expect, test} from 'vitest';
import type {AuthSession, NodeBinding, Organization} from '../control/types.ts';
import type {DeviceIdentity} from '../identity/device-identity.ts';
import {
  initialProvisioningState,
  provisioningReducer,
  resolveStep,
  type ProvisioningEvent,
  type ProvisioningState,
} from './machine.ts';

const now = 1_000_000;

const session: AuthSession = {
  token: 'tok',
  expiresAt: now + 3_600_000,
  user: {id: 'u1', email: 'iam@example.com', displayName: 'Owner'},
  orgId: null,
};

const orgs: Organization[] = [
  {id: 'org-1', name: 'Nexus Labs', slug: 'nexus-labs'},
  {id: 'org-2', name: 'Side Project', slug: 'side'},
];

const device: DeviceIdentity = {
  deviceId: 'dev-1',
  label: 'Pixel 9',
  platform: 'android',
  publicKey: 'cHVibGlj',
  keyFingerprint: 'a1b2c3d4',
  createdAt: now,
  registeredAt: now,
  status: 'active',
};

const binding: NodeBinding = {
  nodeId: 'node-1',
  nodeName: 'Workstation',
  orgId: 'org-1',
  deviceId: 'dev-1',
  deviceToken: 'node-token',
  endpoints: ['100.64.0.10:8787'],
  boundAt: now,
};

function apply(events: ProvisioningEvent[], from: ProvisioningState = initialProvisioningState): ProvisioningState {
  return events.reduce((state, event) => provisioningReducer(state, event, now), from);
}

describe('provisioning machine', () => {
  test('walks sign-in, organisation, device, node, then voice', () => {
    const signedIn = apply([{type: 'signed-in', session, organizations: orgs}]);
    expect(signedIn.status).toBe('organization');

    const scoped = apply(
      [{type: 'organization-selected', organization: orgs[0]!, session: {...session, orgId: 'org-1'}}],
      signedIn,
    );
    expect(scoped.status).toBe('device');

    const registered = apply([{type: 'device-ready', device}], scoped);
    expect(registered.status).toBe('node');

    const bound = apply([{type: 'node-bound', binding}], registered);
    expect(bound.status).toBe('voice');

    const enrolled = apply([{type: 'voice-enrolled'}], bound);
    expect(enrolled.status).toBe('ready');
  });

  test('skips the picker for a single-organisation account', () => {
    const state = apply([{type: 'signed-in', session, organizations: [orgs[0]!]}]);

    expect(state.organization?.id).toBe('org-1');
    expect(state.status).toBe('device');
  });

  test('lets the user postpone voice enrolment', () => {
    const state = apply([
      {type: 'signed-in', session, organizations: [orgs[0]!]},
      {type: 'device-ready', device},
      {type: 'node-bound', binding},
      {type: 'voice-skipped'},
    ]);

    expect(state.status).toBe('ready');
    expect(state.voiceEnrolled).toBe(false);
  });

  test('sends an expired session back to sign-in on restore', () => {
    const restored = apply([
      {
        type: 'restored',
        state: {
          session: {...session, expiresAt: now - 1},
          organization: orgs[0]!,
          device,
          binding,
          voiceEnrolled: true,
        },
      },
    ]);

    expect(restored.status).toBe('sign-in');
  });

  test('sends a revoked device back to the device step', () => {
    const state = apply([
      {
        type: 'restored',
        state: {session, organization: orgs[0]!, device: {...device, status: 'revoked'}, binding, voiceEnrolled: true},
      },
    ]);

    expect(state.status).toBe('device');
  });

  test('drops a binding that belongs to another organisation', () => {
    const state = apply([
      {type: 'restored', state: {session, organization: orgs[0]!, device, binding, voiceEnrolled: true}},
      {type: 'organization-selected', organization: orgs[1]!, session: {...session, orgId: 'org-2'}},
    ]);

    expect(state.binding).toBeNull();
    expect(state.status).toBe('node');
  });

  test('keeps the device identity and voiceprint across sign-out', () => {
    const signedOut = apply([
      {type: 'restored', state: {session, organization: orgs[0]!, device, binding, voiceEnrolled: true}},
      {type: 'signed-out'},
    ]);

    expect(signedOut.status).toBe('sign-in');
    expect(signedOut.device).toEqual(device);
    expect(signedOut.binding).toBeNull();
    expect(signedOut.voiceEnrolled).toBe(true);
  });

  test('clears the busy flag when a list finishes loading', () => {
    const state = apply([
      {type: 'busy', busy: true},
      {type: 'nodes-loaded', nodes: [{id: 'node-1', name: 'Workstation', status: 'online', endpoints: []}]},
    ]);

    // A stuck `busy` would leave every node row disabled and unselectable.
    expect(state.busy).toBe(false);
    expect(state.nodes).toHaveLength(1);
  });

  test('records a step failure without advancing', () => {
    const state = apply([{type: 'failed', step: 'sign-in', message: 'Wrong password.'}]);

    expect(state.status).toBe('sign-in');
    expect(state.error).toEqual({step: 'sign-in', message: 'Wrong password.'});
  });

  test('resolveStep is derived, not stored', () => {
    expect(resolveStep({...initialProvisioningState, session}, now)).toBe('organization');
    expect(resolveStep({...initialProvisioningState, session, organization: orgs[0]!}, now)).toBe('device');
  });
});
