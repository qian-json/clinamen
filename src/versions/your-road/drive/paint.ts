/** Paint on the road: a band that follows the lane, plain or striped. Any part of it can show. */
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, ShaderMaterial, Vector2 } from 'three';
import type { Road } from '../../../core/sim';
import { pointOn } from './path';

export interface Paint {
  readonly mesh: Mesh;
  /** Lays it from one spot along the road to another. */
  lay(road: Road, from: number, to: number, heightAt: (x: number, y: number, near: number) => number): void;
  /** Share of it that shows, from its start. */
  grow(part: number): void;
  /** Shows only the piece between two spots along the road. */
  window(from: number, to: number): void;
  strength(alpha: number): void;
}

export interface PaintLook {
  colour: string;
  /** Second colour, for diagonal stripes this many metres wide. */
  stripe?: { colour: string; width: number };
  /** Sideways edges, measured from the middle of your lane. */
  left: number;
  right: number;
  /** Fades both ends over this many metres. */
  soft?: number;
}

const ACROSS = 4;

export function createPaint(look: PaintLook): Paint {
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    uniforms: {
      uColour: { value: new Color().setStyle(look.colour, '') }, uStripe: { value: new Color().setStyle(look.stripe?.colour ?? look.colour, '') },
      uWidth: { value: look.stripe?.width ?? 0 }, uShown: { value: new Vector2(0, 1) }, uSoft: { value: look.soft ?? 0 }, uAlpha: { value: 1 }, uEdges: { value: [look.right, look.left] },
    },
    vertexShader: /* glsl */ `
      attribute vec2 road;
      varying vec2 vRoad;
      void main() {
        vRoad = road;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColour, uStripe;
      uniform float uWidth, uAlpha, uSoft;
      uniform vec2 uEdges, uShown;
      varying vec2 vRoad;
      void main() {
        if (vRoad.x < uShown.x || vRoad.x > uShown.y) discard;
        vec3 c = uColour;
        if (uWidth > 0.0) {
          float d = (vRoad.x + vRoad.y) / uWidth;
          float soft = fwidth(d);
          float wave = abs(fract(d * 0.5) - 0.5) * 2.0;
          c = mix(uColour, uStripe, smoothstep(0.5 - soft, 0.5 + soft, wave));
        }
        // Worn a little at the edges, like paint on a real road.
        float edge = min(vRoad.y - uEdges.x, uEdges.y - vRoad.y);
        float alpha = uAlpha * smoothstep(0.0, max(0.06, fwidth(vRoad.y)), edge);
        if (uSoft > 0.0) alpha *= smoothstep(0.0, uSoft, min(vRoad.x - uShown.x, uShown.y - vRoad.x));
        gl_FragColor = vec4(c, alpha);
      }`,
  });
  const mesh = new Mesh(new BufferGeometry(), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 11;
  mesh.visible = false;
  let length = 0;
  let start = 0;
  const shown = material.uniforms.uShown.value as Vector2;

  return {
    mesh,
    lay(road, from, to, heightAt) {
      [start, length] = [from, Math.max(0, to - from)];
      mesh.visible = length > 0.05;
      if (!mesh.visible) return;
      const rows = Math.max(2, Math.ceil(length / 1.5) + 1);
      const position = new Float32Array(rows * (ACROSS + 1) * 3);
      const along = new Float32Array(rows * (ACROSS + 1) * 2);
      const index: number[] = [];
      for (let i = 0; i < rows; i++) {
        const s = from + (length * i) / (rows - 1);
        for (let j = 0; j <= ACROSS; j++) {
          const n = look.right + ((look.left - look.right) * j) / ACROSS;
          const { x, y } = pointOn(road, s, n);
          const v = i * (ACROSS + 1) + j;
          position.set([x, heightAt(x, y, s) + 0.035, -y], v * 3);
          along.set([s - from, n], v * 2);
          if (i && j) index.push(v - ACROSS - 2, v - ACROSS - 1, v - 1, v - 1, v - ACROSS - 1, v);
        }
      }
      mesh.geometry.dispose();
      mesh.geometry = new BufferGeometry();
      mesh.geometry.setAttribute('position', new BufferAttribute(position, 3));
      mesh.geometry.setAttribute('road', new BufferAttribute(along, 2));
      mesh.geometry.setIndex(index);
      shown.set(0, length);
    },
    grow: (part) => void shown.set(0, length * part),
    window: (from, to) => void shown.set(from - start, to - start),
    strength: (alpha) => (material.uniforms.uAlpha.value = alpha),
  };
}
