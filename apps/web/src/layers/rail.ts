import {
  Cartesian3, Color, GeometryInstance, GroundPolylineGeometry, GroundPolylinePrimitive, Material,
  PolylineMaterialAppearance, type Scene,
} from 'cesium';
import { decodeCoords } from '@ls/shared';
import { LOOK } from '../scene/look.ts';
import { railGlowMaterial } from './railMaterial.ts';

interface RailFile { v: number; lines: { k: 0 | 1 | 2; c: number[] }[] }

/**
 * Rail lines draped on the terrain. All lines of one style share one primitive, so Cesium can draw
 * thousands of them in a few draw calls. Open-air lines get a soft glow; tunnels are a faint dashed line
 * so you can sense the track running inside the mountain without it competing with the trains later.
 */
export async function addRailLines(scene: Scene, url = '/data/rail-lines.json'): Promise<GroundPolylinePrimitive[]> {
  const data = (await (await fetch(url)).json()) as RailFile;
  const open: GeometryInstance[] = [];
  const tunnel: GeometryInstance[] = [];
  for (const line of data.lines) {
    const geometry = new GroundPolylineGeometry({
      positions: Cartesian3.fromDegreesArray(decodeCoords(line.c)),
      width: line.k === 1 ? LOOK.tunnel.width : LOOK.rail.width,
    });
    (line.k === 1 ? tunnel : open).push(new GeometryInstance({ geometry }));
  }

  const railMaterial = railGlowMaterial(Color.fromCssColorString(LOOK.rail.color).withAlpha(LOOK.rail.alpha), LOOK.rail);
  const glow = new PolylineMaterialAppearance({ material: railMaterial });
  const dashed = new PolylineMaterialAppearance({
    material: Material.fromType('PolylineDash', {
      color: Color.fromCssColorString(LOOK.tunnel.color).withAlpha(LOOK.tunnel.alpha),
      gapColor: Color.TRANSPARENT,
      dashLength: 10,
    }),
  });
  const prims = [
    new GroundPolylinePrimitive({ geometryInstances: tunnel, appearance: dashed, asynchronous: true }),
    new GroundPolylinePrimitive({ geometryInstances: open, appearance: glow, asynchronous: true }),
  ];
  for (const p of prims) scene.groundPrimitives.add(p);

  // Fade distance follows the camera height: high up you see the whole network, low down only nearby lines.
  scene.preRender.addEventListener(() => {
    const h = Math.max(2_000, scene.camera.positionCartographic.height);
    railMaterial.uniforms.fadeNear = h * 6;
    railMaterial.uniforms.fadeFar = h * 16;
  });
  return prims;
}
