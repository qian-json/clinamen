import type { Curve } from '../game/curves';
import type { Known } from '../game/habits';
import { contrast } from '../game/raise';
import { placeAt, target } from '../game/round';
import { shortDistance } from '../game/words';

/** One strip of road: whose colours, and who pressed where. Every spot is in metres before the start of the bend. */
export interface Strip {
  curve: Curve;
  miss: number;
  press: number;
  /** A friend's press on the same curve. */
  theirs?: number;
  /** The last way out. */
  last: number;
  /** Where real hands have to start. */
  hands: number;
  /** Where the stretch that counted as right ends. */
  sure: number;
}

export function stripOf({ round, truth }: Known, miss: number, theirs?: number): Strip {
  const { curve, drive } = round, { from, until } = target(round, truth);
  const ahead = (t: number) => curve.road.curve.start - placeAt(drive, t), when = (m: number) => ahead((m < 0 ? from : m > 0 ? until : (from + until) / 2) + m);
  return { curve, miss, press: when(miss), theirs: theirs === undefined ? undefined : when(theirs), last: ahead(truth.t ?? 0), hands: ahead(truth.hands.from), sure: ahead(until) };
}

const FACE = '"Archivo Variable", "Arial Narrow", sans-serif';
const font = (px: number, weight = 900, width = 'extra-condensed') => `${weight} ${width} ${px}px ${FACE}`;

const say = (miss: number): string => (miss === 0 ? 'Right on it' : `${Math.abs(miss).toFixed(1)} s ${miss < 0 ? 'early' : 'late'}`);

/** A car from above, nose to the right, as three flat shapes. Somebody else's is only an outline. */
function drawCar(pen: CanvasRenderingContext2D, x: number, y: number, long: number, paint: string, dark: string, outline = false) {
  const wide = long * 0.43;
  const slab = (dx: number, w: number, h: number, r: number) => {
    pen.beginPath();
    pen.roundRect(x - long + dx * long, y - (h * wide) / 2, w * long, h * wide, r * wide);
  };
  if (outline) {
    pen.lineWidth = Math.max(2, long * 0.045);
    pen.strokeStyle = paint;
    for (const [dx, w, h, r] of [[0, 1, 1, 0.26], [0.1, 0.62, 0.8, 0.2], [0.22, 0.34, 0.72, 0.1]] as const) {
      slab(dx, w, h, r);
      pen.stroke();
    }
    return;
  }
  // An outline, because a red car can be standing on a red band.
  pen.lineWidth = long * 0.07;
  pen.strokeStyle = dark;
  slab(0, 1, 1, 0.26);
  pen.stroke();
  for (const [ink, dx, w, h, r] of [[dark, 0.13, 0.17, 1.1, 0.05], [dark, 0.68, 0.17, 1.1, 0.05], [paint, 0, 1, 1, 0.26], [dark, 0.1, 0.62, 0.8, 0.2], [paint, 0.22, 0.34, 0.72, 0.1]] as const) {
    pen.fillStyle = ink;
    slab(dx, w, h, r);
    pen.fill();
  }
}

/**
 * Five strips of road, one from each poster, all to the same scale and lined up on where their bends start. Each has
 * both marks: where real hands have to start, and the last chance. The empty road between them is the point.
 */
export function drawStrips(pen: CanvasRenderingContext2D, x0: number, y0: number, width: number, height: number, strips: Strip[], shown: number, friend = ''): void {
  const names = Math.max(20, height * 0.05), tall = (height - names) / strips.length, small = width < height, byHands = strips[0].curve.asks === 'hands';
  const long = Math.min(tall * 0.66, width * 0.085), pad = Math.max(14, width * 0.026);
  const all = strips.flatMap((s) => [0, s.hands, s.last, s.press, s.theirs ?? s.press]), far = Math.max(...all), past = Math.min(...all);
  const scale = (width - long * 1.5 - pad * 2 - (small ? 14 : 60)) / (far - past), bend = x0 + pad + long * 1.3 + far * scale;
  const at = (ahead: number) => bend - ahead * scale;

  pen.fillStyle = strips[0].curve.poster.colours.sky;
  pen.fillRect(x0, y0, width, names);
  strips.forEach((strip, i) => {
    const { curve, miss, press, theirs, last, hands, sure } = strip, { inks, sky, type } = curve.poster.colours, top = y0 + names + i * tall;
    const grow = Math.max(0, Math.min(1, shown * 1.6 - i * 0.28)), soft = 1 - (1 - grow) ** 3;
    const lane = tall * 0.5, laneTop = top + tall * 0.4, middle = laneTop + lane / 2, aim = at(byHands ? hands : last), root = miss > 0 ? at(sure) : aim, you = root + (at(press) - root) * soft, marked = byHands ? inks.hands : inks.chance;
    pen.fillStyle = sky;
    pen.fillRect(x0, top, width, tall + 1);
    pen.fillStyle = inks.snow;
    pen.fillRect(x0, top + tall * 0.33, width, tall * 0.67 + 1);
    pen.fillStyle = inks.snowShade;
    pen.fillRect(x0, top + tall * 0.93, width, tall * 0.07 + 1);
    pen.fillStyle = inks.road;
    pen.fillRect(x0, laneTop, width, lane);
    pen.fillStyle = inks.line;
    for (let x = x0; x < x0 + width; x += tall * 0.5) pen.fillRect(x, laneTop + lane * 0.05, tall * 0.3, Math.max(1.5, tall * 0.014));
    // Stripes for the stretch that counts as right, then the miss from there.
    pen.fillStyle = marked;
    for (let x = aim; x < at(sure); x += Math.max(5, tall * 0.09)) pen.fillRect(x, laneTop + lane * 0.14, Math.max(1.5, tall * 0.025), lane * 0.72);
    if (miss !== 0) {
      pen.fillStyle = inks.band;
      pen.fillRect(Math.min(root, you), laneTop + lane * 0.14, Math.abs(you - root), lane * 0.72);
    }
    // The bend, as a thin broken line.
    pen.fillStyle = inks.pale;
    for (let y = laneTop; y < laneTop + lane; y += lane / 6) pen.fillRect(bend - 1, y, 2, lane / 10);
    const bar = (x: number, ink: string) => {
      const w = Math.max(3, Math.min(tall * 0.07, width * 0.007));
      pen.fillStyle = inks.dark;
      pen.fillRect(x - w / 2 - 1.5, laneTop - lane * 0.12, w + 3, lane * 1.24);
      pen.fillStyle = ink;
      pen.fillRect(x - w / 2, laneTop - lane * 0.1, w, lane * 1.2);
    };
    bar(at(last), inks.chance);
    bar(at(hands), inks.hands);
    // How far out that is, written on the empty road next to it.
    const px = tall * 0.29, less = Math.max(11, tall * 0.2);
    pen.textBaseline = 'alphabetic';
    pen.font = font(less, 800, 'condensed');
    const text = shortDistance(hands), wide = pen.measureText(text).width, start = at(hands), gap = tall * 0.1, busy = [Math.min(aim, root, at(press)), Math.max(at(sure), at(press))];
    const free = (from: number) => from > x0 + 4 && (from > busy[1] + 4 || from + wide < busy[0] - 4) && [press, theirs].every((t) => t === undefined || at(t) < from - 4 || at(t) - long > from + wide + 4) && (at(last) < from || at(last) > from + wide + 4);
    const place = [start + gap, start - gap - wide, busy[1] + gap, (start + at(last) - wide) / 2].find(free);
    pen.fillStyle = contrast(inks.hands, inks.road) > 4 ? inks.hands : inks.dark;
    if (place !== undefined) pen.fillText(text, place, middle + less * 0.36);
    if (theirs !== undefined && grow > 0.9) drawCar(pen, at(theirs), middle, long * 0.86, contrast(inks.pale, inks.road) > 2 ? inks.pale : inks.dark, inks.dark, true);
    drawCar(pen, you, middle, long, inks.paint, inks.dark);

    pen.fillStyle = type;
    pen.font = font(px);
    pen.textAlign = 'left';
    pen.fillText(curve.name.replace('|', ' '), x0 + pad, top + tall * 0.275);
    pen.textAlign = 'right';
    pen.fillText(say(miss), x0 + width - pad, top + tall * 0.275);
    pen.textAlign = 'left';
  });

  // What the marks are, named once above the first strip.
  const { inks, type } = strips[0].curve.poster.colours, px = Math.max(13, names * 0.56), foot = y0 + names * 0.72;
  pen.font = font(px, 800, 'condensed');
  pen.fillStyle = type;
  const name = (text: string, left: number) => pen.fillText(text, left, foot), lengthOf = (text: string) => pen.measureText(text).width;
  const bendText = small ? 'Curve' : 'Curve starts', bendLeft = Math.min(bend - 4, x0 + width - pad - lengthOf(bendText)), chanceLeft = Math.min(at(strips[0].last) - 4, bendLeft - px - lengthOf('Last chance'));
  name(bendText, bendLeft);
  name('Last chance', chanceLeft);
  const whole = lengthOf('Real hands start here'), start = at(strips[0].hands) - 4;
  name(start + whole < chanceLeft - px ? 'Real hands start here' : 'Real hands', start + lengthOf('Real hands') < chanceLeft - px ? start : Math.max(x0 + pad, chanceLeft - px - lengthOf('Real hands')));
  const { theirs } = strips[0];
  if (friend && theirs !== undefined) {
    const x = at(theirs), w = pen.measureText(friend).width + px, y = y0 + names + tall * 0.65, left = x + w < x0 + width - pad ? x + 5 : x - long * 0.86 - w - 5;
    pen.fillStyle = inks.dark;
    pen.fillRect(left, y - px * 0.75, w, px * 1.5);
    pen.fillStyle = '#ffffff';
    pen.fillText(friend, left + px / 2, y + px * 0.34);
  }
}
