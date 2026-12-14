/**
 * Roads on the map, drawn by the graphics chip: every piece is a round-ended stroke with a width in
 * screen pixels, laid on the ground. Moving, tilting and zooming cost nothing, and edges stay sharp.
 */
import { BufferAttribute, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, RawShaderMaterial, Sphere, Vector2, Vector3, type IUniform } from 'three';
import { TILE_UNITS, type Point } from '../../core/road/geo';
import { ROAD_KINDS, type MapTile } from '../../core/road/tiles';
import { heightGlsl } from './landShader';
import { changeGlsl } from './seasons';
import { SURFACES, type SurfaceId } from '../../core/sim/surfaces';

/** Colours and widths a set of strokes can use, picked by a number stored with each piece. */
const STYLES = 10;

const vertexShader = /* glsl */ `
  precision highp float;
  precision highp int;
  in vec2 position;
  in vec4 ends;
  in vec3 style;
  /** For a stretch that comes and goes: how far back it reaches right now, in metres. */
  in float reach;
  uniform mat4 projectionMatrix, viewMatrix;
  ${heightGlsl}
  /** Where these points are counted from, in metres from the spot looked at, and metres per unit. */
  uniform vec3 uFrom;
  uniform vec2 uScreen;
  uniform float uNear, uBias;
  uniform float uWidths[${STYLES}], uMetres[${STYLES}], uRaise, uDistance;
  out vec2 vAt;
  out vec3 vShape;
  out float vAlong;
  out float vFar;
  flat out float vReach;
  flat out int vStyle;

  vec4 ground(vec2 p) {
    vec2 m = uFrom.xy + p * uFrom.z;
    return viewMatrix * vec4(m.x, groundHeight(m) + uRaise, m.y, 1.0);
  }

  void main() {
    int kind = int(style.x + 0.5);
    vStyle = kind;
    vReach = reach;
    vec4 a = ground(ends.xy), b = ground(ends.zw);
    float front = -uNear;
    if (uWidths[kind] <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    // Pull a piece that starts behind the eye up to just in front of it.
    vec4 a0 = a, b0 = b;
    if (a.z > front && b.z > front) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    if (a.z > front) a0 = mix(b, a, (front - b.z) / (a.z - b.z));
    if (b.z > front) b0 = mix(a, b, (front - a.z) / (b.z - a.z));
    // A road has a width in pixels from afar and its real width up close.
    float perMetre = projectionMatrix[1][1] * uScreen.y * 0.5;
    float wa = max(uWidths[kind], uMetres[kind] * perMetre / -a0.z) * 0.5;
    float wb = max(uWidths[kind], uMetres[kind] * perMetre / -b0.z) * 0.5;
    vec4 ca = projectionMatrix * a0, cb = projectionMatrix * b0;
    vec2 pa = ca.xy / ca.w * uScreen * 0.5, pb = cb.xy / cb.w * uScreen * 0.5;
    vec2 d = pb - pa;
    float len = length(d);
    d = len > 1e-4 ? d / len : vec2(1.0, 0.0);
    vec2 side = vec2(-d.y, d.x);
    float w = mix(wa, wb, position.x) + 1.0;
    vec2 p = mix(pa, pb, position.x) + d * (position.x * 2.0 - 1.0) * w + side * position.y * w;
    vAt = vec2(dot(p - pa, d), dot(p - pa, side));
    vShape = vec3(len, wa, wb);
    vAlong = mix(style.y, style.z, clamp(vAt.x / max(len, 1e-4), 0.0, 1.0));
    vFar = length(uFrom.xy + mix(ends.xy, ends.zw, position.x) * uFrom.z) / uDistance;
    // Lift it a little toward the eye, so the ground it lies on doesn't cut through.
    vec4 c = mix(a0, b0, position.x);
    float z = c.z * uBias;
    float depth = (projectionMatrix[2][2] * z + projectionMatrix[3][2]) / -z;
    gl_Position = vec4(p / (uScreen * 0.5), depth, 1.0);
  }`;

const fragmentShader = /* glsl */ `
  precision highp float;
  ${changeGlsl}
  /** Every style in every season, in the order of the dial. */
  uniform vec4 uColours[${STYLES * SURFACES.length}];
  uniform float uAlpha, uGrow;
  in vec2 vAt;
  in float vAlong, vFar;
  flat in float vReach;
  in vec3 vShape;
  flat in int vStyle;
  out vec4 result;
  void main() {
    if (vAlong > uGrow) discard;
    float t = clamp(vAt.x, 0.0, vShape.x);
    float w = mix(vShape.y, vShape.z, vShape.x > 0.0 ? t / vShape.x : 0.0);
    float away = length(vAt - vec2(t, 0.0));
    float inside = clamp(w - away + 0.5, 0.0, 1.0);
    vec4 c = mix(uColours[int(uChange.x) * ${STYLES} + vStyle], uColours[int(uChange.y) * ${STYLES} + vStyle], changeHere());
    float alpha = c.a * inside * uAlpha * min(1.0, w * 2.0) * smoothstep(2.1, 0.8, vFar);
    // A stretch fades in where slowing down begins.
    if (vReach >= 0.0) alpha *= vAlong > vReach ? 0.0 : smoothstep(0.0, 0.3 * vReach + 1.0, vReach - vAlong);
    if (alpha < 0.003) discard;
    result = vec4(c.rgb, alpha);
  }`;

const CORNERS = [0, -1, 1, -1, 1, 1, 0, 1];
const ORDER = [0, 1, 2, 0, 2, 3];

export type Rgba = readonly [number, number, number, number];
export interface Style {
  colour: Record<SurfaceId, Rgba>;
  /** CSS pixels, and the least it may be in real metres when close. */
  pixels: number;
  metres?: number;
}

/** '#14181d' as numbers the shader can use. */
export function rgba(hex: string, alpha = 1): Rgba {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, alpha];
}

/** One colour for each season. */
export const colours = (pick: (id: SurfaceId) => Rgba): Record<SurfaceId, Rgba> =>
  Object.fromEntries(SURFACES.map(({ id }) => [id, pick(id)])) as Record<SurfaceId, Rgba>;

/** A material for strokes. `ground` are the shared numbers that say where the land is. */
export function strokeMaterial(ground: Record<string, IUniform>, styles: readonly Style[], raise = 0): RawShaderMaterial {
  const filled = Array.from({ length: STYLES }, (_, i) => styles[i] ?? styles[0]);
  return new RawShaderMaterial({
    glslVersion: GLSL3, vertexShader, fragmentShader, transparent: true, depthWrite: false,
    uniforms: {
      ...ground,
      uFrom: { value: new Vector3() }, uScreen: { value: new Vector2(1, 1) }, uNear: { value: 1 }, uBias: { value: 0.985 }, uRaise: { value: raise }, uAlpha: { value: 1 }, uGrow: { value: 1e9 },
      uWidths: { value: filled.map((s) => s.pixels) }, uMetres: { value: filled.map((s) => s.metres ?? 0) },
      uColours: { value: SURFACES.flatMap(({ id }) => filled.flatMap((s) => s.colour[id])) },
    },
  });
}

export interface Stroke {
  points: ArrayLike<number>;
  style: number;
  /** How far along each point is, for strokes that grow. Left out, the whole stroke shows. */
  along?: ArrayLike<number>;
  /** True for one that comes and goes. Its reach is set later, piece by piece. */
  reaches?: boolean;
}

/** Straight pieces longer than `longest` are cut up, so they follow the ground. */
export function strokeGeometry(strokes: readonly Stroke[], originX: number, originY: number, longest: number): InstancedBufferGeometry {
  const ends: number[] = [];
  const style: number[] = [];
  const reach: number[] = [];
  for (const { points, style: kind, along, reaches } of strokes) {
    for (let i = 0; i + 3 < points.length; i += 2) {
      const [ax, ay, bx, by] = [points[i] - originX, points[i + 1] - originY, points[i + 2] - originX, points[i + 3] - originY];
      const cuts = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / longest));
      const [sa, sb] = along ? [along[i / 2], along[i / 2 + 1]] : [0, 0];
      for (let k = 0; k < cuts; k++) {
        const [t, u] = [k / cuts, (k + 1) / cuts];
        ends.push(ax + (bx - ax) * t, ay + (by - ay) * t, ax + (bx - ax) * u, ay + (by - ay) * u);
        style.push(kind, sa + (sb - sa) * t, sa + (sb - sa) * u);
        reach.push(reaches ? 0 : -1);
      }
    }
  }
  const shape = new InstancedBufferGeometry();
  shape.setAttribute('position', new BufferAttribute(new Float32Array(CORNERS), 2));
  shape.setIndex(ORDER);
  shape.setAttribute('ends', new InstancedBufferAttribute(new Float32Array(ends), 4));
  shape.setAttribute('style', new InstancedBufferAttribute(new Float32Array(style), 3));
  shape.setAttribute('reach', new InstancedBufferAttribute(new Float32Array(reach), 1));
  shape.instanceCount = style.length / 3;
  // Never culled, so nobody needs to work out how big it is.
  shape.boundingSphere = new Sphere();
  return shape;
}

/** All the roads of one map square. */
export function squareStrokes(tile: MapTile): InstancedBufferGeometry {
  const size = TILE_UNITS * 2 ** (14 - tile.zoom);
  const strokes = tile.roads.map(({ points, kind }) => ({ points, style: ROAD_KINDS.indexOf(kind) }));
  // Small roads first, so big ones lie on top.
  strokes.sort((a, b) => b.style - a.style);
  return strokeGeometry(strokes, tile.column * size, tile.row * size, size / 48);
}

export function strokes(shape: InstancedBufferGeometry, material: RawShaderMaterial, order: number): Mesh {
  const mesh = new Mesh(shape, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  return mesh;
}

export const flatten = (points: readonly Point[]): Float64Array => Float64Array.from(points.flatMap((p) => [p.x, p.y]));
