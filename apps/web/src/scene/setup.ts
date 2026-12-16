import {
  Cartesian3, CesiumTerrainProvider, CesiumWidget, Color, Credit, DirectionalLight, ImageryLayer,
  Math as CMath, Rectangle, Transforms, UrlTemplateImageryProvider, WebMercatorTilingScheme,
} from 'cesium';
import { LOOK } from './look.ts';
import { addNightAir } from './nightAir.ts';

const TERRAIN_URL = 'https://3d.geo.admin.ch/ch.swisstopo.terrain.3d/v1/';
// Not shown on screen by Cesium, because our own credit line always shows © swisstopo (see ui/hud.ts).
const SWISSTOPO = new Credit('© swisstopo', false);

/** swisstopo WMTS relief shading (hillshade), Web Mercator tiles. */
function reliefLayer(layer: string, maximumLevel: number): ImageryLayer {
  const provider = new UrlTemplateImageryProvider({
    url: `https://wmts.geo.admin.ch/1.0.0/${layer}/default/current/3857/{z}/{x}/{y}.png`,
    tilingScheme: new WebMercatorTilingScheme(),
    rectangle: Rectangle.fromDegrees(5.14, 45.4, 11.47, 48.23),
    maximumLevel,
    credit: SWISSTOPO,
  });
  const r = LOOK.relief;
  return new ImageryLayer(provider, { brightness: r.brightness, contrast: r.contrast, gamma: r.gamma, alpha: r.alpha });
}

/**
 * Moonlight as a fixed directional light. We give the direction as azimuth/elevation at the centre of
 * Switzerland and turn it into a world-space vector with the local East-North-Up frame there.
 */
function moonLight(): DirectionalLight {
  const { azimuthDeg, elevationDeg, color, intensity } = LOOK.moon;
  const az = CMath.toRadians(azimuthDeg), el = CMath.toRadians(elevationDeg);
  // Vector pointing TO the moon in local East/North/Up coordinates.
  const toMoonLocal = new Cartesian3(Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el));
  const enu = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(8.2, 46.8));
  const toMoon = Cartesian3.normalize(
    new Cartesian3(
      enu[0]! * toMoonLocal.x + enu[4]! * toMoonLocal.y + enu[8]! * toMoonLocal.z,
      enu[1]! * toMoonLocal.x + enu[5]! * toMoonLocal.y + enu[9]! * toMoonLocal.z,
      enu[2]! * toMoonLocal.x + enu[6]! * toMoonLocal.y + enu[10]! * toMoonLocal.z,
    ),
    new Cartesian3(),
  );
  // A light's direction is the way the light travels: from the moon towards the ground.
  return new DirectionalLight({ direction: Cartesian3.negate(toMoon, new Cartesian3()), color: Color.fromCssColorString(color), intensity });
}

export async function createScene(container: HTMLElement, creditContainer: HTMLElement): Promise<CesiumWidget> {
  const widget = new CesiumWidget(container, {
    baseLayer: false,
    creditContainer,
    scene3DOnly: true,
    useBrowserRecommendedResolution: false,
    msaaSamples: 4,
  });
  const { scene } = widget;
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  widget.resolutionScale = pixelRatio / (window.devicePixelRatio || 1);

  scene.backgroundColor = Color.fromCssColorString(LOOK.background);
  scene.light = moonLight();
  if (scene.sun) scene.sun.show = false;
  if (scene.moon) scene.moon.show = false;

  const globe = scene.globe;
  globe.baseColor = Color.fromCssColorString(LOOK.land);
  globe.enableLighting = true;
  globe.lambertDiffuseMultiplier = LOOK.shading.diffuse;
  globe.vertexShadowDarkness = LOOK.shading.shadowFloor;
  globe.dynamicAtmosphereLighting = false;
  // Cesium's own atmosphere and sky are replaced by our "night air" pass (nightAir.ts).
  globe.showGroundAtmosphere = false;
  globe.depthTestAgainstTerrain = true;
  globe.maximumScreenSpaceError = 1.5;
  globe.tileCacheSize = 400;

  if (scene.skyAtmosphere) scene.skyAtmosphere.show = false;
  // Cesium's fog stays on because it lets far tiles load at lower detail (faster), but it is not drawn.
  scene.fog.enabled = true;
  scene.fog.renderable = false;
  addNightAir(scene);

  scene.screenSpaceCameraController.minimumZoomDistance = 150;
  scene.screenSpaceCameraController.maximumZoomDistance = 600_000;

  scene.imageryLayers.add(reliefLayer('ch.swisstopo.swissaltiregio-reliefschattierung_multidirektional', 13));
  scene.imageryLayers.add(reliefLayer('ch.swisstopo.swissalti3d-reliefschattierung', 17));

  // requestVertexNormals: the tiles carry per-vertex normals, which Cesium uses for moonlight shading.
  scene.terrainProvider = await CesiumTerrainProvider.fromUrl(TERRAIN_URL, {
    requestVertexNormals: true,
    requestMetadata: true,
    credit: SWISSTOPO,
  });
  return widget;
}
