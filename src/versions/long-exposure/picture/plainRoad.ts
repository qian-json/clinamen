/** A plain strip of road that can be bent with every picture, for while the curve is being pulled and the land can't keep up. */
import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial, type Texture, type Vector4 } from 'three';
import type { Road } from '../../../core/sim';

export interface PlainRoad {
  object: Mesh;
  /** Lays it along a road, or takes it away. */
  lay(road: Road | null): void;
  /** How solid it is, from 0 to 1. */
  show(strength: number): void;
}

/** Cross sections, and metres of road before and after the start of the curve. */
const PARTS = 140, BACK = 150, ON = 150;

const VERTEX = /* glsl */ `
varying vec2 vAcross;
varying vec3 vPlace;
attribute vec2 across;
void main() {
  vAcross = across;
  vPlace = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uSpill;
uniform vec4 uSpillAt;
uniform float uShow;
varying vec2 vAcross;
varying vec3 vPlace;
void main() {
  vec2 at = (vPlace.xz - uSpillAt.xy) / uSpillAt.zw;
  vec3 light = textureLod(uSpill, at, 1.5).rgb * 0.5 + textureLod(uSpill, at, 3.5).rgb * 0.5;
  // Two edges and a broken line in the middle, as faint as paint under snow.
  float one = fwidth(vAcross.x), edge = min(vAcross.x + 1.65, 5.25 - vAcross.x);
  float paint = 1.0 - smoothstep(0.07, 0.07 + one * 1.5, abs(edge - 0.1));
  paint += (1.0 - smoothstep(0.07, 0.07 + one * 1.5, abs(vAcross.x - 1.8))) * step(0.5, fract(vAcross.y / 9.0));
  vec3 colour = vec3(0.010, 0.014, 0.020) + light * 0.1 + paint * (vec3(0.05, 0.06, 0.075) + light * 0.25);
  float ends = smoothstep(-${BACK}.0, -${BACK - 40}.0, vAcross.y) * smoothstep(${ON}.0, ${ON - 40}.0, vAcross.y);
  gl_FragColor = vec4(colour, uShow * ends * smoothstep(0.0, 0.12, edge));
}`;

export function makePlainRoad(spill: { at: Vector4; map: { value: Texture } }): PlainRoad {
  const geometry = new BufferGeometry(), place = new BufferAttribute(new Float32Array(PARTS * 6), 3), across = new BufferAttribute(new Float32Array(PARTS * 4), 2), index: number[] = [];
  for (let i = 1; i < PARTS; i++) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
  geometry.setAttribute('position', place);
  geometry.setAttribute('across', across);
  geometry.setIndex(index);
  const strength = { value: 0 };
  const object = new Mesh(geometry, new ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uSpill: spill.map, uSpillAt: { value: spill.at }, uShow: strength },
    transparent: true, depthTest: false, depthWrite: false, side: 2,
  }));
  object.frustumCulled = object.visible = false;
  object.renderOrder = 5;
  let laid = false;
  return {
    object,
    lay(road) {
      laid = road !== null;
      if (!road) return;
      const { start } = road.curve, from = Math.max(0, start - BACK), to = Math.min((road.n - 1) * road.ds, start + ON);
      for (let i = 0; i < PARTS; i++) {
        const s = from + ((to - from) * i) / (PARTS - 1), at = Math.min(road.n - 1, Math.round(s / road.ds)), x = road.x[at], y = road.y[at], c = Math.cos(road.psi[at]), q = Math.sin(road.psi[at]);
        for (const [side, n] of [-road.lane / 2, road.lane * 1.5].entries()) {
          place.setXYZ(i * 2 + side, x - q * n, 0.06, -(y + c * n));
          across.setXY(i * 2 + side, n, s - start);
        }
      }
      place.needsUpdate = across.needsUpdate = true;
    },
    show(next) {
      strength.value = next;
      object.visible = laid && next > 0.01;
    },
  };
}
