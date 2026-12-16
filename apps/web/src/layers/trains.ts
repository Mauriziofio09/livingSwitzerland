import {
  BillboardCollection, Cartesian3, Color, Material, PolylineCollection, type Billboard, type Polyline, type Scene,
} from 'cesium';
import { pointAt, type TrainKind } from '@ls/shared';
import { LOOK } from '../scene/look.ts';
import type { VisibleTrain } from '../sim/trains.ts';

/** A soft round glow (radial gradient) drawn once into a canvas and used as billboard image. */
function glowImage(size = 64, hardness = 0.15): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(hardness, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.18)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

/**
 * Trail material (GLSL). Along the polyline st.s runs from 0 (tail, oldest position) to 1 (head);
 * across it st.t runs 0…1. The trail fades in towards the head (pow makes the fade long and soft) and
 * has a bright core with a faint halo across its width.
 */
function trailMaterial(color: Color): Material {
  return new Material({
    fabric: {
      type: 'LsTrail',
      uniforms: { color },
      source: /* glsl */ `
        czm_material czm_getMaterial(czm_materialInput materialInput) {
          czm_material m = czm_getDefaultMaterial(materialInput);
          float along = materialInput.st.s;
          float across = abs(materialInput.st.t - 0.5) * 2.0;
          float core = 1.0 - smoothstep(0.2, 0.55, across);
          float halo = pow(1.0 - across, 2.0) * 0.45;
          m.diffuse = vec3(0.0);
          m.emission = color.rgb * (0.7 + 0.9 * core) + vec3(0.25) * core * along * along;
          m.alpha = pow(along, 1.4) * clamp(core + halo, 0.0, 1.0) * color.a;
          return m;
        }`,
    },
    translucent: true,
  });
}

const scratch = new Cartesian3();

interface Slot { trail: Polyline; halo: Billboard; core: Billboard; ghost: Billboard; used: boolean }

/**
 * Draws all visible trains. Objects are pooled and reused every frame (no Entity API):
 * trails in one PolylineCollection (one shared material per train kind, so they batch), glowing heads
 * in BillboardCollections. A third, faint billboard without depth test shows trains inside tunnels.
 */
export class TrainLayer {
  private readonly trails = new PolylineCollection();
  private readonly heads = new BillboardCollection();
  private readonly ghosts = new BillboardCollection();
  private readonly slots = new Map<string, Slot>();
  /**
   * Hidden slots waiting for the next train of that kind. We never remove objects from the collections:
   * Cesium destroys a polyline's material on removal, and the material is shared by all trails of a kind.
   */
  private readonly free: Record<TrainKind, Slot[]> = { long: [], regional: [] };
  private readonly kindOf = new Map<Slot, TrainKind>();
  private readonly materials: Record<TrainKind, Material>;
  private readonly colors: Record<TrainKind, Color>;
  private readonly halo = glowImage(64, 0.12);
  private readonly core = glowImage(32, 0.45);

  constructor(scene: Scene) {
    this.colors = { long: Color.fromCssColorString(LOOK.trains.long.color), regional: Color.fromCssColorString(LOOK.trains.regional.color) };
    this.materials = { long: trailMaterial(this.colors.long), regional: trailMaterial(this.colors.regional) };
    scene.primitives.add(this.trails);
    scene.primitives.add(this.heads);
    scene.primitives.add(this.ghosts);
  }

  private slot(key: string, kind: TrainKind): Slot {
    let s = this.slots.get(key) ?? this.free[kind].pop();
    if (!s) {
      const look = LOOK.trains[kind];
      s = {
        trail: this.trails.add({ positions: [], width: look.trailWidth, material: this.materials[kind] }),
        halo: this.heads.add({ position: Cartesian3.ZERO, image: this.halo, width: look.head, height: look.head, color: this.colors[kind] }),
        core: this.heads.add({ position: Cartesian3.ZERO, image: this.core, width: look.core, height: look.core, color: Color.WHITE }),
        ghost: this.ghosts.add({ position: Cartesian3.ZERO, image: this.halo, width: look.head, height: look.head, disableDepthTestDistance: Number.POSITIVE_INFINITY }),
        used: true,
      };
      this.kindOf.set(s, kind);
    }
    this.slots.set(key, s);
    s.used = true;
    return s;
  }

  update(trains: readonly VisibleTrain[], camera: Cartesian3): void {
    for (const s of this.slots.values()) s.used = false;
    for (const tr of trains) {
      const s = this.slot(tr.trip.key, tr.trip.kind);
      const ground = Cartesian3.fromDegrees(tr.head.lon, tr.head.lat, tr.head.h, undefined, scratch);
      const lift = LOOK.trains.lift + (LOOK.trains.liftPerKm * Cartesian3.distance(ground, camera)) / 1000;
      const pos = Cartesian3.fromDegrees(tr.head.lon, tr.head.lat, tr.head.h + lift);
      const visible = !tr.inTunnel;
      s.halo.position = s.core.position = s.ghost.position = pos;
      s.halo.show = s.core.show = visible;
      s.halo.color = this.colors[tr.trip.kind].withAlpha(0.9 * tr.alpha);
      s.core.color = Color.WHITE.withAlpha(tr.alpha);
      s.ghost.show = tr.inTunnel;
      s.ghost.color = this.colors[tr.trip.kind].withAlpha(LOOK.trains.ghost * tr.alpha);
      s.trail.positions = trailPositions(tr, lift);
      s.trail.show = tr.headDist - tr.tailDist > 2;
    }
    // Trains that are no longer visible: hide their objects and keep them for reuse.
    for (const [key, s] of this.slots) {
      if (s.used) continue;
      s.trail.show = s.halo.show = s.core.show = s.ghost.show = false;
      this.slots.delete(key);
      this.free[this.kindOf.get(s)!].push(s);
    }
  }
}

/** Trail polyline from tailDist to headDist: the shape's own points in between, plus exact end points. */
function trailPositions(tr: VisibleTrain, lift: number): Cartesian3[] {
  const { shape } = tr.trip;
  const out: Cartesian3[] = [];
  const push = (lon: number, lat: number, h: number) => out.push(Cartesian3.fromDegrees(lon, lat, h + lift));
  const a = pointAt(shape, tr.tailDist);
  push(a.lon, a.lat, a.h);
  for (let i = 0; i < shape.dist.length; i++) {
    const d = shape.dist[i]!;
    if (d <= tr.tailDist) continue;
    if (d >= tr.headDist) break;
    push(shape.lon[i]!, shape.lat[i]!, shape.h[i]!);
  }
  push(tr.head.lon, tr.head.lat, tr.head.h);
  return out;
}
