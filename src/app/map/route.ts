/** The roads that matter, drawn like roads, with yellow paint on the stretch where you'd be slowing down for each curve. */
import { Group, InstancedBufferGeometry, type IUniform, type Mesh, type Vector3 } from 'three';
import { toUnits, type Point } from '../../core/road/geo';
import { stretch, type WholeRoad } from '../route/wholeRoad';
import type { Eye } from './eye';
import { colours, flatten, rgba, strokeGeometry, strokeMaterial, strokes, type Stroke } from './lines';
import { PICKED, SLOW } from './roadColours';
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
const WIDTHS = { edge: [12, 10.5], road: [8, 8], paint: [5.6, 6.4], line: [1.3, 0.35] } as const;

export function createRoute(ground: Record<string, IUniform>): RouteLayer {
  const group = new Group();
  group.visible = false;
  const empty = new InstancedBufferGeometry();
  empty.instanceCount = 0;
  const layers = {
    edge: strokeMaterial(ground, [{ colour: colours((id) => rgba(PICKED[id].edge)), pixels: 1 }]),
    road: strokeMaterial(ground, [{ colour: colours((id) => rgba(PICKED[id].face)), pixels: 1 }]),
    line: strokeMaterial(ground, [{ colour: colours((id) => rgba(PICKED[id].line)), pixels: 1 }]),
    paint: strokeMaterial(ground, [{ colour: colours(() => rgba(SLOW)), pixels: 1 }]),
  };
  const meshes: Record<keyof typeof layers, Mesh> = {
    edge: strokes(empty, layers.edge, 5), road: strokes(empty, layers.road, 6), line: strokes(empty, layers.line, 7), paint: strokes(empty, layers.paint, 8),
  };
  group.add(meshes.edge, meshes.road, meshes.line, meshes.paint);
  let origin: Point = { x: 0, y: 0 };
  let began = 0;
  let length = 0;
  /** How many pieces of paint each curve has. */
  let pieces: number[] = [];

  const put = (mesh: Mesh, list: readonly Stroke[]) => {
    if (mesh.geometry !== empty) mesh.geometry.dispose();
    mesh.geometry = strokeGeometry(list, origin.x, origin.y, LONGEST);
  };
  function reachOut(walkers: readonly Walker[]): void {
    const reach = meshes.paint.geometry.getAttribute('reach');
    if (!reach || walkers.length !== pieces.length) return;
    let at = 0;
    walkers.forEach(({ now }, i) => {
      for (let k = 0; k < pieces[i]; k++) reach.setX(at++, now);
    });
    reach.needsUpdate = true;
  }

  return {
    group,
    show(roads, now, fresh) {
      group.visible = roads.length > 0;
      if (!roads.length) return;
      origin = toUnits(roads[0].path[0]);
      length = 0;
      const drawn = roads.map((road): Stroke => {
        // Counted from the spot that was picked, so it grows both ways at once. Every few points is plenty.
        const points = road.path.map(toUnits);
        const at = toUnits(road.at);
        const away = (p: Point) => Math.hypot(p.x - at.x, p.y - at.y);
        const nearest = points.reduce((best, p, i) => (away(p) < away(points[best]) ? i : best), 0);
        const keep = points.map((_, i) => i).filter((i) => i % 4 === 0 || i === points.length - 1);
        if (road === fresh) length = points.length * road.line.ds;
        return { points: flatten(keep.map((i) => points[i])), style: 0, along: keep.map((i) => (road === fresh ? Math.abs(i - nearest) * road.line.ds : 0)) };
      });
      for (const name of ['edge', 'road', 'line'] as const) put(meshes[name], drawn);
      put(meshes.paint, []);
      pieces = [];
      began = fresh ? now : -1e9;
    },
    paint(walkers) {
      const drawn = walkers.map(({ spot: { road, curve, back }, now }): Stroke => {
        const far = Math.min(curve.start, Math.max(now, ...Object.values(back)));
        const line = road.places(stretch(road, curve.forward, curve.start - far, curve.start)).map(toUnits);
        const keep = line.map((_, i) => i).filter((i) => i % 5 === 0 || i === line.length - 1);
        return { points: flatten(keep.map((i) => line[i])), style: 0, along: keep.map((i) => far * (1 - i / Math.max(1, line.length - 1))), reaches: true };
      });
      pieces = drawn.map(({ points }) => Math.max(0, points.length / 2 - 1));
      put(meshes.paint, drawn);
      reachOut(walkers);
    },
    update(eye, now, ratio, walkers, walking) {
      if (!group.visible) return false;
      if (walking) reachOut(walkers);
      const wider = Math.max(0.72, Math.min(1.5, 2 ** ((eye.zoom - 13.4) * 0.24)));
      const grown = ((now - began) / 1000) * GROW;
      for (const name of ['edge', 'road', 'line', 'paint'] as const) {
        const u = layers[name].uniforms;
        (u.uFrom.value as Vector3).set((origin.x - eye.pose.x) * eye.unit, (origin.y - eye.pose.y) * eye.unit, eye.unit);
        u.uScreen.value.set(eye.width * ratio, eye.height * ratio);
        u.uNear.value = eye.camera.near * 1.05;
        // Up close the ground mesh is coarse, so roads need to float a little higher over it.
        u.uBias.value = eye.zoom > 15 ? 0.93 : 0.985;
        u.uGrow.value = grown;
        const [pixels, metres] = WIDTHS[name];
        u.uWidths.value[0] = pixels * wider * ratio;
        u.uMetres.value[0] = metres;
      }
      return grown < length;
    },
  };
}
