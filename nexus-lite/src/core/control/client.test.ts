import {describe, expect, test} from 'vitest';
import type {DeviceIdentity} from '../identity/device-identity.ts';
import {ControlClient, ControlError, type HttpFetch, type HttpRequest} from './client.ts';

type Call = {url: string; request: HttpRequest};

function stubFetch(handler: (call: Call) => {status?: number; body: unknown}): {fetch: HttpFetch; calls: Call[]} {
  const calls: Call[] = [];
  const fetch: HttpFetch = async (url, request) => {
    calls.push({url, request});
    const {status = 200, body} = handler({url, request});
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
    };
  };
  return {fetch, calls};
}

const device: DeviceIdentity = {
  deviceId: 'dev-1',
  label: 'Pixel 9',
  platform: 'android',
  publicKey: 'cHVibGlj',
  keyFingerprint: 'a1b2',
  createdAt: 1,
  registeredAt: null,
  status: 'unregistered',
};

describe('ControlClient', () => {
  test('refuses a control plane outside the mesh by default', () => {
    expect(() => new ControlClient({baseUrl: 'https://control.example.com', fetch: stubFetch(() => ({body: {}})).fetch}))
      .toThrow(ControlError);
    expect(
      () => new ControlClient({baseUrl: 'https://control.example.com', fetch: stubFetch(() => ({body: {}})).fetch, allowPublic: true}),
    ).not.toThrow();
  });

  test('signs in and keeps the token for later calls', async () => {
    const {fetch, calls} = stubFetch(({url}) => {
      if (url.endsWith('/v1/auth/login')) {
        return {
          body: {
            token: 'tok-1',
            expiresAt: 5_000,
            user: {id: 'u1', email: 'iam@example.com', displayName: 'Owner'},
            organizations: [{id: 'org-1', name: 'Nexus Labs', slug: 'nexus-labs'}],
          },
        };
      }
      return {body: {organizations: []}};
    });
    const client = new ControlClient({baseUrl: '100.64.0.10:8787', fetch});

    const {session, organizations} = await client.login('iam@example.com', 'secret');
    await client.listOrganizations();

    expect(session.token).toBe('tok-1');
    expect(session.orgId).toBeNull();
    expect(organizations).toHaveLength(1);
    expect(calls[0]!.request.headers.authorization).toBeUndefined();
    expect(calls[1]!.request.headers.authorization).toBe('Bearer tok-1');
    expect(calls[1]!.url).toBe('http://100.64.0.10:8787/v1/orgs');
  });

  test('scopes the token to the chosen organisation', async () => {
    const {fetch} = stubFetch(() => ({
      body: {token: 'tok-org', expiresAt: 9_000, user: {id: 'u1', email: 'a@b.c', displayName: 'Owner'}},
    }));
    const client = new ControlClient({baseUrl: '100.64.0.10:8787', fetch});

    const session = await client.selectOrganization('org-1');

    expect(session.orgId).toBe('org-1');
    expect(session.token).toBe('tok-org');
  });

  test('registers a device and binds it to a node', async () => {
    const {fetch, calls} = stubFetch(({url}) => {
      if (url.includes('/devices/register')) {
        return {body: {device: {deviceId: 'dev-1', label: 'Pixel 9', status: 'active', registeredAt: 10, orgId: 'org-1'}}};
      }
      return {
        body: {
          binding: {
            nodeId: 'node-1',
            nodeName: 'Workstation',
            orgId: 'org-1',
            deviceId: 'dev-1',
            deviceToken: 'node-token',
            endpoints: ['100.64.0.10:8787'],
            boundAt: 11,
          },
        },
      };
    });
    const client = new ControlClient({baseUrl: '100.64.0.10:8787', fetch});

    const record = await client.registerDevice(device, 'org-1');
    const binding = await client.bindNode('node-1', 'dev-1');

    expect(record.status).toBe('active');
    expect(binding.deviceToken).toBe('node-token');
    expect(JSON.parse(calls[0]!.request.body!)).toMatchObject({publicKey: 'cHVibGlj', orgId: 'org-1'});
  });

  test('maps HTTP failures onto actionable codes', async () => {
    const cases: [number, string][] = [
      [401, 'invalid-credentials'],
      [403, 'forbidden'],
      [404, 'not-found'],
      [409, 'conflict'],
      [500, 'server'],
    ];

    for (const [status, code] of cases) {
      const {fetch} = stubFetch(() => ({status, body: {message: 'nope'}}));
      const client = new ControlClient({baseUrl: '100.64.0.10:8787', fetch});
      await expect(client.listOrganizations()).rejects.toMatchObject({code, message: 'nope'});
    }
  });

  test('surfaces a second factor requirement', async () => {
    const {fetch} = stubFetch(() => ({status: 401, body: {code: 'mfa-required', message: 'Enter your code'}}));
    const client = new ControlClient({baseUrl: '100.64.0.10:8787', fetch});

    await expect(client.login('iam@example.com', 'secret')).rejects.toMatchObject({code: 'mfa-required'});
  });

  test('reports a transport failure as a network error', async () => {
    const client = new ControlClient({
      baseUrl: '100.64.0.10:8787',
      fetch: async () => {
        throw new Error('mesh unreachable');
      },
    });

    await expect(client.listOrganizations()).rejects.toMatchObject({code: 'network', message: 'mesh unreachable'});
  });

  test('rejects a malformed body', async () => {
    const {fetch} = stubFetch(() => ({body: 'not json'}));
    const client = new ControlClient({baseUrl: '100.64.0.10:8787', fetch});

    await expect(client.listOrganizations()).rejects.toMatchObject({code: 'bad-response'});
  });
});
