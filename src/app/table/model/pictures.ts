/** The five small pictures on the road dial, drawn the way they'd be painted on wood. */
import { palette } from '../../../core/world/palette';
import type { SurfaceId } from '../../../core/sim';

type Pen = CanvasRenderingContext2D;

export function drawSun(pen: Pen, x: number, y: number, r: number, colour: string): void {
  pen.fillStyle = pen.strokeStyle = colour;
  pen.beginPath();
  pen.arc(x, y, r * 0.5, 0, 7);
  pen.fill();
  pen.lineCap = 'round';
  pen.lineWidth = r * 0.17;
  for (let i = 0; i < 8; i++) {
    const [c, s] = [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)];
    pen.beginPath();
    pen.moveTo(x + c * r * 0.74, y + s * r * 0.74);
    pen.lineTo(x + c * r, y + s * r);
    pen.stroke();
  }
}

function drops(pen: Pen, r: number): void {
  pen.fillStyle = '#ffffff';
  for (const [x, y, k] of [[-0.3, -0.12, 0.3], [0.28, -0.26, 0.24], [0.12, 0.36, 0.28]]) {
    const size = k * r;
    pen.beginPath();
    pen.moveTo(x * r, y * r - size * 1.35);
    pen.bezierCurveTo(x * r + size * 0.35, y * r - size * 0.6, x * r + size * 0.8, y * r - size * 0.2, x * r + size * 0.8, y * r + size * 0.25);
    pen.arc(x * r, y * r + size * 0.25, size * 0.8, 0, Math.PI);
    pen.bezierCurveTo(x * r - size * 0.8, y * r - size * 0.2, x * r - size * 0.35, y * r - size * 0.6, x * r, y * r - size * 1.35);
    pen.fill();
  }
}

function stones(pen: Pen, r: number): void {
  const list = [[-0.42, -0.28, 0.2], [0.04, -0.46, 0.15], [0.42, -0.2, 0.22], [-0.1, -0.02, 0.17], [-0.5, 0.2, 0.14], [0.24, 0.26, 0.19], [-0.2, 0.46, 0.2], [0.56, 0.2, 0.1], [0.2, 0.62, 0.1]];
  list.forEach(([x, y, k], i) => {
    pen.fillStyle = ['#6b5232', '#8c7048', '#f3e2bd'][i % 3];
    pen.beginPath();
    pen.ellipse(x * r, y * r, k * r * 1.12, k * r * 0.86, i, 0, 7);
    pen.fill();
  });
}

function flake(pen: Pen, r: number): void {
  pen.strokeStyle = '#4d6b8f';
  pen.lineWidth = r * 0.115;
  pen.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    pen.save();
    pen.rotate((i * Math.PI) / 3);
    pen.beginPath();
    pen.moveTo(0, 0);
    pen.lineTo(0, -r * 0.7);
    pen.moveTo(-r * 0.17, -r * 0.62);
    pen.lineTo(0, -r * 0.42);
    pen.lineTo(r * 0.17, -r * 0.62);
    pen.stroke();
    pen.restore();
  }
}

/** A sheet of ice with a few long cracks in it, and a glint. */
function cracked(pen: Pen, r: number): void {
  pen.strokeStyle = '#ffffff';
  pen.lineCap = pen.lineJoin = 'round';
  const cracks = [[0.1, -1, -0.06, -0.52, 0.12, -0.2, -0.1, 0.16], [-0.1, 0.16, -0.5, 0.3, -1, 0.22], [-0.1, 0.16, 0.16, 0.5, 0.08, 1], [0.12, -0.2, 0.5, -0.14, 1, -0.3]];
  cracks.forEach((line, i) => {
    pen.lineWidth = r * (i ? 0.08 : 0.11);
    pen.beginPath();
    for (let k = 0; k < line.length; k += 2) pen[k ? 'lineTo' : 'moveTo'](line[k] * r, line[k + 1] * r);
    pen.stroke();
  });
  pen.lineWidth = r * 0.1;
  pen.globalAlpha = 0.55;
  for (const [x, y, k] of [[-0.52, -0.36, 0.2], [-0.34, -0.3, 0.1], [0.5, 0.36, 0.17]]) {
    pen.beginPath();
    pen.moveTo((x - k) * r, (y + k) * r);
    pen.lineTo((x + k) * r, (y - k) * r);
    pen.stroke();
  }
  pen.globalAlpha = 1;
}

const SCENES: Record<SurfaceId, { ground: string; draw(pen: Pen, r: number): void }> = {
  dry: { ground: palette.dry.groundDark, draw: (pen, r) => drawSun(pen, 0, 0, r * 0.68, '#ffd04a') },
  rain: { ground: '#4c6473', draw: drops },
  gravel: { ground: palette.gravel.road, draw: stones },
  snow: { ground: palette.snow.ground, draw: flake },
  ice: { ground: '#5b93c0', draw: cracked },
};

/** One picture, round, centred on a spot. */
export function drawPicture(pen: Pen, id: SurfaceId, x: number, y: number, r: number): void {
  const { ground, draw } = SCENES[id];
  pen.save();
  pen.translate(x, y);
  pen.beginPath();
  pen.arc(0, 0, r, 0, 7);
  pen.fillStyle = ground;
  pen.fill();
  pen.clip();
  draw(pen, r);
  pen.restore();
}
