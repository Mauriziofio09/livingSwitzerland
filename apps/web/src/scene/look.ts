/**
 * All colours and mood settings in one place, so the look can be tuned without hunting through code.
 * Mood: flying over the Alps on a clear night. Calm, precise, a bit magical.
 */
export const LOOK = {
  background: '#05080F',
  /** Ground colour where no relief image exists. */
  land: '#0E1520',
  /** Moonlight: direction it comes FROM (azimuth clockwise from north, elevation above horizon), colour. */
  moon: { azimuthDeg: 300, elevationDeg: 20, color: '#AFC4E6', intensity: 1.45 },
  /**
   * Cesium globe shading: brightness = lambert × diffuse + shadowFloor. A low floor keeps slopes facing
   * away from the moon dark; a higher diffuse makes ridges facing the moon catch the light.
   */
  shading: { diffuse: 1.7, shadowFloor: 0.1 },
  /** Relief shading image (swisstopo hillshade) mixed over the land. */
  /**
   * Relief shading image (swisstopo hillshade, grey). Cesium applies brightness first, then gamma as
   * colour^(1/gamma). A small gamma pushes flat land (mid grey) towards black while lit ridges stay visible.
   */
  relief: { brightness: 0.58, contrast: 1.0, gamma: 0.27, alpha: 1.0 },
  /** Lakes: one flat colour, slightly lighter than the land (see water.ts for why there is no reflection). */
  water: { color: '#24324F' },
  rail: { color: '#8CA6CC', alpha: 0.9, width: 4, core: 0.32, halo: 0.3 },
  tunnel: { color: '#7F97B8', alpha: 0.14, width: 1.5 },
  /**
   * Distance fog and sky (see nightAir.ts). Fog reaches ~63 % at a distance of
   * max(minDistance, heightFactor × camera height).
   */
  fog: { horizon: '#16213A', zenith: '#04070D', minDistance: 25_000, heightFactor: 6.5, max: 0.92, stars: 0.55 },
} as const;
