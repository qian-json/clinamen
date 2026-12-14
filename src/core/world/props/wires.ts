import { BufferAttribute, BufferGeometry, Mesh, type ShaderMaterial } from 'three';
import { SCREEN_LINE } from '../line';
import { END, type Shade } from '../shade';

const PIECES = 20;
const SAG = 1.15;

/** Wires hanging between neighbouring poles. One draw call for all of them. */
export function makeWires(material: ShaderMaterial, poles: { x: number; y: number; h: number; turn: number; run: number }[]): Mesh | null {
  const position: number[] = [], before: number[] = [], after: number[] = [], side: number[] = [], index: number[] = [];
  for (let i = 0; i < poles.length - 1; i++) {
    const a = poles[i], b = poles[i + 1];
    if (a.run !== b.run) continue;
    for (const offset of [-1, 0.45, 1]) {
      const hang = (t: number) => [
        (a.x - Math.sin(a.turn) * offset) * (1 - t) + (b.x - Math.sin(b.turn) * offset) * t,
        a.h * (1 - t) + b.h * t - SAG * 4 * t * (1 - t),
        -((a.y + Math.cos(a.turn) * offset) * (1 - t) + (b.y + Math.cos(b.turn) * offset) * t),
      ];
      for (let k = 0; k <= PIECES; k++) {
        const t = k / PIECES, p = hang(t), e = 0.5 / PIECES;
        for (const s of [-1, 1]) {
          position.push(...p);
          before.push(...hang(t - e));
          after.push(...hang(t + e));
          side.push(s);
        }
        const v = position.length / 3 - 2;
        if (k) index.push(v - 2, v - 1, v, v, v - 1, v + 1);
      }
    }
  }
  if (!index.length) return null;
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('before', new BufferAttribute(new Float32Array(before), 3));
  g.setAttribute('after', new BufferAttribute(new Float32Array(after), 3));
  g.setAttribute('side', new BufferAttribute(new Float32Array(side), 1));
  g.setIndex(index);

  const mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  return mesh;
}

export function wireMaterial(shade: Shade): ShaderMaterial {
  return shade.material({
    transparent: true,
    depthWrite: false,
    side: 2,
    vertexShader: /* glsl */ `
      attribute vec3 before, after;
      attribute float side;
      uniform vec2 uScreen;
      varying vec3 vPos;
      varying float vSide, vHalf, vFade;
      ${SCREEN_LINE}
      void main() {
        mat4 m = projectionMatrix * viewMatrix;
        vec4 p = m * vec4(position, 1.0);
        vec2 across = sideways(m * vec4(before, 1.0), p, m * vec4(after, 1.0), uScreen * 0.5);
        float real = 0.014 * projectionMatrix[1][1] * uScreen.y * 0.5 / max(p.w, 0.1);
        float drawn = max(real, 0.8);
        vHalf = drawn + 0.7;
        vFade = clamp(real / drawn, 0.22, 1.0);
        vSide = side * vHalf;
        p.xy += across * side * vHalf / (uScreen * 0.5) * p.w;
        vPos = position;
        gl_Position = p;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vPos;
      varying float vSide, vHalf, vFade;
      void main() {
        float a = clamp(vHalf - abs(vSide), 0.0, 1.0) * vFade;
        vec3 c = vec3(0.05, 0.055, 0.065) * (skyLight(vec3(0.0, 1.0, 0.0)) * 1.4 + uKey * 0.3) + carLights(vPos, vec3(0.0, -1.0, 0.0)) * 0.1;
        gl_FragColor = finish(throughHaze(c, vPos), a);
        ${END}
      }`,
  });
}
