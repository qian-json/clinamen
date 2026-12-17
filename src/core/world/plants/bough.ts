import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, type Texture } from 'three';
import type { Work } from '../pieces';
import { random } from '../random';

/**
 * Two spruce boughs seen from above, drawn needle by needle with snow lying on them.
 * Red: snow. Green: how light the needle is. Blue: where there is anything at all.
 * It starts out empty, and drawing it takes a moment, so that comes separately.
 */
export function makeBoughs(): { texture: Texture; draw(): Work } {
  const W = 768, H = 384;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H * 2;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H * 2);
  g.lineCap = 'round';
  const t = new CanvasTexture(canvas);
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 4;
  return {
    texture: t,
    *draw() {
      for (let k = 0; k < 2; k++) yield* bough(g, random(31 + k * 17), k * H, W, H);
      t.needsUpdate = true;
    },
  };
}

/** Share of the half-width the bough fills at a distance along it: slim at the trunk, full, then a point. */
const outline = (u: number) => Math.min(1, 0.35 + u * 2.6) * Math.pow(1 - u, 0.62);

/** A few twigs at a time: thousands of needles are drawn one stroke each. */
function* bough(g: CanvasRenderingContext2D, rnd: () => number, top: number, W: number, H: number): Work {
  const mid = top + H / 2;
  const twigs: { x: number; y: number; dx: number; dy: number; length: number }[] = [];
  const sway = (u: number) => Math.sin(u * 5 + top) * H * 0.018;
  twigs.push({ x: 0, y: mid, dx: 1, dy: 0, length: W * 0.985 });
  for (let u = 0.03; u < 0.95; u += 0.026 + rnd() * 0.014) {
    for (const side of [-1, 1]) {
      const angle = (0.95 - u * 0.42 + (rnd() - 0.5) * 0.3) * side;
      const length = (outline(u) * H * 0.47 * (0.72 + rnd() * 0.36)) / Math.sin(Math.abs(angle));
      twigs.push({ x: u * W + rnd() * 8, y: mid + sway(u), dx: Math.cos(angle), dy: Math.sin(angle), length });
    }
  }
  const needle = (x: number, y: number, angle: number, length: number, light: number) => {
    g.strokeStyle = `rgb(0,${Math.round(light * 255)},255)`;
    g.lineWidth = 1.5 + rnd() * 1.1;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
    g.stroke();
  };
  for (const [i, t] of twigs.entries()) {
    if (i % 8 === 7) yield;
    const angle = Math.atan2(t.dy, t.dx);
    for (let d = 0; d < t.length; d += 2.1) {
      const x = t.x + t.dx * d, y = t.y + t.dy * d, end = 1 - d / t.length;
      const length = 9 + 9 * Math.sqrt(end) + rnd() * 4;
      for (const side of [-1, 1]) needle(x, y, angle + side * (0.55 + rnd() * 0.5), length, 0.2 + rnd() * 0.6);
    }
    needle(t.x + t.dx * t.length, t.y + t.dy * t.length, angle, 12, 0.8);
  }
  // Snow rests along each twig and bridges the gaps near the stem.
  for (const [i, t] of twigs.entries()) {
    if (i % 16 === 15) yield;
    for (let d = t.length * 0.04; d < t.length * (0.8 + rnd() * 0.16); d += 5) {
      const u = d / t.length;
      const r = (8.5 + rnd() * 8) * (1.05 - u * 0.55);
      const x = t.x + t.dx * d + (rnd() - 0.5) * 7, y = t.y + t.dy * d + (rnd() - 0.5) * 7;
      if (rnd() < 0.1) continue;
      const light = Math.round(130 + rnd() * 125);
      g.fillStyle = `rgba(255,${light},255,${0.6 + rnd() * 0.4})`;
      g.beginPath();
      g.ellipse(x, y, r * 1.25, r * 0.8, Math.atan2(t.dy, t.dx), 0, 7);
      g.fill();
    }
  }
}
