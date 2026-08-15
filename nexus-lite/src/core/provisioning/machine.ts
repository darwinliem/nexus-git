import type {AuthSession, NodeBinding, NodeSummary, Organization} from '../control/types.ts';
import {isUsableDevice, type DeviceIdentity} from '../identity/device-identity.ts';

/**
 * First-run steps, in dependency order. Each one produces the credential the
 * next needs, and voice enrolment comes last because it is the only step that
 * needs a working node connection to be useful.
 */
export const provisioningSteps = ['sign-in', 'organization', 'device', 'node', 'voice'] as const;

export type ProvisioningStep = (typeof provisioningSteps)[number];

export type ProvisioningStatus = ProvisioningStep | 'ready';

export type ProvisioningState = {
  status: ProvisioningStatus;
  busy: boolean;
  session: AuthSession | null;
  organizations: Organization[];
  organization: Organization | null;
  device: DeviceIdentity | null;
  nodes: NodeSummary[];
  binding: NodeBinding | null;
  /** Voice enrolment is required before the mic gate can trust a speaker. */
  voiceEnrolled: boolean;
  /** Set when the user chose to finish enrolment later. */
  voiceSkipped: boolean;
  error: {step: ProvisioningStep; message: string} | null;
};

export type ProvisioningEvent =
  | {type: 'restored'; state: Partial<ProvisioningState>}
  | {type: 'busy'; busy: boolean}
  | {type: 'signed-in'; session: AuthSession; organizations: Organization[]}
  | {type: 'organizations-loaded'; organizations: Organization[]}
  | {type: 'organization-selected'; organization: Organization; session: AuthSession}
  | {type: 'device-ready'; device: DeviceIdentity}
  | {type: 'nodes-loaded'; nodes: NodeSummary[]}
  | {type: 'node-bound'; binding: NodeBinding}
  | {type: 'voice-enrolled'}
  | {type: 'voice-skipped'}
  | {type: 'voice-cleared'}
  | {type: 'failed'; step: ProvisioningStep; message: string}
  | {type: 'signed-out'};

export const initialProvisioningState: ProvisioningState = {
  status: 'sign-in',
  busy: false,
  session: null,
  organizations: [],
  organization: null,
  device: null,
  nodes: [],
  binding: null,
  voiceEnrolled: false,
  voiceSkipped: false,
  error: null,
};

/**
 * Derives the step to show from what the app actually has.
 *
 * Deriving beats storing a cursor: a revoked device, an expired token or a node
 * that was unbound on the desktop all drop the user back to exactly the step
 * that needs redoing, including after a cold start from persisted state.
 */
export function resolveStep(state: ProvisioningState, now: number): ProvisioningStatus {
  if (!state.session || state.session.expiresAt <= now) return 'sign-in';
  if (!state.organization) return 'organization';
  if (!isUsableDevice(state.device)) return 'device';
  if (!state.binding || state.binding.orgId !== state.organization.id) return 'node';
  if (!state.voiceEnrolled && !state.voiceSkipped) return 'voice';
  return 'ready';
}

export function provisioningReducer(
  state: ProvisioningState,
  event: ProvisioningEvent,
  now: number,
): ProvisioningState {
  const next = applyEvent(state, event);
  if (event.type === 'failed' || event.type === 'busy') return next;
  return {...next, status: resolveStep(next, now)};
}

function applyEvent(state: ProvisioningState, event: ProvisioningEvent): ProvisioningState {
  switch (event.type) {
    case 'restored':
      return {...state, ...event.state, busy: false, error: null};
    case 'busy':
      return {...state, busy: event.busy};
    case 'signed-in':
      return {
        ...state,
        session: event.session,
        organizations: event.organizations,
        // A single-org account should not be asked to pick from a list of one.
        organization: event.organizations.length === 1 ? event.organizations[0]! : null,
        busy: false,
        error: null,
      };
    case 'organizations-loaded':
      return {...state, organizations: event.organizations, busy: false, error: null};
    case 'organization-selected':
      return {
        ...state,
        organization: event.organization,
        session: event.session,
        // Bindings are per organisation; switching orgs invalidates the old node.
        binding: state.binding?.orgId === event.organization.id ? state.binding : null,
        nodes: [],
        busy: false,
        error: null,
      };
    case 'device-ready':
      return {...state, device: event.device, busy: false, error: null};
    case 'nodes-loaded':
      return {...state, nodes: event.nodes, busy: false, error: null};
    case 'node-bound':
      return {...state, binding: event.binding, busy: false, error: null};
    case 'voice-enrolled':
      return {...state, voiceEnrolled: true, voiceSkipped: false, busy: false, error: null};
    case 'voice-skipped':
      return {...state, voiceSkipped: true, busy: false};
    case 'voice-cleared':
      return {...state, voiceEnrolled: false, voiceSkipped: false};
    case 'failed':
      return {...state, busy: false, error: {step: event.step, message: event.message}};
    case 'signed-out':
      // The device identity and its keystore entry survive sign-out; only the
      // account session and the node binding are cleared.
      return {
        ...initialProvisioningState,
        device: state.device,
        voiceEnrolled: state.voiceEnrolled,
      };
  }
}

export function stepIndex(step: ProvisioningStatus): number {
  return step === 'ready' ? provisioningSteps.length : provisioningSteps.indexOf(step);
}

export function stepTitle(step: ProvisioningStatus): string {
  switch (step) {
    case 'sign-in':
      return 'Sign in';
    case 'organization':
      return 'Choose organisation';
    case 'device':
      return 'Register this device';
    case 'node':
      return 'Pick your Nexus Node';
    case 'voice':
      return 'Enrol your voice';
    case 'ready':
      return 'Ready';
  }
}
