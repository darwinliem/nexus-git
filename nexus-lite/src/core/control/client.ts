import {inspectEndpoint} from '../transport/endpoint.ts';
import type {DeviceIdentity} from '../identity/device-identity.ts';
import type {AuthSession, DeviceRecord, NodeBinding, NodeSummary, Organization} from './types.ts';

export type ControlErrorCode =
  | 'invalid-credentials'
  | 'mfa-required'
  | 'forbidden'
  | 'not-found'
  | 'conflict'
  | 'network'
  | 'insecure-endpoint'
  | 'bad-response'
  | 'server';

export class ControlError extends Error {
  constructor(readonly code: ControlErrorCode, message: string, readonly status = 0) {
    super(message);
    this.name = 'ControlError';
  }
}

export type HttpResponseLike = {
  ok: boolean;
  status: number;
  text: () => Promise<string>;
};

export type HttpRequest = {
  method: string;
  headers: Record<string, string>;
  body?: string;
};

export type HttpFetch = (url: string, request: HttpRequest) => Promise<HttpResponseLike>;

export type ControlClientOptions = {
  /** Control-plane base address; expected to be a mesh address. */
  baseUrl: string;
  fetch: HttpFetch;
  /** Escape hatch for organisations whose control plane is not on the mesh. */
  allowPublic?: boolean;
  now?: () => number;
};

/**
 * Client for the Nexus control plane: the service that knows users,
 * organisations, registered devices and which Nexus Nodes exist.
 *
 * It is separate from `MeshClient` on purpose - the control plane is a
 * request/response API used during onboarding, while the node connection is a
 * long-lived stream. Onboarding order (sign in -> organisation -> device ->
 * node) mirrors the dependency chain: each step's token scopes the next call.
 */
export class ControlClient {
  #token: string | null = null;
  readonly #origin: string;

  constructor(private readonly options: ControlClientOptions) {
    const info = inspectEndpoint(options.baseUrl);
    if (info.kind === 'invalid') throw new ControlError('bad-response', info.reason);
    if (!info.isMesh && options.allowPublic !== true) {
      throw new ControlError('insecure-endpoint', `${info.reason} Enable "allow public control plane" to use it anyway.`);
    }
    this.#origin = info.origin;
  }

  get origin(): string {
    return this.#origin;
  }

  setToken(token: string | null): void {
    this.#token = token;
  }

  async login(email: string, password: string, otp?: string): Promise<{session: AuthSession; organizations: Organization[]}> {
    const body = await this.#request<{
      token: string;
      refreshToken?: string;
      expiresAt: number;
      user: AuthSession['user'];
      organizations: Organization[];
    }>('POST', '/v1/auth/login', {email, password, ...(otp ? {otp} : {})}, {authenticated: false});

    const session: AuthSession = {
      token: body.token,
      ...(body.refreshToken ? {refreshToken: body.refreshToken} : {}),
      expiresAt: body.expiresAt,
      user: body.user,
      orgId: null,
    };
    this.#token = session.token;
    return {session, organizations: body.organizations ?? []};
  }

  async refresh(refreshToken: string): Promise<AuthSession> {
    const body = await this.#request<{
      token: string;
      refreshToken?: string;
      expiresAt: number;
      user: AuthSession['user'];
      orgId: string | null;
    }>('POST', '/v1/auth/refresh', {refreshToken}, {authenticated: false});
    this.#token = body.token;
    return {
      token: body.token,
      ...(body.refreshToken ? {refreshToken: body.refreshToken} : {}),
      expiresAt: body.expiresAt,
      user: body.user,
      orgId: body.orgId ?? null,
    };
  }

  async listOrganizations(): Promise<Organization[]> {
    const body = await this.#request<{organizations: Organization[]}>('GET', '/v1/orgs');
    return body.organizations ?? [];
  }

  /** Exchanges the account token for an organisation-scoped one. */
  async selectOrganization(orgId: string): Promise<AuthSession> {
    const body = await this.#request<{
      token: string;
      refreshToken?: string;
      expiresAt: number;
      user: AuthSession['user'];
    }>('POST', '/v1/auth/select-org', {orgId});
    this.#token = body.token;
    return {
      token: body.token,
      ...(body.refreshToken ? {refreshToken: body.refreshToken} : {}),
      expiresAt: body.expiresAt,
      user: body.user,
      orgId,
    };
  }

  async registerDevice(device: DeviceIdentity, orgId: string): Promise<DeviceRecord> {
    const body = await this.#request<{device: DeviceRecord}>('POST', '/v1/devices/register', {
      orgId,
      deviceId: device.deviceId,
      label: device.label,
      platform: device.platform,
      publicKey: device.publicKey,
      keyFingerprint: device.keyFingerprint,
    });
    return body.device;
  }

  /** Confirms a stored identity is still valid; used on every cold start. */
  async getDevice(deviceId: string): Promise<DeviceRecord> {
    const body = await this.#request<{device: DeviceRecord}>('GET', `/v1/devices/${encodeURIComponent(deviceId)}`);
    return body.device;
  }

  async listNodes(orgId: string): Promise<NodeSummary[]> {
    const body = await this.#request<{nodes: NodeSummary[]}>('GET', `/v1/nodes?orgId=${encodeURIComponent(orgId)}`);
    return body.nodes ?? [];
  }

  /** Binds this device to a node and returns the token the mesh client uses. */
  async bindNode(nodeId: string, deviceId: string): Promise<NodeBinding> {
    const body = await this.#request<{binding: NodeBinding}>(
      'POST',
      `/v1/nodes/${encodeURIComponent(nodeId)}/bind`,
      {deviceId},
    );
    return body.binding;
  }

  async #request<T>(
    method: string,
    path: string,
    payload?: unknown,
    options: {authenticated?: boolean} = {},
  ): Promise<T> {
    const headers: Record<string, string> = {accept: 'application/json'};
    if (payload !== undefined) headers['content-type'] = 'application/json';
    if (options.authenticated !== false && this.#token) headers.authorization = `Bearer ${this.#token}`;

    let response: HttpResponseLike;
    try {
      response = await this.options.fetch(`${this.#origin}${path}`, {
        method,
        headers,
        ...(payload === undefined ? {} : {body: JSON.stringify(payload)}),
      });
    } catch (error) {
      throw new ControlError('network', error instanceof Error ? error.message : 'request failed');
    }

    const raw = await response.text();
    if (!response.ok) throw toControlError(response.status, raw);
    if (raw.trim().length === 0) return {} as T;
    try {
      return JSON.parse(raw) as T;
    } catch {
      throw new ControlError('bad-response', 'control plane returned malformed JSON', response.status);
    }
  }
}

function toControlError(status: number, raw: string): ControlError {
  let message = raw.slice(0, 300);
  let code: ControlErrorCode = 'server';
  try {
    const parsed = JSON.parse(raw) as {error?: string; message?: string; code?: string};
    message = parsed.message ?? parsed.error ?? message;
    if (parsed.code === 'mfa-required') code = 'mfa-required';
  } catch {
    // Non-JSON error bodies are common from proxies; keep the raw text.
  }
  if (code === 'server') {
    if (status === 401) code = 'invalid-credentials';
    else if (status === 403) code = 'forbidden';
    else if (status === 404) code = 'not-found';
    else if (status === 409) code = 'conflict';
  }
  return new ControlError(code, message || `request failed with status ${status}`, status);
}
