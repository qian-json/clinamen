/** A plain shape to show if the real one cannot be loaded: the side view, given width. */
import { BufferAttribute, CylinderGeometry, ExtrudeGeometry, Shape, Vector2, type BufferGeometry } from 'three';
import { swatchIndex, type Swatch } from './swatches';
import { KINDS, type Shapes } from './unpack';

const BODY = [[-2.3, 0.3], [-2.4, 0.6], [-2.32, 1.02], [-2.1, 1.1], [0.9, 1.0], [1.9, 0.9], [2.05, 0.75], [2.05, 0.35], [1.9, 0.25], [-2.1, 0.25]];
const CABIN = [[-2.25, 1.0], [-2.0, 1.4], [-1.4, 1.5], [-0.2, 1.5], [0.2, 1.36], [0.95, 0.95]];

function slab(points: number[][], half: number) {
  const bevel = 0.08, g = new ExtrudeGeometry(new Shape(points.map(([x, y]) => new Vector2(x, y))), {
    depth: (half - bevel) * 2, bevelSize: bevel / 2, bevelThickness: bevel, bevelSegments: 3,
  });
  return g.translate(0, 0, bevel - half);
}

/** Adds the things the car's materials expect: a surface kind and a shade at every corner. */
function dressed(g: BufferGeometry, kind: Swatch) {
  const n = g.attributes.position.count, uv = new Float32Array(n * 2).fill(0.5);
  for (let i = 0; i < n; i++) uv[i * 2] = (swatchIndex(kind) + 0.5) / KINDS;
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setAttribute('ao', new BufferAttribute(new Uint8Array(n).fill(220), 1, true));
  return g;
}

/** As long, wide and tall as the suv. */
export const standIn = (): Shapes => ({
  paint: dressed(slab(BODY, 0.9), 'plastic'),
  solid: dressed(slab(CABIN, 0.7), 'gloss'),
  wheel: dressed(new CylinderGeometry(0.34, 0.34, 0.22, 32).rotateX(Math.PI / 2), 'tyre'),
});
