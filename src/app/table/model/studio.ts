/** The photographer's studio: one big soft light, a fill, something for paint and wet roads to reflect, and the shade under the board. */
import {
  BackSide, BoxGeometry, Color, DirectionalLight, FrontSide, HemisphereLight, Mesh, MeshBasicMaterial, PCFShadowMap, PlaneGeometry, PMREMGenerator, Scene,
  ShaderMaterial, Vector2, Vector3, type WebGLRenderer,
} from 'three';
import { palette } from '../../../core/world/palette';
import { SURFACES } from '../../../core/sim';
import type { Season } from './season';

/** Low and from behind, so everything small throws a long soft shadow toward you. */
const SUN = new Vector3(-0.6, 0.55, -0.42).normalize();

/** What shade does to the paper: darker, and more of its own colour. */
const SHADED = new Color(0.1, 0.13, 0.2);

/** The lamp for each road: its colour and strength, and the same for the light from everywhere else. */
const LAMPS: readonly { sun: string; bright: number; sky: string; fill: number; room: number }[] = [
  { sun: '#fff0d2', bright: 2.35, sky: '#e2eefb', fill: 0.85, room: 0.5 },
  { sun: '#e2eaf2', bright: 1.05, sky: '#ccd8e2', fill: 1.1, room: 0.62 },
  { sun: '#ffd9a0', bright: 2.35, sky: '#fbe6c8', fill: 0.7, room: 0.46 },
  { sun: '#ffe3d6', bright: 1.6, sky: '#d9d9f2', fill: 0.66, room: 0.48 },
  { sun: '#fff0dc', bright: 1.8, sky: '#d6e8f7', fill: 0.62, room: 0.5 },
];
const lamps = LAMPS.map(({ sun, sky, ...rest }) => ({ ...rest, sun: new Color(sun), sky: new Color(sky) }));
/** The paper behind the board. It leans toward the sky of the road that's on it. */
const papers = SURFACES.map(({ id }) => new Color(palette[id].sky).lerp(new Color('#ccd9e3'), 0.45));

export interface Studio {
  scene: Scene;
  /** The paper's colour right now, for the page. */
  paper: Color;
  /** Tell the shade how big the board is, and how far below the road the table is. */
  fit(width: number, depth: number, middle: number, table: number, high: number): void;
  /** Follow the road that's on the block. */
  light(season: Season): void;
  /** How much of the board's shade lies on the table, 0 to 1. */
  setShade(strength: number): void;
  dispose(): void;
}

export function makeStudio(renderer: WebGLRenderer): Studio {
  const scene = new Scene();
  const boxes = softboxes(renderer);
  scene.environment = boxes.texture;

  const fill = new HemisphereLight(0xffffff, 0xd3dfe8, 0.62);
  const sun = new DirectionalLight(0xffffff, 1.8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 2.6;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const shade = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), tableShade());
  shade.renderOrder = -10;
  scene.add(fill, sun, sun.target, shade);
  const { uColour, uHalf, uSize, uStrength } = shade.material.uniforms;
  const paper = new Color();

  return {
    scene, paper,
    light({ from, to, part }) {
      const [a, b] = [lamps[from], lamps[to]];
      const t = part * part * (3 - 2 * part);
      const mix = (x: number, y: number) => x + (y - x) * t;
      sun.color.lerpColors(a.sun, b.sun, t);
      fill.color.lerpColors(a.sky, b.sky, t);
      sun.intensity = mix(a.bright, b.bright);
      fill.intensity = mix(a.fill, b.fill);
      scene.environmentIntensity = mix(a.room, b.room);
      uColour.value.copy(paper.lerpColors(papers[from], papers[to], t)).multiply(SHADED);
    },
    setShade: (strength) => void (uStrength.value = strength),
    fit(width, depth, middle, table, high) {
      uHalf.value.set(width / 2, depth / 2);
      shade.scale.set(width + 150, 1, depth + 150);
      uSize.value.set(width + 150, depth + 150);
      shade.position.set(0, table, middle);

      // Keep the lamp's shadows on the whole board and everything standing on it.
      const spot = new Vector3();
      const across = new Vector3().crossVectors(new Vector3(0, 1, 0), SUN).normalize();
      const up = new Vector3().crossVectors(SUN, across);
      const [x, y, z] = [across, up, SUN].map((axis) => {
        const along: number[] = [];
        for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [table, high]) along.push(axis.dot(spot.set((a * width) / 2, c, middle + (b * depth) / 2)));
        return [Math.min(...along) - 2, Math.max(...along) + 2];
      });
      const [mx, my, mz] = [x, y, z].map(([a, b]) => (a + b) / 2);
      sun.target.position.set(0, 0, 0).addScaledVector(across, mx).addScaledVector(up, my).addScaledVector(SUN, mz);
      const deep = (z[1] - z[0]) / 2 + 20;
      sun.position.copy(sun.target.position).addScaledVector(SUN, deep + 10);
      const [wide, tall] = [(x[1] - x[0]) / 2, (y[1] - y[0]) / 2];
      Object.assign(sun.shadow.camera, { left: -wide, right: wide, top: tall, bottom: -tall, near: 1, far: deep * 2 + 10 });
      sun.shadow.camera.updateProjectionMatrix();
      renderer.shadowMap.needsUpdate = true;
    },
    dispose() {
      boxes.dispose();
      sun.dispose();
      shade.geometry.dispose();
      shade.material.dispose();
    },
  };
}

/** Shade of a rounded box on a table, worked out instead of measured: one tight edge and one wide and soft. */
function tableShade(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uHalf: { value: new Vector2() }, uSize: { value: new Vector2() }, uColour: { value: new Color() }, uStrength: { value: 1 } },
    vertexShader: /* glsl */ `uniform vec2 uSize; varying vec2 vAt;
      void main() { vAt = position.xz * uSize; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `uniform vec2 uHalf; uniform vec3 uColour; uniform float uStrength; varying vec2 vAt;
      float box(vec2 p, vec2 half_, float blur) {
        vec2 d = abs(p) - half_;
        float out_ = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
        float k = clamp(0.5 - out_ / blur, 0.0, 1.0);
        return k * k * (3.0 - 2.0 * k);
      }
      void main() {
        float a = 0.42 * box(vAt - vec2(1.2, 1.0), uHalf, 4.0);
        a = max(a, 0.40 * box(vAt - vec2(6.0, 5.0), uHalf - 2.0, 18.0));
        a = 1.0 - (1.0 - a) * (1.0 - 0.22 * box(vAt - vec2(12.0, 10.0), uHalf - 6.0, 70.0));
        // A pinch of noise, or so faint a slope shows up as steps.
        a += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 90.0 * smoothstep(0.0, 0.03, a);
        gl_FragColor = linearToOutputTexel(vec4(uColour, a * uStrength));
      }`,
  });
}

/** A white room with three bright panels. The car's paint and a wet road show them as long clean highlights. */
function softboxes(renderer: WebGLRenderer) {
  const room = new Scene();
  const box = new BoxGeometry(1, 1, 1);
  const add = (colour: string, strength: number, size: [number, number, number], at: [number, number, number], inside = false) => {
    const mesh = new Mesh(box, new MeshBasicMaterial({ color: new Color(colour).multiplyScalar(strength), side: inside ? BackSide : FrontSide }));
    mesh.scale.set(...size);
    mesh.position.set(...at);
    room.add(mesh);
  };
  add('#aebfcb', 0.62, [40, 24, 40], [0, 8, 0], true);
  add('#ffffff', 7, [14, 0.2, 7], [-5, 17, -8]);
  add('#fff6ea', 5, [0.2, 9, 18], [-18, 9, 0]);
  add('#e9f4ff', 2.6, [18, 6, 0.2], [4, 9, 18]);
  const maker = new PMREMGenerator(renderer);
  const target = maker.fromScene(room, 0.03);
  maker.dispose();
  room.traverse((o) => void (o instanceof Mesh && (o.material as MeshBasicMaterial).dispose()));
  box.dispose();
  return target;
}
