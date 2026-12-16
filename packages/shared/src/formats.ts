/**
 * File formats between pipeline/server and browser. Kept small: indices instead of ids, coordinates as
 * delta-encoded micro-degrees (codec.ts), heights as delta-encoded decimetres.
 */
import { decodeCoords } from './codec.ts';
import type { Shape } from './motion.ts';

export interface NetworkFile {
  v: 1;
  /** Changes whenever shapes or stations change; day files name the network version they belong to. */
  version: string;
  stations: { id: string; name: string; lon: number; lat: number }[];
  shapes: {
    /** Delta-encoded micro-degree coordinates. */
    c: number[];
    /** Delta-encoded heights in decimetres above the ellipsoid. */
    h: number[];
    /** Tunnel runs as point-index pairs [start, end, start, end, …]. */
    tun: number[];
  }[];
  patterns: {
    shape: number;
    /** Station index per stop. */
    stops: number[];
    /** Metres along the shape per stop. */
    dist: number[];
  }[];
}

export type TrainKind = 'long' | 'regional';

export interface DayFile {
  v: 1;
  /** Service day, YYYYMMDD. */
  date: string;
  network: string;
  lines: { name: string; cat: string; type: number; kind: TrainKind }[];
  trips: {
    /** GTFS trip_id (needed to match realtime updates). */
    id: string;
    pattern: number;
    line: number;
    /** Train number (trip_short_name). */
    num: string;
    headsign: string;
    /** Index in the full GTFS trip of this pattern's first stop (realtime updates count from the trip's start). */
    first: number;
    /** [arr0, dep0, arr1, dep1, …] in seconds after the service day start. */
    t: number[];
  }[];
}

/**
 * Long distance (warm white, long trail): high speed, IC/EC/ICE, IR, night, panorama and special trains.
 * Regional (ice blue, short trail): regional, RE, S-Bahn, rack railways.
 */
export function trainKind(routeType: number): TrainKind {
  return [101, 102, 103, 105, 107, 117].includes(routeType) ? 'long' : 'regional';
}

export function encodeHeights(h: readonly number[]): number[] {
  let prev = 0;
  return h.map((x) => { const v = Math.round(x * 10); const d = v - prev; prev = v; return d; });
}

/** Unpack a network shape into the arrays the motion functions use (with cumulative distance). */
export function decodeShape(s: NetworkFile['shapes'][number]): Shape & { tunnel: Uint8Array } {
  const flat = decodeCoords(s.c);
  const n = flat.length / 2;
  const lon = new Float64Array(n), lat = new Float64Array(n), h = new Float32Array(n), dist = new Float64Array(n);
  const tunnel = new Uint8Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    lon[i] = flat[2 * i]!; lat[i] = flat[2 * i + 1]!;
    acc += s.h[i]!; h[i] = acc / 10;
    if (i > 0) {
      const R = 6371008.8, rad = Math.PI / 180;
      const dLat = (lat[i]! - lat[i - 1]!) * rad, dLon = (lon[i]! - lon[i - 1]!) * rad;
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat[i - 1]! * rad) * Math.cos(lat[i]! * rad) * Math.sin(dLon / 2) ** 2;
      dist[i] = dist[i - 1]! + 2 * R * Math.asin(Math.sqrt(a));
    }
  }
  for (let k = 0; k < s.tun.length; k += 2) for (let i = s.tun[k]!; i <= s.tun[k + 1]!; i++) tunnel[i] = 1;
  return { lon, lat, h, dist, tunnel };
}
