/** Paint on the road: the yellow stretch where you should be slowing down, and the words where it was already too late. */
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, Mesh, type Scene, type ShaderMaterial, type Texture } from 'three';
import { laneAt, type Road } from '../../core/sim';
import { END } from '../../core/world/shade';
import { stageLight } from './light';
import { pavedOn, pointOn } from './path';

type HeightAt = (x: number, y: number, near: number) => number;

/** The signs' yellow, and the red of a lane where it's too late to start. */
const YELLOW = '#f7b500', RED = '#d3170f';
/** Width of the paved road, in metres. */
const WIDE = 8.3;
const FONT = '"Overpass Variable", Overpass, sans-serif';
/** Too late only this close to the curve, in metres, is as good as never. The same as on the table. */
const NEARLY = 2;
/** Metres over which the yellow comes and goes at its ends. */
const SOFT = 5;
/** The words lie on the road as a big yellow sign, this long. Stretched, because it's read from a low seat. */
const LONG = 10.4;
const WORDS = ['You’d already', 'crashed here.'];

export interface RoadPaint {
  /** The stretch from the sign to the curve: yellow, and red from `late` on. With `late` at the curve it's yellow all the way. */
  tint(road: Road, from: number, late: number, to: number): void;
  /** Puts the words across the road, beginning there. `draw` says how much of it is painted, 0 to 1. */
  late(road: Road, s: number, leftHand: boolean): void;
  draw(part: number): void;
  /** How strong the yellow stretch is, 0 to 1. */
  fadeTint(strength: number): void;
  dispose(): void;
}

const VERTEX = /* glsl */ `
  varying vec3 vPos;
  varying vec2 vUv;
  void main() {
    vPos = position;
    vUv = uv;
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  }`;

/** Lit like the road it lies on, with a little light of its own so it can be read at dusk. */
const LIT = /* glsl */ `
  uniform vec3 uPaint;
  uniform float uOwn, uShow;
  varying vec3 vPos;
  varying vec2 vUv;
  vec3 painted(vec3 colour) {
    vec3 up = vec3(0.0, 1.0, 0.0);
    vec2 car = carShadow(vPos);
    vec3 light = skyLight(up) * car.x + uKey * max(uKeyDir.y, 0.0) * treeShadow(vPos) * car.y + carLights(vPos, up);
    return throughHaze(colour * max(light, vec3(uOwn) * car.x), vPos);
  }`;

export function createRoadPaint(scene: Scene, low: boolean, heightAt: HeightAt): RoadPaint {
  const light = stageLight(scene, low);
  const face = drawSign();
  const lay = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, vertexShader: VERTEX } as const;
  const stretch = make(light.material({
    ...lay,
    own: { uLong: { value: 1 }, uLate: { value: 1 }, uRed: { value: new Color(RED) } },
    fragmentShader: /* glsl */ `${LIT}
      uniform float uLong, uLate;
      uniform vec3 uRed;
      void main() {
        float along = vUv.y * uLong, edge = min(vUv.x, 1.0 - vUv.x);
        float worn = 0.78 + 0.22 * texture2D(uNoise, vPos.xz * 0.35).b;
        float a = smoothstep(0.0, ${SOFT.toFixed(1)}, along) * smoothstep(uLong, uLong - ${SOFT.toFixed(1)}, along) * smoothstep(0.0, 0.03, edge);
        float red = smoothstep(-0.6, 0.6, along - uLate);
        gl_FragColor = finish(painted(mix(uPaint, uRed, red)), a * worn * uShow * (1.0 + 0.12 * red));
        ${END}
      }`,
  }), YELLOW, 13);
  const sign = make(light.material({
    ...lay,
    own: { uFace: { value: face as Texture } },
    fragmentShader: /* glsl */ `${LIT}
      uniform sampler2D uFace;
      void main() {
        // First a line, from one side of the road to the other. Then the rest unrolls away from the car.
        float along = vUv.y * ${LONG.toFixed(1)}, reach = max(0.5, (uShow * 1.35 - 0.35) * ${(LONG + 0.1).toFixed(1)});
        float there = step(vUv.x, uShow / 0.35) * step(along, reach);
        vec4 face = texture2D(uFace, vUv);
        float worn = 0.93 + 0.07 * texture2D(uNoise, vPos.xz * 0.5).b;
        vec3 c = painted(mix(vec3(0.007, 0.015, 0.024), uPaint, face.r));
        gl_FragColor = finish(c, face.a * there * worn);
        ${END}
      }`,
  }), YELLOW, 14);

  function make(material: ShaderMaterial, colour: string, order: number): Mesh<BufferGeometry, ShaderMaterial> {
    Object.assign(material.uniforms, { uPaint: { value: new Color(colour) }, uOwn: { value: 0.32 }, uShow: { value: 0 } });
    const mesh = new Mesh(new BufferGeometry(), material);
    mesh.frustumCulled = mesh.visible = false;
    mesh.renderOrder = order;
    scene.add(mesh);
    return mesh;
  }

  /** A strip of road between two spots along it, with rows close enough to follow a bend. */
  function strip(mesh: Mesh<BufferGeometry>, road: Road, from: number, to: number, across: number, sides: (s: number) => readonly [right: number, left: number]): void {
    const rows = Math.max(2, Math.ceil((to - from) / 1.5) + 1), index: number[] = [];
    const position = new Float32Array(rows * across * 3), uv = new Float32Array(rows * across * 2);
    for (let i = 0; i < rows; i++) for (let j = 0, s = from + ((to - from) * i) / (rows - 1), [right, left] = sides(s); j < across; j++) {
      const k = i * across + j, [u, v] = [j / (across - 1), i / (rows - 1)];
      const p = pointOn(road, s, left + (right - left) * u);
      position.set([p.x, heightAt(p.x, p.y, s) + 0.035, -p.y], k * 3);
      uv.set([u, v], k * 2);
      if (i && j) index.push(k - across - 1, k - across, k - 1, k - 1, k - across, k);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(position, 3));
    g.setAttribute('uv', new BufferAttribute(uv, 2));
    g.setIndex(index);
    mesh.geometry.dispose();
    mesh.geometry = g;
  }

  const show = (mesh: Mesh<BufferGeometry, ShaderMaterial>, strength: number) => {
    mesh.material.uniforms.uShow.value = strength;
    mesh.visible = strength > 0;
  };
  return {
    tint(road, from, late, to) {
      strip(stretch, road, from, to, 3, (s) => {
        const half = laneAt(road, s) / 2 - 0.1;
        return [-half, half];
      });
      stretch.material.uniforms.uLong.value = to - from;
      stretch.material.uniforms.uLate.value = late >= to - NEARLY ? 1e6 : late - from;
    },
    fadeTint: (strength) => show(stretch, strength),
    late(road, s, leftHand) {
      // As wide as the narrowest road it lies on, in the middle of it, so the words keep their shape where the road gets wider.
      const all = Array.from({ length: 12 }, (_, i) => pavedOn(road, leftHand, s + (LONG * i) / 11));
      const half = Math.min(...all.map(({ right, left }) => left - right)) / 2 - 0.15;
      strip(sign, road, s, s + LONG, 12, (at) => {
        const { right, left } = pavedOn(road, leftHand, at), middle = (left + right) / 2;
        return [middle - half, middle + half];
      });
    },
    draw: (part) => show(sign, part),
    dispose() {
      face.dispose();
      for (const mesh of [stretch, sign]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
        mesh.removeFromParent();
      }
    },
  };
}

/** Yellow with a black rim, like every curve sign. Red holds the colour: 1 is yellow, 0 is black. */
function drawSign(): CanvasTexture {
  const side = 1536, canvas = Object.assign(document.createElement('canvas'), { width: side, height: side });
  const pen = canvas.getContext('2d')!, [x, y] = [side / (WIDE - 0.3), side / LONG];
  // Drawn in metres. What runs along the road is thicker, because it's seen at a low angle.
  const box = (inset: number, colour: string) => {
    pen.fillStyle = colour;
    pen.beginPath();
    pen.roundRect(inset * x, inset * 1.9 * y, side - 2 * inset * x, side - 3.8 * inset * y, [0.5 - inset].map((r) => ({ x: r * x, y: r * 1.9 * y })));
    pen.fill();
  };
  box(0, '#fff');
  box(0.14, '#000');
  box(0.28, '#fff');
  pen.font = `850 200px ${FONT}`;
  pen.textAlign = 'center';
  pen.fillStyle = '#000';
  const each = (side - 2.1 * y) / WORDS.length;
  WORDS.forEach((words, i) => {
    const text = words.toUpperCase(), wide = pen.measureText(text).width;
    pen.save();
    pen.translate(side / 2, 1.05 * y + (i + 0.92) * each);
    pen.scale((side - 1.3 * x) / wide, (each * 0.84) / 143);
    pen.fillText(text, 0, 0);
    pen.restore();
  });
  const texture = new CanvasTexture(canvas);
  texture.anisotropy = 16;
  return texture;
}
