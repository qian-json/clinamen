/** The roads that matter, drawn like roads: ploughed black with a yellow line, and yellow where ice wants you slow. */
import { Group, InstancedBufferGeometry, type IUniform, type Mesh, type Vector3 } from 'three';
import { toUnits, type Point } from '../../../core/road/geo';
import { stretch, type Meeting, type WholeRoad } from '../route/wholeRoad';
import type { Eye } from './eye';
import { flatten, rgba, strokeGeometry, strokeMaterial, strokes, type Stroke } from './lines';

const LONGEST = 60;
/** How fast the picked road draws itself outward from your finger, in metres a second. */
const PLOUGH = 5200;

export interface RouteLayer {
  readonly group: Group;
  show(roads: readonly WholeRoad[], now: number, grow: boolean): void;
  /** Marks the curves that don't hold. With `bands`, the road before each one where braking has to happen. */
  mark(list: readonly Meeting[], bands: boolean): void;
  update(eye: Eye, now: number, ratio: number): boolean;
  /** 0 is gone, 1 is all there. */
  fade(strength: number): void;
}

export function createRoute(ground: Record<string, IUniform>): RouteLayer {
  const group = new Group();
  group.visible = false;
  const empty = new InstancedBufferGeometry();
  empty.instanceCount = 0;
  const layers = {
    edge: strokeMaterial(ground, [{ colour: rgba('#ffffff'), pixels: 15, metres: 11 }]),
    road: strokeMaterial(ground, [{ colour: rgba('#14181d'), pixels: 9.5, metres: 8 }]),
    marks: strokeMaterial(ground, [{ colour: rgba('#ffc400'), pixels: 7.5, metres: 7 }, { colour: rgba('#14181d'), pixels: 9.5, metres: 8 }]),
    line: strokeMaterial(ground, [{ colour: rgba('#ffc400'), pixels: 1.5, metres: 0.35 }]),
  };
  const widths = { edge: [15, 11], road: [9.5, 8], marks: [7, 7], line: [1.5, 0.35] } as const;
  const meshes: Record<keyof typeof layers, Mesh> = {
    edge: strokes(empty, layers.edge, 5), road: strokes(empty, layers.road, 6), line: strokes(empty, layers.line, 7), marks: strokes(empty, layers.marks, 8),
  };
  group.add(meshes.edge, meshes.road, meshes.line, meshes.marks);
  let origin: Point = { x: 0, y: 0 };
  let began = 0;
  let length = 0;

  const put = (mesh: Mesh, list: readonly Stroke[]) => {
    if (mesh.geometry !== empty) mesh.geometry.dispose();
    mesh.geometry = strokeGeometry(list, origin.x, origin.y, LONGEST);
  };

  return {
    group,
    show(roads, now, grow) {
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
        length = Math.max(length, points.length * road.line.ds);
        return { points: flatten(keep.map((i) => points[i])), style: 0, along: keep.map((i) => Math.abs(i - nearest) * road.line.ds) };
      });
      for (const name of ['edge', 'road', 'line'] as const) put(meshes[name], drawn);
      put(meshes.marks, []);
      began = grow ? now : -1e9;
    },
    mark(list, bands) {
      put(meshes.marks, list.filter(({ need }) => need > 0).map(({ road, curve, need }) => {
        const points = bands ? road.places(stretch(road, curve.forward, curve.start - need, curve.start)) : curve.path;
        return { points: flatten(thin(points.map(toUnits))), style: 0 };
      }));
    },
    fade(strength) {
      for (const layer of Object.values(layers)) layer.uniforms.uAlpha.value = strength;
    },
    update(eye, now, ratio) {
      if (!group.visible) return false;
      const wider = Math.max(0.72, Math.min(1.5, 2 ** ((eye.zoom - 13.4) * 0.24)));
      const grown = ((now - began) / 1000) * PLOUGH;
      for (const name of ['edge', 'road', 'line', 'marks'] as const) {
        const u = layers[name].uniforms;
        (u.uFrom.value as Vector3).set((origin.x - eye.pose.x) * eye.unit, (origin.y - eye.pose.y) * eye.unit, eye.unit);
        u.uScreen.value.set(eye.width * ratio, eye.height * ratio);
        u.uNear.value = eye.camera.near * 1.05;
        // Up close the ground mesh is coarse, so roads need to float a little higher over it.
        u.uBias.value = eye.zoom > 15 ? 0.93 : 0.985;
        u.uGrow.value = grown;
        const [pixels, metres] = widths[name];
        for (let i = 0; i < 2; i++) {
          u.uWidths.value[i] = pixels * wider * ratio;
          u.uMetres.value[i] = metres;
        }
      }
      return grown < length;
    },
  };
}

const thin = (points: readonly Point[]) => points.filter((_, i) => i % 3 === 0 || i === points.length - 1);
