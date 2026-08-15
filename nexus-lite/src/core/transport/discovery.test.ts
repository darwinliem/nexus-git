import {describe, expect, test} from 'vitest';
import {discoverNode, type EndpointCandidate, type Prober} from './discovery.ts';

const candidates: EndpointCandidate[] = [
  {endpoint: '100.64.0.10:8787', label: 'Tailscale', source: 'binding'},
  {endpoint: '192.168.1.20:8787', label: 'Home LAN', source: 'last-known'},
  {endpoint: 'desk.tail1234.ts.net', label: 'MagicDNS', source: 'directory'},
];

function proberFrom(latencies: Record<string, number | 'fail'>): Prober {
  return async (url) => {
    const host = new URL(url).hostname;
    const latency = latencies[host];
    if (latency === undefined || latency === 'fail') throw new Error(`${host} unreachable`);
    return {ok: true, latencyMs: latency};
  };
}

describe('discoverNode', () => {
  test('picks the fastest healthy address', async () => {
    const result = await discoverNode(candidates, {
      prober: proberFrom({'100.64.0.10': 40, '192.168.1.20': 8, 'desk.tail1234.ts.net': 'fail'}),
    });

    expect(result.chosen?.label).toBe('Home LAN');
    expect(result.reports.filter((report) => report.ok)).toHaveLength(2);
  });

  test('keeps the current address unless a rival is clearly faster', async () => {
    const sticky = '100.64.0.10:8787';
    const marginal = await discoverNode(candidates, {
      prober: proberFrom({'100.64.0.10': 40, '192.168.1.20': 35, 'desk.tail1234.ts.net': 'fail'}),
      sticky,
    });
    const clear = await discoverNode(candidates, {
      prober: proberFrom({'100.64.0.10': 400, '192.168.1.20': 12, 'desk.tail1234.ts.net': 'fail'}),
      sticky,
    });

    expect(marginal.chosen?.endpoint).toBe(sticky);
    expect(clear.chosen?.label).toBe('Home LAN');
  });

  test('returns nothing when the node is unreachable everywhere', async () => {
    const result = await discoverNode(candidates, {prober: proberFrom({})});

    expect(result.chosen).toBeNull();
    expect(result.reports.every((report) => !report.ok)).toBe(true);
  });

  test('never probes addresses outside the mesh', async () => {
    const probed: string[] = [];
    const prober: Prober = async (url) => {
      probed.push(url);
      return {ok: true, latencyMs: 5};
    };

    const result = await discoverNode(
      [...candidates, {endpoint: 'wss://nexus.example.com', label: 'Public', source: 'manual'}],
      {prober},
    );

    expect(probed.some((url) => url.includes('example.com'))).toBe(false);
    expect(result.reports.some((report) => report.label === 'Public')).toBe(false);
  });

  test('reports a probe failure instead of throwing', async () => {
    const result = await discoverNode([candidates[0]!], {
      prober: async () => {
        throw new Error('timed out');
      },
    });

    expect(result.chosen).toBeNull();
    expect(result.reports[0]!.detail).toBe('timed out');
  });
});
