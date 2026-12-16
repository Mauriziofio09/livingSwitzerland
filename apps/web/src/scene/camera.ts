import { Cartesian3, Math as CMath, type Scene } from 'cesium';
import { ease, lerp, lerpAngle } from './easing.ts';

export interface View { lon: number; lat: number; height: number; heading: number; pitch: number }

/** Named camera views. Height in metres above the ellipsoid; heading/pitch in degrees. */
export const VIEWS = {
  /** Opening shot: high above the Aletsch region, looking north over the Bernese Alps. */
  openingStart: { lon: 8.02, lat: 46.28, height: 12_500, heading: 352, pitch: -17 },
  /** …drifting towards the Mittelland: ends above Spiez, Lake Thun below, the line to Bern ahead. */
  openingEnd: { lon: 7.71, lat: 46.6, height: 6_500, heading: 352, pitch: -19 },
  overview: { lon: 8.25, lat: 45.15, height: 230_000, heading: 0, pitch: -48 },
  zurich: { lon: 8.6, lat: 47.18, height: 14_000, heading: 340, pitch: -32 },
  lavaux: { lon: 6.95, lat: 46.38, height: 6_000, heading: 300, pitch: -18 },
  gotthard: { lon: 8.62, lat: 46.45, height: 9_000, heading: 10, pitch: -24 },
  /** Milestone 2 corridor: from above Lake Sempach looking north-west along the line to Sursee. */
  sempach: { lon: 8.235, lat: 47.085, height: 2_600, heading: 305, pitch: -17 },
  corridor: { lon: 8.32, lat: 46.98, height: 32_000, heading: 330, pitch: -38 },
  /** North exit of Luzern: the line runs through short tunnels (trains glow faintly through the hill). */
  luzern: { lon: 8.312, lat: 47.035, height: 1_300, heading: 330, pitch: -30 },
  sursee: { lon: 8.115, lat: 47.155, height: 900, heading: 300, pitch: -22 },
} satisfies Record<string, View>;
export type ViewName = keyof typeof VIEWS;

export function setView(scene: Scene, v: View): void {
  scene.camera.setView({
    destination: Cartesian3.fromDegrees(v.lon, v.lat, v.height),
    orientation: { heading: CMath.toRadians(v.heading), pitch: CMath.toRadians(v.pitch), roll: 0 },
  });
}

/**
 * The opening shot: a slow drift from `from` to `to`. Any user input stops it at once and hands
 * the camera over. Time only advances while frames are rendered, so a hidden tab simply pauses it.
 * Returns a function that cancels the drift.
 */
export function playOpening(scene: Scene, from: View, to: View, durationS: number): () => void {
  let elapsed = 0;
  let last = performance.now();
  let active = true;
  const step = () => {
    if (!active) return;
    const now = performance.now();
    elapsed += Math.min(0.1, (now - last) / 1000); // clamp: no jump after a hidden tab or a slow frame
    last = now;
    const t = ease(Math.min(1, elapsed / durationS));
    setView(scene, {
      lon: lerp(from.lon, to.lon, t), lat: lerp(from.lat, to.lat, t), height: lerp(from.height, to.height, t),
      heading: lerpAngle(from.heading, to.heading, t), pitch: lerp(from.pitch, to.pitch, t),
    });
    if (t >= 1) stop();
  };
  const canvas = scene.canvas;
  const stop = () => {
    if (!active) return;
    active = false;
    scene.preRender.removeEventListener(step);
    for (const ev of INPUT_EVENTS) canvas.removeEventListener(ev, stop);
    window.removeEventListener('keydown', stop);
  };
  const INPUT_EVENTS = ['pointerdown', 'wheel', 'touchstart'] as const;
  for (const ev of INPUT_EVENTS) canvas.addEventListener(ev, stop, { passive: true });
  window.addEventListener('keydown', stop);
  setView(scene, from);
  scene.preRender.addEventListener(step);
  return stop;
}
