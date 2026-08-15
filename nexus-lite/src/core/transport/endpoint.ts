export type EndpointKind = 'tailscale' | 'private' | 'loopback' | 'mesh-dns' | 'public' | 'invalid';

export type EndpointInfo = {
  kind: EndpointKind;
  /** Safe to use without leaving the private mesh. */
  isMesh: boolean;
  host: string;
  port: number;
  secure: boolean;
  /** Normalised `ws(s)://host:port/path` for the mesh client. */
  url: string;
  /** `http(s)://host:port` for the control-plane and health requests. */
  origin: string;
  reason: string;
};

const tailscaleV4 = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./u;
const tailscaleV6 = /^fd7a:115c:a1e0:/iu;
const privateV4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/u;
const uniqueLocalV6 = /^f[cd][0-9a-f]{2}:/iu;
const linkLocalV6 = /^fe80:/iu;
const meshSuffixes = ['.ts.net', '.mesh', '.internal', '.lan', '.local', '.nexus'];

/**
 * Classifies a Nexus Node endpoint and reports whether it stays inside a
 * private mesh.
 *
 * Nexus Lite is a companion for a machine you own, reached over a closed mesh -
 * it has no cloud fallback by design. Pointing it at a public address would
 * quietly turn a private assistant into an internet-exposed one, so the UI
 * blocks that unless the user overrides it explicitly.
 */
export function inspectEndpoint(input: string): EndpointInfo {
  const trimmed = input.trim();
  if (trimmed.length === 0) return invalid('', 'Endpoint is empty.');

  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//iu.test(trimmed);
  let parsed: URL;
  try {
    parsed = new URL(hasScheme ? trimmed : `ws://${trimmed}`);
  } catch {
    return invalid(trimmed, 'Endpoint is not a valid address.');
  }

  const scheme = parsed.protocol.replace(':', '').toLowerCase();
  if (hasScheme && !['ws', 'wss', 'http', 'https'].includes(scheme)) {
    return invalid(trimmed, `Unsupported scheme "${scheme}".`);
  }

  const host = parsed.hostname.replace(/^\[|\]$/gu, '').toLowerCase();
  // Without an explicit scheme, mesh IPs default to plain ws (the mesh itself
  // provides encryption, and no CA issues certificates for 100.x addresses)
  // while named hosts default to wss, where a certificate is realistic.
  const secure = hasScheme
    ? scheme === 'wss' || scheme === 'https'
    : !isAddressLiteral(host) && host !== 'localhost';
  const port = parsed.port ? Number(parsed.port) : secure ? 443 : 8787;
  const path = parsed.pathname === '/' ? '/nmp/v1' : parsed.pathname;
  const hostForUrl = host.includes(':') ? `[${host}]` : host;
  const url = `${secure ? 'wss' : 'ws'}://${hostForUrl}:${port}${path}`;
  const origin = `${secure ? 'https' : 'http'}://${hostForUrl}:${port}`;
  const {kind, reason} = classifyHost(host);

  return {kind, isMesh: kind !== 'public' && kind !== 'invalid', host, port, secure, url, origin, reason};
}

function isAddressLiteral(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/u.test(host) || host.includes(':');
}

function classifyHost(host: string): {kind: EndpointKind; reason: string} {
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
    return {kind: 'loopback', reason: 'Loopback address (development only).'};
  }
  if (tailscaleV4.test(host) || tailscaleV6.test(host)) {
    return {kind: 'tailscale', reason: 'Tailscale mesh address.'};
  }
  if (privateV4.test(host) || uniqueLocalV6.test(host) || linkLocalV6.test(host)) {
    return {kind: 'private', reason: 'Private network address (WireGuard / LAN).'};
  }
  if (meshSuffixes.some((suffix) => host.endsWith(suffix))) {
    return {kind: 'mesh-dns', reason: 'Mesh DNS name.'};
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/u.test(host) || host.includes(':')) {
    return {kind: 'public', reason: 'Public IP address - outside your mesh.'};
  }
  return {kind: 'public', reason: 'Public DNS name - outside your mesh.'};
}

function invalid(host: string, reason: string): EndpointInfo {
  return {kind: 'invalid', isMesh: false, host, port: 0, secure: false, url: '', origin: '', reason};
}

/**
 * Health-probe URL for an endpoint. Derived from the origin, never by trimming
 * the socket path: `ws://host/nmp/v1` must probe `/healthz`, not `/nmp/healthz`.
 */
export function healthUrl(endpoint: string): string {
  const info = inspectEndpoint(endpoint);
  return info.kind === 'invalid' ? '' : `${info.origin}/healthz`;
}

/** Same host and port, ignoring scheme and path differences. */
export function sameEndpoint(a: string, b: string): boolean {
  const left = inspectEndpoint(a);
  const right = inspectEndpoint(b);
  return left.kind !== 'invalid' && left.host === right.host && left.port === right.port;
}
