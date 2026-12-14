/** Names and road numbers, drawn over the land each picture. Each one is painted once and then only moved. */
import type { Point } from '../../core/road/geo';
import { ROAD_KINDS, type MapTile } from '../../core/road/tiles';
import type { Eye } from './eye';

const FONT = '"Overpass Variable", Overpass, sans-serif';

interface Label {
  text: string;
  kind: 'town' | 'village' | 'road' | 'shield';
  /** Lower goes first. */
  order: number;
  at: Point;
  /** The two ends of the straight part a road's name lies along. */
  along?: [Point, Point];
}

interface Sprite {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

export interface Labels {
  readonly canvas: HTMLCanvasElement;
  setSquares(squares: readonly MapTile[]): void;
  /** Places on the page that names must keep clear of, such as signs. */
  draw(eye: Eye, heightAt: (x: number, y: number) => number, keepClear: readonly Box[], alpha: number): void;
  resize(width: number, height: number, ratio: number): void;
}

export type Box = [left: number, top: number, right: number, bottom: number];

export function createLabels(): Labels {
  const canvas = document.createElement('canvas');
  canvas.className = 'map-names';
  const pen = canvas.getContext('2d')!;
  const sprites = new Map<string, Sprite>();
  let labels: Label[] = [];
  let ratio = 1;
  let [width, height] = [1, 1];

  return {
    canvas,
    resize(w, h, r) {
      if (r !== ratio) sprites.clear();
      [width, height, ratio] = [w, h, r];
      canvas.width = Math.round(w * r);
      canvas.height = Math.round(h * r);
    },
    setSquares(squares) {
      const found = squares.flatMap(labelsOf);
      labels = found.sort((a, b) => a.order - b.order);
    },
    draw(eye, heightAt, keepClear, alpha) {
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.clearRect(0, 0, canvas.width, canvas.height);
      if (alpha <= 0.01) return;
      pen.globalAlpha = alpha;
      const taken: Box[] = [...keepClear];
      const used = new Map<string, Point[]>();
      const spot = { x: 0, y: 0, w: 0 };
      const place = (p: Point) => {
        eye.toPage(p.x, p.y, heightAt(p.x, p.y), spot);
        return { x: spot.x, y: spot.y, w: spot.w };
      };
      for (const label of labels) {
        if (label.kind === 'road' && eye.zoom < 13.4) continue;
        if (label.kind === 'village' && eye.zoom < 10.5) continue;
        const at = place(label.at);
        // What's far off in the haze stays unnamed.
        if (at.w <= 0 || at.w > eye.pose.distance * 1.9 || at.x < 0 || at.y < 0 || at.x > width || at.y > height) continue;
        const others = used.get(label.text);
        if (others && (label.kind === 'town' || label.kind === 'village' || others.some((o) => Math.hypot(o.x - at.x, o.y - at.y) < 340))) continue;
        const sprite = spriteFor(label);
        let angle = 0;
        if (label.along) {
          const [a, b] = label.along.map(place);
          if (a.w <= 0 || b.w <= 0 || Math.hypot(b.x - a.x, b.y - a.y) < sprite.width) continue;
          angle = Math.atan2(b.y - a.y, b.x - a.x);
          if (Math.abs(angle) > Math.PI / 2) angle -= Math.sign(angle) * Math.PI;
        }
        const [c, s] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))];
        const [hw, hh] = [(sprite.width * c + sprite.height * s) / 2 + 4, (sprite.width * s + sprite.height * c) / 2 + 2];
        const box: Box = [at.x - hw, at.y - hh, at.x + hw, at.y + hh];
        if (taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
        taken.push(box);
        used.set(label.text, [...(others ?? []), at]);
        const [cos, sin] = [Math.cos(angle) * ratio, Math.sin(angle) * ratio];
        // Upright words sit on whole pixels, so they stay sharp.
        const [x, y] = angle ? [at.x * ratio, at.y * ratio] : [Math.round(at.x * ratio), Math.round(at.y * ratio)];
        pen.setTransform(cos, sin, -sin, cos, x, y);
        pen.drawImage(sprite.canvas, -sprite.width / 2, -sprite.height / 2, sprite.width, sprite.height);
      }
      pen.globalAlpha = 1;
    },
  };

  function spriteFor(label: Label): Sprite {
    const key = `${label.kind}${label.text}`;
    let sprite = sprites.get(key);
    if (!sprite) sprites.set(key, (sprite = label.kind === 'shield' ? paintShield(label.text, ratio) : paintWords(label.text, label.kind, ratio)));
    return sprite;
  }
}

function sheet(width: number, height: number, ratio: number): { sprite: Sprite; pen: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * ratio);
  canvas.height = Math.ceil(height * ratio);
  const pen = canvas.getContext('2d')!;
  pen.scale(ratio, ratio);
  pen.textAlign = 'center';
  pen.textBaseline = 'alphabetic';
  return { sprite: { canvas, width, height }, pen };
}

const measure = document.createElement('canvas').getContext('2d')!;

function paintWords(text: string, kind: Label['kind'], ratio: number): Sprite {
  const size = kind === 'town' ? 21 : kind === 'village' ? 16 : 13;
  const font = `${kind === 'road' ? 600 : 750} ${size}px ${FONT}`;
  measure.font = font;
  const { sprite, pen } = sheet(measure.measureText(text).width + 12, size * 1.6, ratio);
  pen.font = font;
  pen.lineJoin = 'round';
  pen.lineWidth = kind === 'road' ? 4 : 5;
  pen.strokeStyle = 'rgba(246, 249, 253, 0.92)';
  pen.strokeText(text, sprite.width / 2, size * 1.12);
  pen.fillStyle = kind === 'road' ? '#39434f' : '#14181d';
  pen.fillText(text, sprite.width / 2, size * 1.12);
  return sprite;
}

/** Road numbers on the plates they wear in real life: interstate, US highway, or a plain white plate. */
function paintShield(ref: string, ratio: number): Sprite {
  const interstate = /^I-?\s?(\d+)/.exec(ref);
  const highway = /^US (\d+)/.exec(ref);
  const number = interstate?.[1] ?? highway?.[1] ?? ref;
  const size = interstate || highway ? (number.length > 2 ? 12 : 14) : 12;
  const font = `800 ${size}px ${FONT}`;
  measure.font = font;
  const words = measure.measureText(number).width;
  const w = interstate || highway ? (number.length > 2 ? 33 : 28) : words + 13;
  const { sprite, pen } = sheet(w + 2, interstate || highway ? 30 : 22, ratio);
  pen.translate(1, 1);
  if (interstate) {
    shield(pen, w, 28, 0);
    pen.fillStyle = '#fff';
    pen.fill();
    pen.save();
    shield(pen, w, 28, 1.6);
    pen.clip();
    pen.fillStyle = '#1c4f97';
    pen.fillRect(0, 0, w, 28);
    pen.fillStyle = '#b3242c';
    pen.fillRect(0, 0, w, 8.4);
    pen.fillStyle = '#fff';
    pen.fillRect(0, 8.4, w, 1.4);
    pen.restore();
    pen.fillStyle = '#fff';
  } else if (highway) {
    pen.fillStyle = '#14181d';
    pen.beginPath();
    pen.roundRect(0, 0, w, 28, 4);
    pen.fill();
    shield(pen, w, 28, 2.4);
    pen.fillStyle = '#fff';
    pen.fill();
    pen.fillStyle = '#14181d';
  } else {
    pen.beginPath();
    pen.roundRect(0.75, 0.75, w - 1.5, 18.5, 4);
    pen.fillStyle = '#fff';
    pen.fill();
    pen.lineWidth = 1.5;
    pen.strokeStyle = '#14181d';
    pen.stroke();
    pen.fillStyle = '#14181d';
  }
  pen.font = font;
  pen.fillText(number, w / 2, interstate ? 22 : highway ? 19.5 : 14.5);
  return sprite;
}

function shield(pen: CanvasRenderingContext2D, w: number, h: number, inset: number): void {
  const [l, r, t, b, m] = [inset, w - inset, inset, h - inset, w / 2];
  pen.beginPath();
  pen.moveTo(m, t + 2);
  pen.quadraticCurveTo(r - w * 0.28, t + 3.2, r - w * 0.14, t);
  pen.quadraticCurveTo(r - 1, t + h * 0.16, r - 0.5, t + h * 0.34);
  pen.quadraticCurveTo(r + 0.5, b - h * 0.22, m, b);
  pen.quadraticCurveTo(l - 0.5, b - h * 0.22, l + 0.5, t + h * 0.34);
  pen.quadraticCurveTo(l + 1, t + h * 0.16, l + w * 0.14, t);
  pen.quadraticCurveTo(l + w * 0.28, t + 3.2, m, t + 2);
  pen.closePath();
}

function labelsOf(tile: MapTile): Label[] {
  const labels: Label[] = tile.places.map((p) => ({ text: p.name, kind: p.rank <= 2 ? 'town' : 'village', order: p.rank, at: p }));
  const best = new Map<string, Label & { room: number }>();
  for (const road of tile.roads) {
    if (road.link) continue;
    const order = 100 + ROAD_KINDS.indexOf(road.kind) * 20;
    const spot = longest(road.points);
    if (!spot) continue;
    const ref = road.refs[0];
    for (const [text, kind] of [[ref, 'shield'], [road.name, 'road']] as const) {
      if (!text || (kind === 'shield' && text.length > 8)) continue;
      const known = best.get(kind + text);
      if (known && known.room >= spot.room) continue;
      best.set(kind + text, { text, kind, order: order + (kind === 'road' ? 5 : 0), at: spot.at, room: spot.room, ...(kind === 'road' ? { along: spot.along } : {}) });
    }
  }
  return [...labels, ...best.values()];
}

/** The longest nearly straight part of a road, where its name reads best. */
function longest(points: Int32Array): { at: Point; along: [Point, Point]; room: number } | null {
  let best: { at: Point; along: [Point, Point]; room: number } | null = null;
  for (let i = 0; i + 3 < points.length; ) {
    const heading = Math.atan2(points[i + 3] - points[i + 1], points[i + 2] - points[i]);
    let j = i + 2;
    while (j + 3 < points.length && Math.cos(Math.atan2(points[j + 3] - points[j + 1], points[j + 2] - points[j]) - heading) > 0.96) j += 2;
    const [a, b] = [{ x: points[i], y: points[i + 1] }, { x: points[j], y: points[j + 1] }];
    const room = Math.hypot(b.x - a.x, b.y - a.y);
    if (!best || room > best.room) best = { at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, along: [a, b], room };
    i = j;
  }
  return best;
}
