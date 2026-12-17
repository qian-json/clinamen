/**
 * Two small pictures from straight above, redrawn by the graphics chip whenever the land zooms. One holds how far
 * every spot on the block is along and across the road. The other holds how far it is from the nearest side
 * street. The ground reads both, so zooming costs next to nothing and no shape is ever rebuilt.
 */
import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, FloatType, HalfFloatType, LinearFilter, Mesh, OrthographicCamera, RGFormat, ShaderMaterial, Vector2,
  Vector3, Vector4, WebGLRenderTarget, type IUniform, type Object3D, type WebGLRenderer,
} from 'three';
import type { SideStreet } from './streets';
import type { Cut } from './cut';
import type { Block, View } from './view';

/** Room around the block, so its very edge can still look at its neighbours. */
const MARGIN = 2;
/** Far enough to reach every corner from the outside of a bend, in board units. */
const REACH = 170;
const ACROSS = [-1, -0.2, -0.05, 0, 0.05, 0.2, 1];
/** Streets are only looked at this far from their middle, in board units. Farther out they change nothing. */
const STREET = 13;
/** What spots near no street are given. */
const NONE = 1e3;
/** Pieces of street that bend less than this are drawn as one. Radians. */
const STRAIGHT = 0.04;
const keepColour = new Color();

export interface Field {
  uniforms: Record<string, IUniform>;
  setBlock(block: Block, cut: Cut): void;
  setStreets(streets: readonly SideStreet[]): void;
  setView(view: View): void;
  /** Draw whatever changed. True when something did. */
  update(renderer: WebGLRenderer): boolean;
  /** Makes both shaders without holding up the page. The streets one is otherwise first made when a town's streets come in, in the middle of a picture. */
  warm(renderer: WebGLRenderer): Promise<unknown>;
  dispose(): void;
}

export function makeField(renderer: WebGLRenderer): Field {
  const exact = renderer.extensions.has('OES_texture_float_linear') && renderer.extensions.has('EXT_color_buffer_float');
  const target = (size: number) => new WebGLRenderTarget(size, size, { type: exact ? FloatType : HalfFloatType, format: RGFormat, minFilter: LinearFilter, magFilter: LinearFilter });
  const [road, lanes] = [target(1024), target(768)];
  const above = new OrthographicCamera(-1, 1, 1, -1, -1, 1);
  const uniforms = {
    uField: { value: road.texture },
    uStreets: { value: lanes.texture },
    /** Width and depth of the block. */
    uBlock: { value: new Vector2(1, 1) },
    /** Zoom, lane scale, and where the curve starts. */
    uView: { value: new Vector4(1, 1, 0, 0) },
    uGrain: { value: new Vector3(1, 0.5, 0) },
    uOther: { value: 1 },
    uHills: { value: 0 },
  };

  const shared = { uView: uniforms.uView };
  const roadMesh = new Mesh(new BufferGeometry(), new ShaderMaterial({
    side: DoubleSide, uniforms: shared,
    vertexShader: /* glsl */ `attribute vec4 place; attribute vec2 along; uniform vec4 uView; varying vec2 vRoad;
      void main() {
        float n = along.x * ${REACH.toFixed(1)} / uView.x;
        // The strip stops short of the middle of the bend, where it would fold over itself.
        if (n * place.w > 0.96) n = 0.96 / place.w;
        vRoad = vec2(n, along.y);
        vec2 spot = place.xy + n * vec2(-sin(place.z), cos(place.z));
        gl_Position = projectionMatrix * vec4(spot * uView.x + uView.zw, 0.0, 1.0);
      }`,
    // Where two parts of the road both claim a spot, the nearer one wins.
    fragmentShader: /* glsl */ `varying vec2 vRoad; uniform vec4 uView;
      void main() { gl_FragDepth = min(1.0, abs(vRoad.x) * uView.x / ${(REACH * 1.2).toFixed(1)}); gl_FragColor = vec4(vRoad, 0.0, 1.0); }`,
  }));
  const streetMesh = new Mesh(new BufferGeometry(), new ShaderMaterial({
    side: DoubleSide, uniforms: shared,
    // A box around each piece, with room for a round end. Every spot in it works out how far it is from the piece.
    vertexShader: /* glsl */ `attribute vec4 place; attribute vec4 edge; uniform vec4 uView; varying vec2 vAt; varying vec4 vStreet;
      void main() {
        vec2 a = place.xy * uView.x, b = place.zw * uView.x, way = normalize(b - a);
        vec2 spot = (edge.x < 0.0 ? a : b) + (way * edge.x + vec2(-way.y, way.x) * edge.y) * ${STREET.toFixed(1)};
        vAt = vec2(dot(spot - a, way), dot(spot - a, vec2(-way.y, way.x)));
        vStreet = vec4(length(b - a), edge.zw, uView.x);
        gl_Position = projectionMatrix * vec4(spot + uView.zw, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `varying vec2 vAt; varying vec4 vStreet;
      void main() {
        float on = clamp(vAt.x, 0.0, vStreet.x);
        float far = length(vec2(vAt.x - on, vAt.y));
        if (far > ${STREET.toFixed(1)}) discard;
        gl_FragDepth = far / ${(STREET * 1.1).toFixed(1)};
        gl_FragColor = vec4(far / vStreet.w, mix(vStreet.y, vStreet.z, on / max(vStreet.x, 1e-3)), 0.0, 1.0);
      }`,
  }));
  for (const mesh of [roadMesh, streetMesh]) mesh.frustumCulled = false;

  /** What spots no part of the road claims are given: far off, on the inside of the bend. */
  let nowhere = NONE;
  let [stale, streets] = [true, 0];
  let [own, frame]: [Cut | null, Block | null] = [null, null];
  /** The points of the road that were used, in order. */
  let rows: number[] = [];

  /** The road is drawn from where it comes onto the block to where it leaves. Where it would come back, it's another curve's story. */
  function trim({ zoom, x, y }: View): void {
    if (!own || !frame) return;
    const { road: r } = own;
    const [w, d] = [frame.width / 2 + 14, frame.depth / 2 + 14];
    const off = (i: number) => Math.abs(r.x[i] * zoom + x) > w || Math.abs(r.y[i] * zoom + y) > d;
    const middle = rows.findIndex((i) => i * r.ds >= r.curve.start);
    let [first, last] = [middle, middle];
    while (first > 0 && !off(rows[first])) first--;
    while (last < rows.length - 1 && !off(rows[last])) last++;
    const row = (ACROSS.length - 1) * 6;
    roadMesh.geometry.setDrawRange(first * row, (last - first) * row);
  }

  function draw(gl: WebGLRenderer, mesh: Object3D, into: WebGLRenderTarget, empty: number): void {
    gl.getClearColor(keepColour);
    const alpha = gl.getClearAlpha();
    gl.setRenderTarget(into);
    gl.clear();
    const chip = gl.getContext() as WebGL2RenderingContext;
    chip.clearBufferfv(chip.COLOR, 0, [empty, 0, 0, 1]);
    gl.autoClear = false;
    gl.render(mesh, above);
    gl.autoClear = true;
    gl.setRenderTarget(null);
    gl.setClearColor(keepColour, alpha);
  }

  return {
    uniforms,
    setBlock(block, cut) {
      [own, frame] = [cut, block];
      const [{ width, depth }, { road: r, left, other }] = [block, cut];
      uniforms.uOther.value = other;
      uniforms.uBlock.value.set(width, depth);
      Object.assign(above, { left: -width / 2 - MARGIN, right: width / 2 + MARGIN, bottom: -depth / 2 - MARGIN, top: depth / 2 + MARGIN });
      above.updateProjectionMatrix();
      nowhere = left ? NONE : -NONE;
      // Straight road needs few points, a bend needs all of them.
      rows = [];
      for (let i = 0, last = -99; i < r.n; i++) {
        if (i - last < 24 && Math.abs(r.kappa[i]) < 1e-5 && i < r.n - 1) continue;
        rows.push(i);
        last = i;
      }
      const place = new Float32Array(rows.length * ACROSS.length * 4);
      const along = new Float32Array(rows.length * ACROSS.length * 2);
      const index: number[] = [];
      rows.forEach((k, i) => ACROSS.forEach((n, j) => {
        const v = i * ACROSS.length + j;
        place.set([r.x[k], r.y[k], r.psi[k], r.kappa[k]], v * 4);
        along.set([n, k * r.ds - r.curve.start], v * 2);
        if (i && j) index.push(v - ACROSS.length - 1, v - ACROSS.length, v - 1, v - 1, v - ACROSS.length, v);
      }));
      fill(roadMesh, { place: [place, 4], along: [along, 2] }, index);
      stale = true;
    },
    setStreets(list) {
      const place: number[] = [];
      const edge: number[] = [];
      const index: number[] = [];
      for (const { line } of list) {
        for (const [a, b] of piecesOf(rounded(line))) {
          const v = place.length / 4;
          for (const [along, side] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
            place.push(a.x, a.y, b.x, b.y);
            edge.push(along, side, a.half, b.half);
          }
          index.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
        }
      }
      streets = index.length;
      fill(streetMesh, { place: [new Float32Array(place), 4], edge: [new Float32Array(edge), 4] }, index);
      stale = true;
    },
    setView(view) {
      const { zoom, lane, x, y, grain, hills } = view;
      uniforms.uHills.value = hills;
      const { value } = uniforms.uView;
      if (value.x === zoom && value.z === x && value.w === y && !stale) return;
      value.set(zoom, lane, x, y);
      uniforms.uGrain.value.set(grain.near, grain.far, grain.part);
      trim(view);
      stale = true;
    },
    update(gl) {
      if (!stale) return false;
      stale = false;
      draw(gl, roadMesh, road, nowhere);
      streetMesh.visible = streets > 0;
      draw(gl, streetMesh, lanes, NONE);
      return true;
    },
    warm(gl) {
      gl.setRenderTarget(road);
      const made = [roadMesh, streetMesh].map((mesh) => gl.compileAsync(mesh, above));
      gl.setRenderTarget(null);
      return Promise.all(made);
    },
    dispose() {
      for (const mesh of [roadMesh, streetMesh]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      road.dispose();
      lanes.dispose();
    },
  };
}

type Point = SideStreet['line'][number];

/** Corners of a street are rounded off over up to this many metres each way, so it never kinks. */
const ROUND = 7;

/** The same street with every corner rounded off along a curve that starts and ends going the way the street does. */
function rounded(line: readonly Point[]): Point[] {
  if (line.length < 3) return [...line];
  const out: Point[] = [line[0]];
  const at = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, half: a.half + (b.half - a.half) * t });
  for (let i = 1; i < line.length - 1; i++) {
    const [a, p, b] = [line[i - 1], line[i], line[i + 1]];
    const [ta, tb] = [Math.hypot(a.x - p.x, a.y - p.y), Math.hypot(b.x - p.x, b.y - p.y)];
    if (ta < 1e-3 || tb < 1e-3) continue;
    const d = Math.min(ROUND, ta / 2, tb / 2), from = at(p, a, d / ta), to = at(p, b, d / tb);
    out.push(from);
    const parts = Math.max(2, Math.ceil(d * 1.5));
    for (let k = 1; k < parts; k++) {
      const t = k / parts, [u, v, w] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
      out.push({ x: from.x * u + p.x * v + to.x * w, y: from.y * u + p.y * v + to.y * w, half: from.half * u + p.half * v + to.half * w });
    }
    out.push(to);
  }
  out.push(line[line.length - 1]);
  return out;
}
/** A street as the fewest straight pieces that still follow it. */
function piecesOf(line: readonly Point[]): [Point, Point][] {
  const pieces: [Point, Point][] = [];
  for (let i = 1, from = line[0]; i < line.length; i++) {
    const next = line[i + 1];
    const way = (a: Point, b: Point) => Math.atan2(b.y - a.y, b.x - a.x);
    const bend = next ? Math.abs(Math.sin((way(line[i], next) - way(from, line[i])) / 2)) * 2 : Infinity;
    if (bend < STRAIGHT || Math.hypot(line[i].x - from.x, line[i].y - from.y) < 0.5) continue;
    pieces.push([from, line[i]]);
    from = line[i];
  }
  return pieces;
}

/** New numbers for a mesh. The old ones leave the graphics chip. */
function fill(mesh: Mesh, parts: Record<string, [Float32Array, number]>, index: number[]): void {
  mesh.geometry.dispose();
  mesh.geometry = new BufferGeometry();
  for (const [name, [numbers, size]] of Object.entries(parts)) mesh.geometry.setAttribute(name, new BufferAttribute(numbers, size));
  mesh.geometry.setIndex(index);
}

/** Side streets are drawn a little narrower than they are, so there's no doubt which road this is about. */
export const SLIM = 0.46;

export const FIELD_GLSL = /* glsl */ `
uniform sampler2D uField, uStreets;
uniform vec2 uBlock;
uniform vec4 uView;
uniform vec3 uGrain;
uniform float uOther, uHills;
vec2 onField(vec2 p) { return p / (uBlock + ${(MARGIN * 2).toFixed(1)}) + 0.5; }
vec2 onLand(vec2 p) { return (p - uView.zw) / uView.x; }
/** Across and along the road in metres, as if it weren't drawn wider than the land. */
vec2 roadAt(vec2 p) { return textureLod(uField, onField(p), 0.0).rg * vec2(uView.x / uView.y, 1.0); }
/** How far past the edge of the road, and of a side street, on the block. */
float pastRoad(float n) { return max(n * uOther - 5.4, -n * uOther - 1.8) * uView.y; }
float pastStreet(vec2 p) { vec2 at = textureLod(uStreets, onField(p), 0.0).rg; return at.r * uView.x - at.g * uView.y * ${SLIM}; }`;
