/** Small, pure animation helpers (no Cesium), so they can be unit-tested. */

/** Smooth start and stop: slow → faster → slow ("smootherstep"). ease(0)=0, ease(1)=1, flat at both ends. */
export const ease = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Interpolate angles in degrees the short way round (350° → 10° goes through 0°, not back through 180°). */
export const lerpAngle = (a: number, b: number, t: number): number => a + ((((b - a) % 360) + 540) % 360 - 180) * t;
