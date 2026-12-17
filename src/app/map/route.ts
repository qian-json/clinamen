/**
 * The roads that matter, drawn like roads. From each sign on through its curve they're painted yellow, and red from where
 * slowing down is too late up to the curve. The table and the drive paint only up to the curve.
 */
import { BufferGeometry, Group, type IUniform, type Mesh, type Vector3 } from 'three';
import { toUnits, type Point } from '../../core/road/geo';
import { stretch, type WholeRoad } from '../route/wholeRoad';
import type { Eye } from './eye';
import { colours, flatten, rgba, strokeGeometry, strokeMaterial, strokes, type Laid, type Stroke } from './lines';
import { LATE, PICKED, SLOW } from './roadColours';
import type { Walker } from './walkers';

const LONGEST = 60;
/** How fast the picked road draws itself outward from your finger, in metres a second. */
const GROW = 5200;

export interface RouteLayer {
  readonly group: Group;
  show(roads: readonly WholeRoad[], now: number, fresh?: WholeRoad): void;
  /** Lays paint for these curves. How far each reaches comes with every update. */
  paint(walkers: readonly Walker[]): void;
  update(eye: Eye, now: number, ratio: number, walkers: readonly Walker[], walking: boolean): boolean;
}

/** Widths in pixels, and the least they may be in real metres up close. */
const WIDTHS = { edge: [12, 10.5], road: [8, 8], slow: [7.2, 7], late: [7.2, 7], line: [1.3, 0.35] } as const;
const PAINTS = { slow: 'sign', late: 'late' } as const;

export function createRoute(ground: Record<string, IUniform>): RouteLayer {
  const group = new Group();
  group.visible = false;
  const empty = new BufferGeometry();
  const layers = {
    edge: strokeMaterial(ground, [{ colour: colours((id) => rgba(PICKED[id].edge)), pixels: 1 }]),
    road: strokeMaterial(ground, [{ colour: colours((id) => rgba(PICKED[id].face)), pixels: 1 }]),
    line: strokeMaterial(ground, [{ colour: colours((id) => rgba(PICKED[id].line)), pixels: 1 }]),
    slow: strokeMaterial(ground, [{ colour: colours(() => rgba(SLOW)), pixels: 1 }]),
    late: strokeMaterial(ground, [{ colour: colours(() => rgba(LATE)), pixels: 1 }]),
  };
  // The paint is the road itself changing colour, with flat ends. The yellow starts right at the sign and fades out as the
  // curve ends. Where it's too late it turns red over a short way, and ends in a round tip where the curve begins, so even
  // a few metres of it show from far off.
  layers.slow.uniforms.uRamp.value.set(2, 0.03, 12);
  layers.late.uniforms.uRamp.value.set(4, 0.12, -1);
  layers.slow.uniforms.uCaps.value = 0;
  // This road is only a few thousand points, so each can afford to look for a hill between it and the eye, as its signs do.
  // Where one stands the whole width fades together, instead of the hillside cutting it lengthwise.
  for (const layer of Object.values(layers)) {
    layer.uniforms.uSight.value = 1;
    layer.depthTest = false;
  }
  const meshes: Record<keyof typeof layers, Mesh> = {
    edge: strokes(empty, layers.edge, 5), road: strokes(empty, layers.road, 6), line: strokes(empty, layers.line, 7), slow: strokes(empty, layers.slow, 8), late: strokes(empty, layers.late, 9),
  };
  group.add(...Object.values(meshes));
  let origin: Point = { x: 0, y: 0 };
  let began = 0;
  let length = 0;
  /** How many curves the paint was laid for. */
  let painted = 0;

  const put = (mesh: Mesh, list: readonly Stroke[]) => {
    if (mesh.geometry !== empty) mesh.geometry.dispose();
    mesh.geometry = strokeGeometry(list, origin.x, origin.y, LONGEST);
  };
  function reachOut(walkers: readonly Walker[]): void {
    if (walkers.length !== painted) return;
    for (const name of ['slow', 'late'] as const) {
      const shape = meshes[name].geometry as Laid;
      const reach = shape.getAttribute('reach');
      if (!reach) continue;
      const all = reach.array as Float32Array;
      walkers.forEach((walker, i) => {
        const [first, count] = shape.userData.ranges[i];
        for (let v = first; v < first + count; v++) all[v * 2] = walker[PAINTS[name]].now;
      });
      reach.needsUpdate = true;
    }
  }

  return {
    group,
    show(roads, now, fresh) {
      group.visible = roads.length > 0;
      if (!roads.length) return;
      origin = toUnits(roads[0].path[0]);
      length = 0;
      const drawn = roads.map((road): Stroke => {
        // Counted from the spot that was picked, so it grows both ways at once.
        const points = road.path.map(toUnits);
        const at = toUnits(road.at);
        const away = (p: Point) => Math.hypot(p.x - at.x, p.y - at.y);
        const nearest = points.reduce((best, p, i) => (away(p) < away(points[best]) ? i : best), 0);
        if (road === fresh) length = points.length * road.line.ds;
        return { points: flatten(points), style: 0, along: points.map((_, i) => (road === fresh ? Math.abs(i - nearest) * road.line.ds : 0)) };
      });
      for (const name of ['edge', 'road', 'line'] as const) put(meshes[name], drawn);
      for (const name of ['slow', 'late'] as const) put(meshes[name], []);
      painted = 0;
      began = fresh ? now : -1e9;
    },
    paint(walkers) {
      // Yellow from the sign on through the curve, so curves close together share one band. Red only on the way in.
      const lay = (through: boolean) => walkers.map(({ spot: { road, curve, stand }, sign: { now } }): Stroke => {
        const far = Math.min(curve.start, Math.max(now, ...Object.values(stand)));
        const end = through ? curve.start - curve.end : 0;
        const line = road.places(stretch(road, curve.forward, curve.start - far, curve.start - end)).map(toUnits);
        return { points: flatten(line), style: 0, along: line.map((_, i) => far - (far - end) * (i / Math.max(1, line.length - 1))), reaches: true, end };
      });
      painted = walkers.length;
      put(meshes.slow, lay(true));
      put(meshes.late, lay(false));
      reachOut(walkers);
    },
    update(eye, now, ratio, walkers, walking) {
      if (!group.visible) return false;
      if (walking) reachOut(walkers);
      const wider = Math.max(0.72, Math.min(1.5, 2 ** ((eye.zoom - 13.4) * 0.24)));
      const grown = ((now - began) / 1000) * GROW;
      for (const name of ['edge', 'road', 'line', 'slow', 'late'] as const) {
        const u = layers[name].uniforms;
        (u.uFrom.value as Vector3).set((origin.x - eye.pose.x) * eye.unit, (origin.y - eye.pose.y) * eye.unit, eye.unit);
        u.uScreen.value.set(eye.width * ratio, eye.height * ratio);
        u.uNear.value = eye.camera.near * 1.05;
        // Up close the ground mesh is coarse, so roads need to float a little higher over it.
        u.uBias.value = eye.zoom > 15 ? 0.93 : 0.985;
        u.uGrow.value = grown;
        (u.uEye.value as Vector3).copy(eye.camera.position);
        const [pixels, metres] = WIDTHS[name];
        u.uWidths.value[0] = pixels * wider * ratio;
        u.uMetres.value[0] = metres;
      }
      return grown < length;
    },
  };
}
