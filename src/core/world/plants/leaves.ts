import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, type Texture } from 'three';
import { random } from '../random';

/** Four handfuls of leaves. Green: how light a leaf is. Blue: where there is anything at all. */
export function drawLeaves(): Texture {
  const SIDE = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIDE * 2;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, SIDE * 2, SIDE * 2);
  for (let k = 0; k < 4; k++) {
    const rnd = random(51 + k * 13), x0 = (k & 1) * SIDE + SIDE / 2, y0 = (k >> 1) * SIDE + SIDE / 2;
    const leaves = 150;
    for (let i = 0; i < leaves; i++) {
      // The dark ones first, farther in. The light ones lie on top.
      const turn = i * 2.39996, r = SIDE * 0.41 * Math.sqrt(rnd()) * (0.8 + 0.2 * Math.sin(turn * 3 + k));
      const x = x0 + Math.cos(turn) * r, y = y0 + Math.sin(turn) * r, way = turn + (rnd() - 0.5) * 2.2, long = 11 + rnd() * 8;
      const light = 0.16 + 0.62 * (i / leaves) + 0.22 * rnd();
      g.save();
      g.translate(x, y);
      g.rotate(way);
      for (const half of [-1, 1]) {
        // One half of a leaf catches more light than the other.
        g.fillStyle = `rgb(0,${Math.round(255 * Math.min(1, light * (half > 0 ? 1.12 : 0.84)))},255)`;
        g.beginPath();
        g.moveTo(-long, 0);
        g.quadraticCurveTo(-long * 0.1, half * long * 0.85, long, 0);
        g.fill();
      }
      g.restore();
    }
  }
  const t = new CanvasTexture(canvas);
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 2;
  return t;
}
