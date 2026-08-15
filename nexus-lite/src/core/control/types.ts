import type {DeviceStatus} from '../identity/device-identity.ts';

export type User = {
  id: string;
  email: string;
  displayName: string;
};

export type Organization = {
  id: string;
  name: string;
  slug: string;
  /** Mesh the organisation's nodes live on, shown during onboarding. */
  meshName?: string;
  role?: string;
};

export type AuthSession = {
  token: string;
  refreshToken?: string;
  /** Epoch ms. */
  expiresAt: number;
  user: User;
  /** Set once an organisation is selected; the token is then org-scoped. */
  orgId: string | null;
};

export type NodeStatus = 'online' | 'idle' | 'offline';

export type NodeSummary = {
  id: string;
  name: string;
  status: NodeStatus;
  /** Mesh addresses the node answers on, best first. */
  endpoints: string[];
  model?: string;
  hostname?: string;
  os?: string;
  capabilities?: string[];
  lastSeenAt?: number;
  /** True when this device is already bound to the node. */
  bound?: boolean;
};

export type DeviceRecord = {
  deviceId: string;
  label: string;
  status: DeviceStatus;
  registeredAt: number | null;
  orgId: string;
};

export type NodeBinding = {
  nodeId: string;
  nodeName: string;
  orgId: string;
  deviceId: string;
  /** Credential the mesh client presents in its `hello` frame. */
  deviceToken: string;
  endpoints: string[];
  boundAt: number;
};
