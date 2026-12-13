import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, ShaderMaterial, type IUniform } from 'three';
import type { Road } from '../../../core/sim';
import { LIGHTING } from '../../../core/world/shade';

/** What's marked on the road. Distances along it, in metres, or null for nothing. */
export interface Marked {
  /** Last way out found, and where even an ideal car is done. The true last chance lies between them. */
  last: number | null;
  hopeless: number | null;
  /** The last spot where holding the brake and nothing else is enough. */
  brakes: number | null;
  guess: number | null;
  friend: number | null;
}

/** Low sheets of light standing across your lane, the way a beam shows up in falling snow. */
export interface Marks {
  object: Group;
  set(marked: Marked): void;
  show(amount: number): void;
  dispose(): void;
}

const COLOURS = { last: '#ffe2b4', brakes: '#ffc31f', hopeless: '#ff3a24', guess: '#ff7a2c', friend: '#7fb8ff' } as const;
type Name = keyof typeof COLOURS;
const TALL = 0.8;

export function makeMarks(world: Record<string, IUniform>, road: Road, heightAt: (x: number, y: number, s: number) => number): Marks {
  const object = new Group(), shown = { value: 0 };
  const half = road.lane / 2 - 0.05;
  const spot = (s: number, n: number): [number, number, number] => {
    const x = Math.max(0, Math.min(road.n - 1.001, s / road.ds)), i = Math.floor(x), f = x - i, psi = road.psi[i];
    const px = road.x[i] + (road.x[i + 1] - road.x[i]) * f - Math.sin(psi) * n, py = road.y[i] + (road.y[i + 1] - road.y[i]) * f + Math.cos(psi) * n;
    return [px, heightAt(px, py, s), -py];
  };
  const common = { transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide } as const;

  const walls = Object.entries(COLOURS).map(([name, colour]) => {
    const g = new BufferGeometry();
    const position = new BufferAttribute(new Float32Array(12), 3);
    g.setAttribute('position', position);
    g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const mesh = new Mesh(g, new ShaderMaterial({
      ...common,
      uniforms: { ...world, uShown: shown, uColour: { value: new Color(colour) } },
      vertexShader: 'varying vec3 vPos; varying vec2 vUv; varying float vFar; void main() { vPos = position; vUv = uv; vec4 p = modelViewMatrix * vec4(position, 1.0); vFar = -p.z; gl_Position = projectionMatrix * p; }',
      fragmentShader: /* glsl */ `
        ${LIGHTING}
        uniform float uShown;
        uniform vec3 uColour;
        varying vec3 vPos;
        varying vec2 vUv;
        varying float vFar;
        void main() {
          // Gone before it gets to the hood, or it would stand inside the car.
          if (vFar < 3.2) discard;
          // Thick on the ice and gone by knee height, drifting, with no edge anywhere.
          float sides = smoothstep(0.0, 0.1, vUv.x) * smoothstep(1.0, 0.9, vUv.x);
          float mist = texture2D(uNoise, vec2(vUv.x * 0.7 + uTime * 0.012, vUv.y * 0.22 - uTime * 0.035)).r;
          float a = (exp(-vUv.y * 5.5) * (0.12 + 1.1 * mist * mist) + exp(-vUv.y * vUv.y * 900.0) * 0.6) * smoothstep(1.0, 0.45, vUv.y) * sides;
          gl_FragColor = vec4(uColour * a * uShown * (1.0 - hazeAmount(vPos) * 0.6) * smoothstep(3.2, 7.5, vFar), 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 34;
    object.add(mesh);
    let there: number | null = null;
    return {
      name: name as Name,
      put(s: number | null) {
        mesh.visible = s !== null;
        if (s === null || s === there) return;
        there = s;
        const a = spot(s, half), b = spot(s, -half);
        position.array.set([a[0], a[1] + 0.02, a[2], b[0], b[1] + 0.02, b[2], b[0], b[1] + TALL, b[2], a[0], a[1] + TALL, a[2]]);
        position.needsUpdate = true;
      },
    };
  });

  return {
    object,
    set(marked) {
      for (const wall of walls) wall.put(marked[wall.name]);
    },
    show(amount) {
      shown.value = amount;
      object.visible = amount > 0.01;
    },
    dispose() {
      object.removeFromParent();
      object.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        o.geometry.dispose();
        (o.material as ShaderMaterial).dispose();
      });
    },
  };
}
