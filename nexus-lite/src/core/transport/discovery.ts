import {inspectEndpoint, sameEndpoint, type EndpointInfo} from './endpoint.ts';

export type CandidateSource = 'binding' | 'manual' | 'last-known' | 'directory';

export type EndpointCandidate = {
  endpoint: string;
  label: string;
  source: CandidateSource;
};

export type ProbeOutcome = {ok: boolean; latencyMs: number; detail?: string};

/** Injected; the app implements it with a short HTTP GET to the node's health path. */
export type Prober = (url: string, timeoutMs: number) => Promise<ProbeOutcome>;

export type ProbeReport = EndpointCandidate & {
  info: EndpointInfo;
  ok: boolean;
  latencyMs: number;
  detail?: string;
};

export type DiscoveryOptions = {
  prober: Prober;
  timeoutMs?: number;
  /** Endpoint currently in use; kept unless a rival is clearly faster. */
  sticky?: string | null;
  /** How much faster a rival must be to displace the sticky endpoint. */
  stickyMarginMs?: number;
  /** Off by design: Nexus Lite is a mesh-only client. */
  allowPublic?: boolean;
};

export type DiscoveryResult = {
  chosen: ProbeReport | null;
  reports: ProbeReport[];
};

/**
 * Probes every known address for the bound node and picks the healthiest.
 *
 * A laptop on a mesh usually answers on several addresses at once (Tailscale
 * 100.x, the LAN while at home, a MagicDNS name). Probing them together and
 * keeping the current one unless a rival is clearly faster avoids flapping
 * between addresses every time Wi-Fi and cellular trade places.
 */
export async function discoverNode(
  candidates: readonly EndpointCandidate[],
  options: DiscoveryOptions,
): Promise<DiscoveryResult> {
  const {prober, timeoutMs = 2500, sticky = null, stickyMarginMs = 150, allowPublic = false} = options;

  const usable = candidates
    .map((candidate) => ({candidate, info: inspectEndpoint(candidate.endpoint)}))
    .filter(({info}) => info.kind !== 'invalid' && (allowPublic || info.isMesh));

  const reports = await Promise.all(
    usable.map(async ({candidate, info}): Promise<ProbeReport> => {
      try {
        const outcome = await prober(info.url, timeoutMs);
        return {
          ...candidate,
          info,
          ok: outcome.ok,
          latencyMs: outcome.latencyMs,
          ...(outcome.detail ? {detail: outcome.detail} : {}),
        };
      } catch (error) {
        return {
          ...candidate,
          info,
          ok: false,
          latencyMs: Number.POSITIVE_INFINITY,
          detail: error instanceof Error ? error.message : 'probe failed',
        };
      }
    }),
  );

  const healthy = reports.filter((report) => report.ok).sort((a, b) => a.latencyMs - b.latencyMs);
  if (healthy.length === 0) return {chosen: null, reports};

  const best = healthy[0]!;
  const current = sticky ? healthy.find((report) => sameEndpoint(report.endpoint, sticky)) : undefined;
  if (current && current.latencyMs - best.latencyMs <= stickyMarginMs) {
    return {chosen: current, reports};
  }
  return {chosen: best, reports};
}
