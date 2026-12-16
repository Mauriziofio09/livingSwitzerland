import { describe, expect, it } from 'vitest';
import { checkPath } from '../src/lib/checks.ts';
import { bridgeAndTunnelHeights, densify, smoothHeights } from '../src/lib/profile.ts';
import { buildRailGraph } from '../src/lib/railgraph.ts';
import { route } from '../src/lib/routing.ts';

/**
 * A little test network (lon/lat in thousandths of a degree around 8°E 47°N):
 *
 *   1 ── 2 ── 3 ── 4          main line west→east
 *         \
 *          5 ── 6             branch leaving node 2 towards the south-east
 *
 * Going from 6 to 3 is impossible without a reversal at 2 (6→5→2 heads north-west, 2→3 heads east,
 * a turn of ~135°). A node-based shortest path would allow it; ours must not.
 */
function net() {
  const c = new Map<number, [number, number]>([
    [1, [8.0, 47.0]], [2, [8.001, 47.0]], [3, [8.002, 47.0]], [4, [8.003, 47.0]],
    [5, [8.0018, 46.9995]], [6, [8.0028, 46.9993]],
  ]);
  const ways = [
    { id: 1, refs: [1, 2, 3, 4], tags: { railway: 'rail', gauge: '1435' } },
    { id: 2, refs: [2, 5, 6], tags: { railway: 'rail', gauge: '1435', service: 'siding' } },
  ];
  return buildRailGraph(ways, c);
}
const node = (g: ReturnType<typeof net>, osm: number) => g.osmId.indexOf(osm);

describe('turn-restricted routing', () => {
  it('follows the main line', () => {
    const g = net();
    const r = route(g, [{ node: node(g, 1), dist: 0 }], [{ node: node(g, 4), dist: 0 }], 1435)!;
    expect(r.nodes.map((n) => g.osmId[n])).toEqual([1, 2, 3, 4]);
  });
  it('takes the branch through the switch', () => {
    const g = net();
    const r = route(g, [{ node: node(g, 1), dist: 0 }], [{ node: node(g, 6), dist: 0 }], 1435)!;
    expect(r.nodes.map((n) => g.osmId[n])).toEqual([1, 2, 5, 6]);
  });
  it('refuses to reverse at a switch', () => {
    const g = net();
    expect(route(g, [{ node: node(g, 6), dist: 0 }], [{ node: node(g, 3), dist: 0 }], 1435)).toBeNull();
  });
  it('does not route standard gauge trains over narrow gauge track', () => {
    const g = net();
    g.gauges[0] = [1000]; // make the first main-line edge metre gauge
    expect(route(g, [{ node: node(g, 1), dist: 0 }], [{ node: node(g, 4), dist: 0 }], 1435)).toBeNull();
  });
});

describe('path checks', () => {
  it('accepts a normal path', () => {
    expect(checkPath({ straight: 10_000, length: 11_000, minRunTime: 360, edgeGauges: [[1435], []] })).toEqual([]);
  });
  it('flags detours, impossible speeds and gauge jumps', () => {
    const p = checkPath({ straight: 5_000, length: 12_000, minRunTime: 120, edgeGauges: [[1435], [1000]] });
    expect(p.some((x) => x.startsWith('detour'))).toBe(true);
    expect(p.some((x) => x.startsWith('too fast'))).toBe(true);
    expect(p.some((x) => x.startsWith('gauge jump'))).toBe(true);
  });
  it('does not call dual gauge a jump', () => {
    expect(checkPath({ straight: 1, length: 1, minRunTime: 60, edgeGauges: [[1435], [1000, 1435], [1000, 1435]] })).toEqual([]);
  });
});

describe('height profile', () => {
  it('densifies long segments', () => {
    const { pts, dist } = densify([{ lon: 8, lat: 47, flags: 0 }, { lon: 8.01, lat: 47, flags: 0 }], 100);
    expect(pts.length).toBe(9); // ~760 m → 8 steps
    expect(dist[dist.length - 1]).toBeCloseTo(759, -1);
  });
  it('draws tunnels straight between the portals instead of over the mountain', () => {
    const dist = [0, 100, 200, 300, 400];
    const terrain = [500, 510, 900, 1200, 520]; // the mountain is above the tunnel
    const flags = [0, 0, 1, 1, 1]; // segments 1→2, 2→3, 3→4 are in the tunnel
    expect(bridgeAndTunnelHeights(dist, terrain, flags, 1)).toEqual([500, 510, 513.3333333333334, 516.6666666666666, 520]);
  });
  it('smooths bumps but keeps slopes', () => {
    const dist = [0, 10, 20, 30, 40];
    expect(smoothHeights(dist, [0, 0, 9, 0, 0], 20)).toEqual([0, 3, 3, 3, 0]);
    expect(smoothHeights(dist, [0, 1, 2, 3, 4], 20)).toEqual([0.5, 1, 2, 3, 3.5]);
  });
});
