/** Your sign: a yellow diamond with your curve's real shape, and a plate that says how slow and how far. */
import type { Arrow } from '../route/shape';

export interface SignText {
  arrow: Arrow;
  /** "23" and "MPH". */
  speed: string;
  unit: string;
  /** "290 FT". */
  distance: string;
}

const FONT = '"Overpass Variable", Overpass, "Highway Gothic", Arial, sans-serif';
const YELLOW = '#ffc400';
const INK = '#14181d';

/** Draws in a box `side` wide, with the diamond's points touching its edges. */
function diamond(pen: CanvasRenderingContext2D, side: number, arrow: Arrow): void {
  const half = side / Math.SQRT2;
  pen.save();
  pen.translate(side / 2, side / 2);
  pen.save();
  pen.rotate(Math.PI / 4);
  pen.fillStyle = YELLOW;
  rounded(pen, half, side * 0.055);
  pen.fill();
  pen.strokeStyle = INK;
  pen.lineWidth = side * 0.0145;
  rounded(pen, half - side * 0.044, side * 0.037);
  pen.stroke();
  pen.restore();
  way(pen, side * 0.2, side * 0.088, arrow);
  pen.restore();
}

function rounded(pen: CanvasRenderingContext2D, size: number, radius: number): void {
  pen.beginPath();
  pen.roundRect(-size / 2, -size / 2, size, size, radius);
}

/** The road's own line around 0, 0, with an arrowhead where it leaves. */
function way(pen: CanvasRenderingContext2D, half: number, width: number, { line, heading }: Arrow): void {
  pen.strokeStyle = pen.fillStyle = INK;
  pen.lineWidth = width;
  pen.lineJoin = 'round';
  pen.lineCap = 'butt';
  pen.beginPath();
  const end = line[line.length - 1];
  pen.moveTo(line[0].x * half, line[0].y * half);
  // Bending through the middles of the steps keeps the line round when the sign is printed big.
  for (let i = 1; i < line.length - 1; i++) pen.quadraticCurveTo(line[i].x * half, line[i].y * half, ((line[i].x + line[i + 1].x) / 2) * half, ((line[i].y + line[i + 1].y) / 2) * half);
  pen.lineTo(end.x * half, end.y * half);
  pen.stroke();
  pen.save();
  pen.translate(end.x * half, end.y * half);
  pen.rotate(heading);
  pen.beginPath();
  pen.moveTo(width * 1.45, 0);
  pen.lineTo(-width * 0.5, -width * 1.22);
  pen.lineTo(-width * 0.5, width * 1.22);
  pen.fill();
  pen.restore();
}

/** The plate fills the box it's given. */
function plate(pen: CanvasRenderingContext2D, w: number, h: number, text: SignText): void {
  pen.fillStyle = YELLOW;
  pen.beginPath();
  pen.roundRect(0, 0, w, h, w * 0.06);
  pen.fill();
  pen.strokeStyle = INK;
  pen.lineWidth = w * 0.0155;
  pen.beginPath();
  pen.roundRect(w * 0.028, w * 0.028, w * 0.944, h - w * 0.056, w * 0.042);
  pen.stroke();
  pen.fillStyle = INK;
  pen.textAlign = 'center';
  pen.textBaseline = 'alphabetic';
  // What to do comes first and biggest, then how slow, then how far it is.
  line(pen, 'ON ICE, BRAKE HERE', w / 2, h * 0.25, w * 0.86, h * 0.2, 850);
  const font = (px: number, weight: number) => (pen.font = `${weight} ${px}px ${FONT}`);
  const space = w * 0.025;
  const measure = (size: number) => ([['DOWN TO', size * 0.46, 800], [text.speed, size, 850], [text.unit, size * 0.46, 800]] as const).map(([words, px, weight]) => {
    font(px, weight);
    return { words, px, weight, width: pen.measureText(words).width };
  });
  const total = (parts: { width: number }[]) => parts.reduce((sum, { width }) => sum + width, space * 2);
  let parts = measure(h * 0.4);
  if (total(parts) > w * 0.86) parts = measure((h * 0.4 * w * 0.86) / total(parts));
  let x = (w - total(parts)) / 2;
  pen.textAlign = 'left';
  for (const { words, px, weight, width } of parts) {
    font(px, weight);
    pen.fillText(words, x, h * 0.62);
    x += width + space;
  }
  pen.textAlign = 'center';
  line(pen, `CURVE IN ${text.distance}`, w / 2, h * 0.85, w * 0.86, h * 0.17, 800);
}

/** One line of type, made smaller if it would run off the plate. */
function line(pen: CanvasRenderingContext2D, text: string, x: number, y: number, room: number, size: number, weight: number): void {
  pen.font = `${weight} ${size}px ${FONT}`;
  const width = pen.measureText(text).width;
  if (width > room) pen.font = `${weight} ${(size * room) / width}px ${FONT}`;
  pen.fillText(text, x, y);
}

/** Height of the whole sign for a width of 1. */
export const SIGN_SHAPE = 1.53;

/** The whole sign, ready for the page, a picture or print. */
export function paintSign(width: number, text: SignText): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.round(width * SIGN_SHAPE);
  const pen = canvas.getContext('2d')!;
  diamond(pen, width, text.arrow);
  pen.translate(width * 0.1, width * 0.985);
  plate(pen, width * 0.8, width * 0.54, text);
  return canvas;
}

/** The same two faces laid out the way the 3D sign wants them: the diamond as an upright square, the plate under it. */
export function paintFaces(text: SignText): HTMLCanvasElement {
  const [side, plateHeight] = [1024, 640];
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side + plateHeight;
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = YELLOW;
  pen.fillRect(0, 0, side, side + plateHeight);
  pen.strokeStyle = INK;
  pen.lineWidth = 19;
  pen.beginPath();
  pen.roundRect(32, 32, side - 64, side - 64, 52);
  pen.stroke();
  pen.save();
  pen.translate(side / 2, side / 2);
  pen.rotate(Math.PI / 4);
  way(pen, side * 0.283, side * 0.124, text.arrow);
  pen.restore();
  pen.translate(0, side);
  plate(pen, side, plateHeight, text);
  return canvas;
}

export const signFont = (): Promise<unknown> => document.fonts?.load(`850 80px ${FONT}`) ?? Promise.resolve();
