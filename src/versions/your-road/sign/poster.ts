/** The sheet for the fridge: the sign, which curve it belongs to, and where on that curve it stands. */
import type { Point } from '../../../core/road';
import { spotWords, type Landmark } from '../drive/verdict';
import * as say from '../units';
import { paintSign, SIGN_SHAPE, type SignText } from './face';

export interface PosterFacts {
  text: SignText;
  /** The road's name, and which of its curves this is. */
  road: string;
  place: string;
  /** Speed on the way in, m/s, and the words for the ice. */
  speed: number;
  ice: string;
  /** Metres before the curve where the sign stands, the last chance to brake, and where the sign would stand on wet ice. */
  braking: number;
  last: number;
  onWet: number | null;
  landmark: Landmark | null;
  /** The road from before the sign to after the curve, and where the sign stands, in metres with y north. */
  path: readonly Point[];
  sign: Point;
}

const [INK, SOFT, YELLOW] = ['#14181d', '#3d4753', '#ffc400'];

/** US letter paper, close enough for A4. */
const SHAPE = 1.294;

export function paintPoster(width: number, facts: PosterFacts): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.round(width * SHAPE);
  const pen = canvas.getContext('2d')!;
  // Everything below is in thousandths of the width.
  pen.scale(width / 1000, width / 1000);
  const font = (weight: number, size: number) => (pen.font = `${weight} ${size}px "Overpass Variable", Arial, sans-serif`);
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, 1000, 1000 * SHAPE);

  const side = 560;
  pen.drawImage(paintSign(Math.round((side / 1000) * width), facts.text), (1000 - side) / 2, 36, side, side * SIGN_SHAPE);

  const top = 36 + side * SIGN_SHAPE + 40;
  const box = 250;
  drawPlan(pen, 60, top, box, facts);

  pen.fillStyle = INK;
  pen.textAlign = 'left';
  const [x, room] = [60 + box + 40, 1000 - 60 - box - 40 - 50];
  let size = 46;
  font(850, size);
  const wide = pen.measureText(facts.road).width;
  if (wide > room) font(850, (size *= Math.max(0.6, room / wide)));
  let y = top + 38;
  const write = (text: string, height: number) => {
    let line = '';
    for (const word of text.split(' ')) {
      const longer = line ? `${line} ${word}` : word;
      if (pen.measureText(longer).width > room && line) {
        pen.fillText(line, x, y);
        y += height;
        line = word;
      } else line = longer;
    }
    pen.fillText(line, x, y);
    y += height;
  };
  write(facts.road, size * 1.02);
  if (facts.place) {
    font(700, 23);
    write(facts.place, 30);
  }
  y += 4;
  const { landmark, onWet } = facts;
  if (landmark) {
    font(850, 30);
    write(`On ice, start braking at ${landmark.name}.`, 36);
  }
  font(650, 22);
  write(`For ${say.speed(facts.speed)} on ${facts.ice}. ${landmark ? `The sign stands a little later, ${say.distance(facts.braking)} before the curve.` : `The sign stands ${say.distance(facts.braking)} before the curve, about ${say.seconds(facts.braking, facts.speed)} out.`} That includes 1.5 seconds to react. The last chance is ${spotWords(facts.last)}.${onWet === null ? '' : ` On wet ice, start at ${say.distance(onWet)}.`}`, 29);
  y += 6;
  pen.fillStyle = SOFT;
  font(500, 17);
  write('Worked out by a driving model. Not an official sign. Real ice can be better or worse. Road shape © OpenStreetMap contributors, openstreetmap.org/copyright', 23);
  return canvas;
}

/** The curve from above, north up, with a dot where the sign stands and yellow from there to the curve. */
function drawPlan(pen: CanvasRenderingContext2D, left: number, top: number, side: number, { path, sign, braking }: PosterFacts): void {
  const [xs, ys] = [path.map((p) => p.x), path.map((p) => p.y)];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = (side - 70) / Math.max(x1 - x0, y1 - y0, 1);
  const spot = ({ x, y }: Point) => [left + side / 2 + (x - (x0 + x1) / 2) * scale, top + side / 2 - (y - (y0 + y1) / 2) * scale] as const;
  pen.save();
  pen.beginPath();
  pen.roundRect(left, top, side, side, 14);
  pen.fillStyle = '#e8eff8';
  pen.fill();
  pen.clip();
  const trace = (points: readonly Point[], colour: string, width: number) => {
    pen.beginPath();
    points.forEach((p, i) => (i ? pen.lineTo(...spot(p)) : pen.moveTo(...spot(p))));
    pen.strokeStyle = colour;
    pen.lineWidth = width;
    pen.lineJoin = pen.lineCap = 'round';
    pen.stroke();
  };
  trace(path, '#fff', 22);
  trace(path, INK, 15);
  const first = path.reduce((best, p, i) => (Math.hypot(p.x - sign.x, p.y - sign.y) < Math.hypot(path[best].x - sign.x, path[best].y - sign.y) ? i : best), 0);
  let [last, gone] = [first, 0];
  while (last < path.length - 1 && gone < braking) {
    gone += Math.hypot(path[last + 1].x - path[last].x, path[last + 1].y - path[last].y);
    last++;
  }
  trace(path.slice(first, last + 1), YELLOW, 11);
  const [x, y] = spot(sign);
  pen.translate(x, y);
  pen.rotate(Math.PI / 4);
  pen.beginPath();
  pen.roundRect(-14, -14, 28, 28, 4);
  pen.fillStyle = YELLOW;
  pen.fill();
  pen.strokeStyle = INK;
  pen.lineWidth = 4;
  pen.stroke();
  pen.restore();
  pen.fillStyle = INK;
  pen.font = '800 19px "Overpass Variable", Arial, sans-serif';
  pen.textAlign = 'center';
  pen.fillText('N', left + side - 24, top + 48);
  pen.beginPath();
  pen.moveTo(left + side - 24, top + 12);
  pen.lineTo(left + side - 17, top + 28);
  pen.lineTo(left + side - 31, top + 28);
  pen.fill();
}
