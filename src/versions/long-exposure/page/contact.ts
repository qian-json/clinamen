/** One frame of the contact sheet: the shape of a road, as the light of a single car going round it. */
import type { RealCurve } from '../../../core/road';

const WIDE = 300, TALL = 200;

export function frameOf(curve: RealCurve): HTMLCanvasElement {
  const canvas = document.createElement('canvas'), c = canvas.getContext('2d')!;
  [canvas.width, canvas.height] = [WIDE * 2, TALL * 2];
  c.scale(2, 2);

  // The curve and as much road again on either side, seen from above with the way in coming from below.
  let along = 0;
  const points = curve.points.map((p, i, all) => {
    if (i) along += Math.hypot(p.x - all[i - 1].x, p.y - all[i - 1].y);
    return { ...p, s: along };
  }).filter(({ s }) => s > curve.start - 110 && s < curve.end + 90);
  const first = points[0], second = points[Math.min(points.length - 1, 4)];
  const turn = Math.PI / 2 - Math.atan2(second.y - first.y, second.x - first.x) + (curve.left ? -0.5 : 0.5);
  const turned = points.map(({ x, y, s }) => ({ x: x * Math.cos(turn) - y * Math.sin(turn), y: x * Math.sin(turn) + y * Math.cos(turn), s }));
  const xs = turned.map((p) => p.x), ys = turned.map((p) => p.y);
  const [left, right, low, high] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min((WIDE - 60) / Math.max(1, right - left), (TALL - 44) / Math.max(1, high - low));
  const path = new Path2D();
  turned.forEach((p, i) => {
    const x = WIDE / 2 + (p.x - (left + right) / 2) * scale, y = TALL / 2 - (p.y - (low + high) / 2) * scale;
    if (i) path.lineTo(x, y);
    else path.moveTo(x, y);
  });

  c.fillStyle = '#070a0f';
  c.fillRect(0, 0, WIDE, TALL);
  c.lineCap = c.lineJoin = 'round';
  c.globalCompositeOperation = 'lighter';
  for (const [width, blur, colour] of [[3, 60, '#a3542a'], [2.6, 18, '#c97a45'], [1.5, 5, '#ffe9cc']] as const) {
    c.lineWidth = width;
    c.strokeStyle = c.shadowColor = colour;
    c.shadowBlur = blur;
    c.stroke(path);
  }
  return canvas;
}
