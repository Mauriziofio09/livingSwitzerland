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
  /** Trains: warm white long distance, ice blue regional. Heads glow (the only "bloom" in the scene). */
  trains: {
    long: { color: '#FFE3B8', trailWidth: 7, head: 46, core: 9 },
    regional: { color: '#86CCFF', trailWidth: 5.5, head: 36, core: 7 },
    /**
     * Metres above the track: `lift` near the camera, plus `liftPerKm` for every km of distance. Far away
     * Cesium draws coarser terrain, which would otherwise cover the trains.
     */
    lift: 4,
    liftPerKm: 2.2,
    /** Brightness of a train seen through a mountain (in a tunnel). */
    ghost: 0.5,
  },
  stations: { dot: '#C8D6EA', dotAlpha: 0.55, label: '#C8D6EA', labelAlpha: 0.75, labelDistance: 22_000, hubDistance: 90_000 },
  fog: { horizon: '#16213A', zenith: '#04070D', minDistance: 25_000, heightFactor: 6.5, max: 0.92, stars: 0.55 },
} as const;
