/**
 * Three small pictures from straight above, redrawn by the graphics chip whenever the road or the car's path
 * changes. One holds how far every spot on the block is along and across the road. One holds where the car
 * has been. The snow reads both, so bending the road costs next to nothing. The third holds where the car
 * has been on the extra pieces, laid out straight, however the road runs.
 */
import {
  BufferAttribute, BufferGeometry, Color, CustomBlending, DoubleSide, FloatType, HalfFloatType, LinearFilter, MaxEquation, Mesh, OneFactor, OrthographicCamera,
  RGFormat, ShaderMaterial, UnsignedByteType, Vector4, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { CAR, F, STRIDE, type Drive } from '../../../core/sim';
import type { Block } from './place';

/** Room around the block, so its very edge can still look at its neighbours. */
export const MARGIN = 2;
/** Far enough to reach every corner from the outside of a bend. */
const REACH = 190;
const ACROSS = [-1, -0.2, -0.05, 0, 0.05, 0.2, 1];
/** Four tyres and the body, as strips. */
const STRIPS = 5;
const FRAMES = 3000;
const keepColour = new Color();

export interface Field {
  road: WebGLRenderTarget;
  trail: WebGLRenderTarget;
  longTrail: WebGLRenderTarget;
  /** Where the extra pieces could start, in metres from the curve, and how long they are all together. */
  readonly long: [number, number];
  setBlock(block: Block): void;
  /** The path to press into the snow, and how many of its frames have happened. */
  setPath(path: Drive | null): void;
  showPath(frames: number): void;
  /** Draw whatever changed. True when something did. */
  update(renderer: WebGLRenderer): boolean;
}

export function makeField(renderer: WebGLRenderer): Field {
  const exact = renderer.extensions.has('OES_texture_float_linear') && renderer.extensions.has('EXT_color_buffer_float');
  const road = new WebGLRenderTarget(1024, 1024, { type: exact ? FloatType : HalfFloatType, format: RGFormat, minFilter: LinearFilter, magFilter: LinearFilter });
  const tracks = (wide: number, high: number) => new WebGLRenderTarget(wide, high, { type: UnsignedByteType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  const [trail, longTrail] = [tracks(1536, 1536), tracks(2048, 256)];
  const above = new OrthographicCamera(-1, 1, 1, -1, -1, 1);

  const strip = new BufferGeometry();
  const roadMesh = new Mesh(strip, new ShaderMaterial({
    side: DoubleSide,
    uniforms: {},
    vertexShader: /* glsl */ `attribute vec2 along; varying vec2 vRoad;
      void main() { vRoad = along; gl_Position = projectionMatrix * vec4(position.xy, 0.0, 1.0); }`,
    // Where two parts of the road both claim a spot, the nearer one wins.
    fragmentShader: /* glsl */ `varying vec2 vRoad;
      void main() { gl_FragDepth = min(1.0, abs(vRoad.x) / 260.0); gl_FragColor = vec4(vRoad, 0.0, 1.0); }`,
  }));
  roadMesh.frustumCulled = false;

  const path = new BufferGeometry();
  const pathAt = new BufferAttribute(new Float32Array(FRAMES * STRIPS * 2 * 3), 3);
  const pathEdge = new BufferAttribute(new Float32Array(FRAMES * STRIPS * 2 * 2), 2);
  const pathLaid = new BufferAttribute(new Float32Array(FRAMES * STRIPS * 2 * 2), 2);
  const corners = new Uint32Array((FRAMES - 1) * STRIPS * 6);
  for (let f = 0, k = 0; f < FRAMES - 1; f++) {
    for (let j = 0; j < STRIPS; j++) {
      const a = (f * STRIPS + j) * 2;
      const b = a + STRIPS * 2;
      corners.set([a, a + 1, b, b, a + 1, b + 1], k);
      k += 6;
    }
  }
  path.setAttribute('position', pathAt);
  path.setAttribute('edge', pathEdge);
  path.setAttribute('laid', pathLaid);
  path.setIndex(new BufferAttribute(corners, 1));
  // x and y across the long picture for a spot along and across the road, or all zero for the block's own.
  const uLaid = { value: new Vector4() };
  const pathMesh = new Mesh(path, new ShaderMaterial({
    uniforms: { uLaid }, side: DoubleSide, depthTest: false, depthWrite: false, transparent: true,
    blending: CustomBlending, blendEquation: MaxEquation, blendSrc: OneFactor, blendDst: OneFactor,
    vertexShader: /* glsl */ `attribute vec2 edge, laid; uniform vec4 uLaid; varying vec2 vEdge;
      void main() {
        vEdge = edge;
        gl_Position = uLaid.x == 0.0 ? projectionMatrix * vec4(position.xy, 0.0, 1.0) : vec4(laid * uLaid.xy + uLaid.zw, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `varying vec2 vEdge;
      void main() {
        float body = vEdge.y;
        float k = smoothstep(1.0, mix(0.3, 0.55, body), abs(vEdge.x));
        gl_FragColor = vec4(k * body, k * (1.0 - body), 0.0, 1.0);
      }`,
  }));
  pathMesh.frustumCulled = false;

  let length = 0;
  let laidRoad: Block['road'] | null = null;
  const long: [number, number] = [0, 1];
  let across: [number, number] = [0, 1];
  /** What spots no part of the road claims are given: far off, on the inside of the bend. */
  let nowhere = 99;
  let shown = -1;
  let roadStale = true;
  let pathStale = true;

  function draw(gl: WebGLRenderer, mesh: Mesh, target: WebGLRenderTarget, far: number): void {
    gl.getClearColor(keepColour);
    const keepAlpha = gl.getClearAlpha();
    gl.setRenderTarget(target);
    gl.setClearColor(0x000000, 0);
    gl.clear();
    if (far !== 0) {
      const chip = gl.getContext() as WebGL2RenderingContext;
      chip.clearBufferfv(chip.COLOR, 0, [far, 0, 0, 1]);
    }
    gl.autoClear = false;
    gl.render(mesh, above);
    gl.autoClear = true;
    gl.setRenderTarget(null);
    gl.setClearColor(keepColour, keepAlpha);
  }

  return {
    road,
    trail,
    longTrail,
    long,
    setBlock({ road: r, width, depth, entry, piece, most, reach }) {
      laidRoad = r;
      long[1] = Math.max(1, most * piece);
      long[0] = entry - r.curve.start - long[1];
      across = [(reach[0] + reach[1]) / 2, reach[1] - reach[0]];
      above.left = -width / 2 - MARGIN;
      above.right = -above.left;
      above.bottom = -depth / 2 - MARGIN;
      above.top = -above.bottom;
      above.updateProjectionMatrix();

      nowhere = r.curve.left ? 99 : -99;
      const first = Math.max(0, Math.floor((entry - 40) / r.ds));
      const last = Math.min(r.n - 1, Math.ceil((r.curve.start + 320) / r.ds));
      const count = last - first + 1;
      const at = new Float32Array(count * ACROSS.length * 3);
      const along = new Float32Array(count * ACROSS.length * 2);
      const index: number[] = [];
      for (let i = 0; i < count; i++) {
        const k = first + i;
        const bend = r.kappa[k];
        for (let j = 0; j < ACROSS.length; j++) {
          // The strip stops short of the middle of the bend, where it would fold over itself.
          let n = ACROSS[j] * REACH;
          if (n * bend > 0.96) n = 0.96 / bend;
          const v = i * ACROSS.length + j;
          at[v * 3] = r.x[k] - n * Math.sin(r.psi[k]);
          at[v * 3 + 1] = r.y[k] + n * Math.cos(r.psi[k]);
          along[v * 2] = n;
          along[v * 2 + 1] = k * r.ds - r.curve.start;
          if (i && j) index.push(v - ACROSS.length - 1, v - ACROSS.length, v - 1, v - 1, v - ACROSS.length, v);
        }
      }
      strip.dispose();
      strip.setAttribute('position', new BufferAttribute(at, 3));
      strip.setAttribute('along', new BufferAttribute(along, 2));
      strip.setIndex(index);
      roadStale = pathStale = true;
    },
    setPath(drive) {
      length = drive ? Math.min(FRAMES, drive.frames) : 0;
      const at = pathAt.array as Float32Array;
      const edge = pathEdge.array as Float32Array;
      const laid = pathLaid.array as Float32Array;
      for (let f = 0; f < length; f++) {
        const k = f * STRIDE;
        const d = drive!.data;
        const [x, y, psi, u, v, steer] = [d[k + F.x], d[k + F.y], d[k + F.psi], d[k + F.u], d[k + F.v], d[k + F.steer]];
        const slide = u > 0.4 ? Math.atan2(v, u) : 0;
        const way = psi + slide;
        const [sx, sy] = [-Math.sin(way), Math.cos(way)];
        const { curve, psi: bearing, ds, n: points } = laidRoad!;
        const [along, aside] = [d[k + F.s] - curve.start, d[k + F.n]];
        const turned = bearing[Math.max(0, Math.min(points - 1, Math.round(d[k + F.s] / ds)))];
        const [chi, wander] = [psi - turned, way - turned];
        for (let j = 0; j < STRIPS; j++) {
          const body = j === 4;
          const ahead = body ? 0 : j < 2 ? CAR.toFront : -CAR.toRear;
          const side = body ? 0 : j % 2 ? 0.79 : -0.79;
          const cx = x + ahead * Math.cos(psi) - side * Math.sin(psi);
          const cy = y + ahead * Math.sin(psi) + side * Math.cos(psi);
          const half = body ? 1.15 * Math.cos(slide) + 2.1 * Math.abs(Math.sin(slide)) : 0.2 + (j < 2 ? 0.1 * Math.abs(steer) : 0);
          for (const e of [-1, 1]) {
            const p = (f * STRIPS + j) * 2 + (e > 0 ? 1 : 0);
            at[p * 3] = cx + e * half * sx;
            at[p * 3 + 1] = cy + e * half * sy;
            laid[p * 2] = along + ahead * Math.cos(chi) - side * Math.sin(chi) - e * half * Math.sin(wander);
            laid[p * 2 + 1] = aside + ahead * Math.sin(chi) + side * Math.cos(chi) + e * half * Math.cos(wander);
            edge[p * 2] = e;
            edge[p * 2 + 1] = body ? 1 : 0;
          }
        }
      }
      for (const attribute of [pathAt, pathEdge, pathLaid]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, length * STRIPS * 2 * attribute.itemSize);
        attribute.needsUpdate = true;
      }
      shown = -1;
    },
    showPath(frames) {
      const next = Math.max(0, Math.min(length, Math.round(frames)));
      if (next === shown) return;
      shown = next;
      path.setDrawRange(0, Math.max(0, shown - 1) * STRIPS * 6);
      pathStale = true;
    },
    update(gl) {
      const changed = roadStale || pathStale;
      if (roadStale) draw(gl, roadMesh, road, nowhere);
      if (pathStale) {
        uLaid.value.set(0, 0, 0, 0);
        draw(gl, pathMesh, trail, 0);
        uLaid.value.set(2 / long[1], 2 / across[1], (-2 * long[0]) / long[1] - 1, (-2 * across[0]) / across[1]);
        draw(gl, pathMesh, longTrail, 0);
      }
      roadStale = pathStale = false;
      return changed;
    },
  };
}
