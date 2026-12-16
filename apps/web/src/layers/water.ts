import {
  Cartesian3, Color, ColorGeometryInstanceAttribute, GeometryInstance, GroundPrimitive,
  PerInstanceColorAppearance, PolygonGeometry, PolygonHierarchy, type Scene,
} from 'cesium';
import { decodeCoords } from '@ls/shared';
import { LOOK } from '../scene/look.ts';

interface WaterFile { v: number; water: { n: string; a: number; o: number[]; h: number[][] }[] }

const ring = (c: number[]) => Cartesian3.fromDegreesArray(decodeCoords(c));

/**
 * Lakes and large rivers, draped on the terrain in one flat colour, slightly lighter than the land.
 *
 * Why flat: a moonlight reflection was tried, but ground primitives rebuild their surface position from
 * the terrain depth buffer, which has tiny cracks at tile edges. Any per-pixel lighting then shows a
 * dotted grid on large lakes. A flat colour has no such seams.
 */
export async function addWater(scene: Scene, url = '/data/water.json'): Promise<GroundPrimitive> {
  const data = (await (await fetch(url)).json()) as WaterFile;
  const color = ColorGeometryInstanceAttribute.fromColor(Color.fromCssColorString(LOOK.water.color));
  const instances = data.water.map(
    (lake) =>
      new GeometryInstance({
        geometry: new PolygonGeometry({
          polygonHierarchy: new PolygonHierarchy(ring(lake.o), lake.h.map((h) => new PolygonHierarchy(ring(h)))),
        }),
        attributes: { color },
      }),
  );
  const prim = new GroundPrimitive({
    geometryInstances: instances,
    appearance: new PerInstanceColorAppearance({ flat: true, translucent: false }),
    asynchronous: true,
  });
  scene.groundPrimitives.add(prim);
  return prim;
}
