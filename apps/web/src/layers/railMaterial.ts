import { Color, Material } from 'cesium';

/**
 * A quiet glow for rail lines (custom Cesium material, written in GLSL).
 *
 * A polyline is drawn as a thin strip. Across the strip, `st.t` runs from 0 (one edge) to 1 (other edge),
 * so `d = |t - 0.5| * 2` is 0 in the middle and 1 at the edges. We use that to draw:
 *   - a sharp core in the middle (smoothstep gives a soft but narrow edge),
 *   - a faint halo that falls off towards the edges (pow makes it fade quickly).
 * Unlike Cesium's built-in PolylineGlow, the core never turns white: the colour stays blue-grey.
 *
 * Distance fade: lines far from the camera fade out between fadeNear and fadeFar (metres), so the
 * distant network does not sparkle. The app updates both every frame from the camera height.
 */
export function railGlowMaterial(color: Color, opts: { core: number; halo: number }): Material {
  return new Material({
    fabric: {
      type: 'LsRailGlow',
      uniforms: { color, core: opts.core, halo: opts.halo, fadeNear: 40_000, fadeFar: 150_000 },
      source: /* glsl */ `
        czm_material czm_getMaterial(czm_materialInput materialInput) {
          czm_material m = czm_getDefaultMaterial(materialInput);
          float d = abs(materialInput.st.t - 0.5) * 2.0;
          float coreA = 1.0 - smoothstep(core * 0.5, core, d);
          float haloA = pow(1.0 - d, 3.0) * halo;
          float dist = length(materialInput.positionToEyeEC);
          float fade = 1.0 - smoothstep(fadeNear, fadeFar, dist);
          m.diffuse = vec3(0.0);
          m.emission = color.rgb;
          m.alpha = clamp(coreA + haloA, 0.0, 1.0) * color.a * fade;
          return m;
        }`,
    },
    translucent: true,
  });
}
