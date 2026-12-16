import {
  BillboardCollection, Cartesian2, Cartesian3, Color, DistanceDisplayCondition, HeightReference, LabelCollection,
  LabelStyle, NearFarScalar, VerticalOrigin, type Scene,
} from 'cesium';
import type { NetworkFile } from '@ls/shared';
import { LOOK } from '../scene/look.ts';

function dotImage(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d')!;
  g.fillStyle = 'white';
  g.beginPath();
  g.arc(8, 8, 6, 0, Math.PI * 2);
  g.fill();
  return c;
}

/**
 * Stations: tiny dots on the ground. Names appear only when zoomed in; the busiest stations ("hubs")
 * show their names from further away.
 */
export function addStations(scene: Scene, net: NetworkFile, departures: number[]): void {
  const dots = new BillboardCollection({ scene });
  const labels = new LabelCollection({ scene });
  const st = LOOK.stations;
  const sorted = [...departures].sort((a, b) => b - a);
  const hubThreshold = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.15))] ?? Infinity;
  const image = dotImage();
  net.stations.forEach((s, i) => {
    const position = Cartesian3.fromDegrees(s.lon, s.lat);
    dots.add({
      position, image, width: 5, height: 5, heightReference: HeightReference.CLAMP_TO_GROUND,
      color: Color.fromCssColorString(st.dot).withAlpha(st.dotAlpha),
      scaleByDistance: new NearFarScalar(2_000, 1.3, 80_000, 0.6),
      disableDepthTestDistance: 50_000,
    });
    const hub = (departures[i] ?? 0) >= hubThreshold;
    labels.add({
      position, text: s.name, font: '500 13px "Inter Variable", sans-serif',
      fillColor: Color.fromCssColorString(st.label).withAlpha(st.labelAlpha),
      outlineColor: Color.fromCssColorString('#05080F').withAlpha(0.8), outlineWidth: 3, style: LabelStyle.FILL_AND_OUTLINE,
      pixelOffset: new Cartesian2(0, -10), verticalOrigin: VerticalOrigin.BOTTOM, heightReference: HeightReference.CLAMP_TO_GROUND,
      distanceDisplayCondition: new DistanceDisplayCondition(0, hub ? st.hubDistance : st.labelDistance),
      disableDepthTestDistance: 50_000,
    });
  });
  scene.primitives.add(dots);
  scene.primitives.add(labels);
}
