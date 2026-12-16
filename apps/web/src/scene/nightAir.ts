import { Cartesian3, Color, PostProcessStage, type Scene } from 'cesium';
import { LOOK } from './look.ts';

/**
 * "Night air": one full-screen post-process pass that adds distance fog and the night sky.
 *
 * After Cesium has drawn the scene, this shader runs once per pixel. It reads the depth buffer to find
 * how far away the pixel's surface is:
 *   - Terrain (and everything on it): mixed towards the fog colour by distance. We use
 *     fog = 1 - exp(-(d·density)²): almost no fog nearby, then a smooth rise, never a hard edge.
 *   - Sky (nothing was drawn, depth = 1): a gradient from a soft glow at the horizon to near-black
 *     at the zenith. "Elevation" is the angle between the view ray and the local "up" direction.
 * The fog colour equals the horizon colour, so the far terrain melts into the sky without a seam.
 */
export function addNightAir(scene: Scene): PostProcessStage {
  const { fog } = LOOK;
  const stage = new PostProcessStage({
    name: 'ls-night-air',
    fragmentShader: /* glsl */ `
      uniform sampler2D colorTexture;
      uniform sampler2D depthTexture;
      uniform vec3 horizonColor;
      uniform vec3 zenithColor;
      uniform vec3 upWC;
      uniform float density;
      uniform float maxFog;
      uniform float starBrightness;
      in vec2 v_textureCoordinates;

      void main() {
        vec4 color = texture(colorTexture, v_textureCoordinates);
        // Cesium packs depth into an RGBA texture; 0.0 means "nothing drawn here" (sky).
        float depth = czm_unpackDepth(texture(depthTexture, v_textureCoordinates));
        // The view ray through this pixel: any depth gives the same direction, so use 0.5 for the sky.
        vec4 positionEC = czm_windowToEyeCoordinates(gl_FragCoord.xy, depth == 0.0 ? 0.5 : depth);
        positionEC /= positionEC.w;
        vec3 rayWC = normalize(czm_inverseViewRotation * normalize(positionEC.xyz));
        float elevation = dot(rayWC, upWC);

        if (depth == 0.0) {
          // Sky: glow near the horizon (and slightly below it), fading quickly upwards.
          float t = smoothstep(-0.05, 0.35, elevation);
          vec3 sky = mix(horizonColor, zenithColor, pow(t, 0.6));
          out_FragColor = vec4(sky + color.rgb * starBrightness * t, 1.0);
          return;
        }
        float d = length(positionEC.xyz);
        float f = 1.0 - exp(-pow(d * density, 2.0));
        out_FragColor = vec4(mix(color.rgb, horizonColor, f * maxFog), color.a);
      }`,
    uniforms: {
      horizonColor: Color.fromCssColorString(fog.horizon),
      zenithColor: Color.fromCssColorString(fog.zenith),
      // Fog distance grows with camera height: low down the valleys get hazy within a few km,
      // from high up you still see the whole country.
      density: () => 1 / Math.max(fog.minDistance, fog.heightFactor * scene.camera.positionCartographic.height),
      maxFog: fog.max,
      starBrightness: fog.stars,
      // "Up" at the camera position: the direction from the Earth's centre through the camera.
      upWC: () => Cartesian3.normalize(scene.camera.positionWC, new Cartesian3()),
    },
  });
  scene.postProcessStages.add(stage);
  return stage;
}
