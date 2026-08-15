import {describe, expect, test} from 'vitest';
import {healthUrl, inspectEndpoint, sameEndpoint} from './endpoint.ts';

describe('inspectEndpoint', () => {
  test('recognises a Tailscale address', () => {
    const info = inspectEndpoint('100.101.102.103:8787');

    expect(info.kind).toBe('tailscale');
    expect(info.isMesh).toBe(true);
    expect(info.url).toBe('ws://100.101.102.103:8787/nmp/v1');
    expect(info.origin).toBe('http://100.101.102.103:8787');
  });

  test('recognises MagicDNS and other mesh names', () => {
    expect(inspectEndpoint('wss://desk.tail1234.ts.net').kind).toBe('mesh-dns');
    expect(inspectEndpoint('nexus-node.internal:8787').kind).toBe('mesh-dns');
  });

  test('recognises private and loopback addresses', () => {
    expect(inspectEndpoint('192.168.1.20:8787').kind).toBe('private');
    expect(inspectEndpoint('10.8.0.2').kind).toBe('private');
    expect(inspectEndpoint('ws://localhost:8787').kind).toBe('loopback');
  });

  test('flags addresses outside the mesh', () => {
    const info = inspectEndpoint('wss://nexus.example.com');

    expect(info.kind).toBe('public');
    expect(info.isMesh).toBe(false);
    expect(info.reason).toContain('outside your mesh');
  });

  test('defaults to a secure scheme and the protocol path', () => {
    const info = inspectEndpoint('desk.tail1234.ts.net');

    expect(info.url).toBe('wss://desk.tail1234.ts.net:443/nmp/v1');
    expect(info.secure).toBe(true);
  });

  test('keeps an explicit path', () => {
    expect(inspectEndpoint('ws://100.64.0.1:9000/agent').url).toBe('ws://100.64.0.1:9000/agent');
  });

  test('brackets IPv6 hosts', () => {
    const info = inspectEndpoint('ws://[fd7a:115c:a1e0::1]:8787');

    expect(info.kind).toBe('tailscale');
    expect(info.url).toBe('ws://[fd7a:115c:a1e0::1]:8787/nmp/v1');
  });

  test('rejects nonsense', () => {
    expect(inspectEndpoint('').kind).toBe('invalid');
    expect(inspectEndpoint('ftp://desk.ts.net').kind).toBe('invalid');
  });

  test('derives the health URL from the origin, not the socket path', () => {
    expect(healthUrl('ws://100.64.0.1:8787/nmp/v1')).toBe('http://100.64.0.1:8787/healthz');
    expect(healthUrl('desk.tail1234.ts.net')).toBe('https://desk.tail1234.ts.net:443/healthz');
    expect(healthUrl('nonsense://x')).toBe('');
  });

  test('compares endpoints by host and port', () => {
    expect(sameEndpoint('ws://100.64.0.1:8787/nmp/v1', '100.64.0.1:8787')).toBe(true);
    expect(sameEndpoint('ws://100.64.0.1:8787', 'ws://100.64.0.1:9999')).toBe(false);
  });
});
