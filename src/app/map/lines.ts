/**
 * Roads on the map, drawn by the graphics chip: every road is one smooth ribbon with a width in screen pixels, joined at
 * its corners and round at its ends, laid on the ground. Moving, tilting and zooming cost nothing, and edges stay sharp.
 */
import { BufferAttribute, BufferGeometry, DoubleSide, GLSL3, Mesh, RawShaderMaterial, Sphere, Vector2, Vector3, type IUniform } from 'three';
import { TILE_UNITS, type Point } from '../../core/road/geo';
import { ROAD_KINDS, type MapTile } from '../../core/road/tiles';
import { heightGlsl } from './landShader';
import { changeGlsl } from './seasons';
import { SURFACES, type SurfaceId } from '../../core/sim/surfaces';
import { joined, ribbon, rounded, thinned, type RibbonLine } from './ribbon';

/** Colours and widths a set of strokes can use, picked by a number stored with each piece. */
const STYLES = 10;

const vertexShader = /* glsl */ `
  precision highp float;
  precision highp int;
  /** This point of the line, the one before and the one after. At an end the missing one is this point again. */
  in vec2 here, before, after;
  /** Which side (-1 or 1), past which end (-1, 0 or 1), the style, and how far along in metres. */
  in vec4 shape;
  /** For a stretch that comes and goes: how far back it reaches right now, and where it ends, in metres along. */
  in vec2 reach;
  uniform mat4 projectionMatrix, viewMatrix;
  ${heightGlsl}
  /** Where these points are counted from, in metres from the spot looked at, and metres per unit. */
  uniform vec3 uFrom;
  uniform vec2 uScreen;
  uniform float uNear, uBias;
  uniform float uWidths[${STYLES}], uMetres[${STYLES}], uRaise, uDistance;
  /** 1 for round ends, 0 for flat ones. */
  uniform float uCaps;
  /**
   * 1 to look along the way to the eye for a hill in between, the way the signs do, and fade where one is. 0 leaves that to
   * the depth of the land, which costs nothing.
   */
  uniform float uSight;
  /** Where the eye is, in metres from the spot looked at, up being up. */
  uniform vec3 uEye;
  /** Across, in pixels from the middle. Past an end, in pixels beyond it. Half the width in pixels. Metres in a pixel. */
  out float vAcross, vPast, vHalf, vMetres, vSeen;
  out float vAlong;
  out float vFar;
  out vec2 vReach;
  flat out int vStyle;

  vec4 ground(vec2 p) {
    vec2 m = uFrom.xy + p * uFrom.z;
    return viewMatrix * vec4(m.x, groundHeight(m) + uRaise, m.y, 1.0);
  }
  /** 1 where nothing stands between this spot and the eye. A little of a hill is let through, as for the signs. */
  float seen(vec2 m, float height) {
    vec3 to = uEye - vec3(m.x, height, m.y);
    float far = length(to), most = 0.0;
    for (float t = 0.012; t < 0.6; t *= 1.22) {
      vec3 p = vec3(m.x, height, m.y) + to * t;
      most = max(most, groundHeight(p.xz) - p.y);
    }
    float room = far * 0.004 + 6.0;
    return 1.0 - smoothstep(room, room * 2.0, most);
  }
  vec2 onScreen(vec4 v) {
    vec4 c = projectionMatrix * v;
    return c.xy / c.w * uScreen * 0.5;
  }

  void main() {
    int kind = int(shape.z + 0.5);
    vStyle = kind;
    vReach = reach;
    vAlong = shape.w;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    if (uWidths[kind] <= 0.0) return;
    bool hasBefore = before != here, hasAfter = after != here;
    vec4 c = ground(here);
    vec4 a = hasBefore ? ground(before) : c, b = hasAfter ? ground(after) : c;
    float front = -uNear;
    // A point behind the eye moves along the line to just in front of it, and the line ends there.
    if (c.z > front) {
      if (hasAfter && b.z <= front) { c = mix(b, c, (front - b.z) / (c.z - b.z)); hasBefore = false; }
      else if (hasBefore && a.z <= front) { c = mix(a, c, (front - a.z) / (c.z - a.z)); hasAfter = false; }
      else return;
    }
    if (hasBefore && a.z > front) a = mix(c, a, (front - c.z) / (a.z - c.z));
    if (hasAfter && b.z > front) b = mix(c, b, (front - c.z) / (b.z - c.z));
    vec2 pc = onScreen(c), pa = onScreen(a), pb = onScreen(b);
    vec2 d1 = pc - pa, d2 = pb - pc;
    hasBefore = hasBefore && dot(d1, d1) > 1e-8;
    hasAfter = hasAfter && dot(d2, d2) > 1e-8;
    if (!hasBefore && !hasAfter) return;
    d1 = hasBefore ? normalize(d1) : normalize(d2);
    d2 = hasAfter ? normalize(d2) : d1;
    vec2 d = d1 + d2;
    d = dot(d, d) > 1e-6 ? normalize(d) : d1;
    vec2 side = vec2(-d.y, d.x);
    // A road has a width in pixels from afar and its real width up close.
    float perMetre = projectionMatrix[1][1] * uScreen.y * 0.5;
    float half_ = max(uWidths[kind], uMetres[kind] * perMetre / -c.z) * 0.5;
    float out_ = half_ + 1.0;
    // The corner of a join reaches out far enough to keep the width the same on both pieces, up to a limit.
    float miter = 1.0 / max(dot(side, vec2(-d1.y, d1.x)), 0.5);
    float past = shape.y * uCaps;
    vec2 p = pc + side * shape.x * out_ * miter + d * past * out_;
    vAcross = shape.x * out_;
    vPast = abs(past) * out_;
    vHalf = half_;
    vMetres = -c.z / perMetre;
    vec2 m = uFrom.xy + here * uFrom.z;
    vSeen = uSight > 0.5 ? seen(m, groundHeight(m) + uRaise) : 1.0;
    vFar = length(m) / uDistance;
    // Lift it toward the eye by a little, and by half its drawn width, so a hillside it lies across doesn't cut it.
    float z = min(c.z * uBias + half_ * -c.z / perMetre, front);
    float depth = (projectionMatrix[2][2] * z + projectionMatrix[3][2]) / -z;
    gl_Position = vec4(p / (uScreen * 0.5), depth, 1.0);
  }`;

const fragmentShader = /* glsl */ `
  precision highp float;
  ${changeGlsl}
  /** Every style in every season, in the order of the dial. */
  uniform vec4 uColours[${STYLES * SURFACES.length}];
  uniform float uAlpha, uGrow;
  /**
   * For a stretch that comes and goes: metres over which it fades in, the share of its length added to that, and metres
   * over which it fades out at its end, or less than 0 to end without fading.
   */
  uniform vec3 uRamp;
  in float vAcross, vPast, vHalf, vMetres, vSeen;
  in float vAlong, vFar;
  in vec2 vReach;
  flat in int vStyle;
  out vec4 result;
  void main() {
    if (vAlong > uGrow) discard;
    float away = length(vec2(vPast, vAcross));
    float inside = clamp(vHalf - away + 0.5, 0.0, 1.0);
    vec4 c = mix(uColours[int(uChange.x) * ${STYLES} + vStyle], uColours[int(uChange.y) * ${STYLES} + vStyle], changeHere());
    float alpha = c.a * inside * uAlpha * min(1.0, vHalf * 2.0) * smoothstep(2.1, 0.8, vFar) * vSeen;
    if (vReach.x >= 0.0) {
      // It fades in and out over a few metres, never less than a few pixels, and isn't there at all where nothing is needed.
      float ramp = max(uRamp.x + uRamp.y * vReach.x, 3.0 * vMetres);
      alpha *= vAlong > vReach.x ? 0.0 : smoothstep(0.0, ramp, vReach.x - vAlong);
      if (uRamp.z >= 0.0) alpha *= smoothstep(vReach.y, vReach.y + max(uRamp.z, 2.0 * vMetres), vAlong);
      alpha *= smoothstep(0.0, 1.0, vReach.x);
    }
    if (alpha < 0.003) discard;
    result = vec4(c.rgb, alpha);
  }`;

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
    glslVersion: GLSL3, vertexShader, fragmentShader, transparent: true, depthWrite: false, side: DoubleSide,
    uniforms: {
      ...ground,
      uFrom: { value: new Vector3() }, uScreen: { value: new Vector2(1, 1) }, uNear: { value: 1 }, uBias: { value: 0.985 }, uRaise: { value: raise }, uAlpha: { value: 1 }, uGrow: { value: 1e9 }, uRamp: { value: new Vector3(1, 0.3, 1) }, uCaps: { value: 1 }, uSight: { value: 0 }, uEye: { value: new Vector3() },
      uWidths: { value: filled.map((s) => s.pixels) }, uMetres: { value: filled.map((s) => s.metres ?? 0) },
      uColours: { value: SURFACES.flatMap(({ id }) => filled.flatMap((s) => s.colour[id])) },
    },
  });
}

export interface Stroke extends RibbonLine {
  /** True for a line of straight pieces between corners, to be bent smooth before it's drawn. */
  round?: boolean;
}

/** What a set of strokes was laid as: the first vertex and number of vertices of each, and where its triangles start. */
export type Laid = BufferGeometry & { userData: { ranges: [number, number][]; starts: number[] } };

/**
 * Strokes as one ribbon each. A line of straight pieces is bent smooth first; a finely spaced one keeps only the points it
 * needs. Either way no piece is longer than `longest`, so it follows the ground.
 */
export function strokeGeometry(strokes: readonly Stroke[], originX: number, originY: number, longest: number): Laid {
  const lines = strokes.map((stroke): RibbonLine => {
    if (stroke.round) return { ...stroke, points: rounded(stroke.points, longest) };
    const keep = thinned(stroke.points, longest);
    const { points, along } = stroke;
    return { ...stroke, points: keep.flatMap((i) => [points[i * 2], points[i * 2 + 1]]), along: along && keep.map((i) => along[i]) };
  });
  const laid = ribbon(lines, originX, originY);
  const shape = new BufferGeometry() as Laid;
  shape.setAttribute('here', new BufferAttribute(laid.point, 2));
  shape.setAttribute('before', new BufferAttribute(laid.before, 2));
  shape.setAttribute('after', new BufferAttribute(laid.after, 2));
  shape.setAttribute('shape', new BufferAttribute(laid.shape, 4));
  shape.setAttribute('reach', new BufferAttribute(laid.reach, 2));
  shape.setIndex(new BufferAttribute(laid.index, 1));
  shape.userData.ranges = laid.ranges;
  shape.userData.starts = laid.starts;
  // Never culled, so nobody needs to work out how big it is.
  shape.boundingSphere = new Sphere();
  return shape;
}

/** Secondary roads and bigger. */
const BIG = ROAD_KINDS.indexOf('secondary');

/**
 * All the roads of one map square, smallest first so big ones lie on top. `small` and `big` are the same ribbons cut in
 * two, so the faces of big roads can be drawn after the small ones of every square, not just their own.
 */
export function squareStrokes(tile: MapTile): { all: Laid; small: BufferGeometry; big: BufferGeometry } {
  const size = TILE_UNITS * 2 ** (14 - tile.zoom);
  const [left, top] = [tile.column * size, tile.row * size];
  // Where the square cut a road off, the next square carries on with it: those ends are flat, so the two meet without a seam.
  const onEdge = (x: number, y: number) => x === left || x === left + size || y === top || y === top + size;
  const strokes = joined(tile.roads.map(({ points, kind }) => ({ points, style: ROAD_KINDS.indexOf(kind) }))).map(({ points, style }): Stroke => {
    const n = points.length;
    return { points, style, round: true, flat: [onEdge(points[0], points[1]), onEdge(points[n - 2], points[n - 1])] };
  });
  strokes.sort((a, b) => b.style - a.style);
  const all = strokeGeometry(strokes, left, top, size / 48);
  const first = strokes.findIndex(({ style }) => style <= BIG);
  const cut = first < 0 ? all.index!.count : all.userData.starts[first];
  const part = (start: number, count: number) => {
    const shape = new BufferGeometry();
    for (const [name, attribute] of Object.entries(all.attributes)) shape.setAttribute(name, attribute);
    shape.setIndex(all.index);
    shape.setDrawRange(start, count);
    shape.boundingSphere = all.boundingSphere;
    return shape;
  };
  return { all, small: part(0, cut), big: part(cut, all.index!.count - cut) };
}

export function strokes(shape: BufferGeometry, material: RawShaderMaterial, order: number): Mesh {
  const mesh = new Mesh(shape, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  return mesh;
}

export const flatten = (points: readonly Point[]): Float64Array => Float64Array.from(points.flatMap((p) => [p.x, p.y]));
