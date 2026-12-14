/** Signs that people mapped on OpenStreetMap, as `maxspeed:advisory` on the piece of road they apply to. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { findCurves, type Curve } from '../../road/curves';
import { flatGrid, type LatLon, type Point } from '../../road/geo';
import { isCurve } from '../../road/real';
import { smooth, turn } from '../../road/smooth';
import { Random } from '../random';
import { isSpeed, ourSign, signsFor, type Compared, type Source } from './compare';

const STATES = ['VT', 'PA'];
const PER_STATE = 40;
const LONGEST = 1200;
const TWO_WAY = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential']);
const UNPAVED = /^(unpaved|gravel|fine_gravel|compacted|dirt|earth|ground|sand|mud|grass|pebblestone)$/;
/** Road to look at on both sides of a stretch, and the least that has to be there beyond the curve, metres. */
const AROUND = 400;
const ROOM = 40;

interface Way {
  id: number;
  nodes: number[];
  geometry: LatLon[];
  tags: Record<string, string>;
}

interface Stretch {
  state: string;
  ways: Way[];
  nodes: number[];
  points: LatLon[];
  posted: number;
}

/** All the signs we drew, with our own speed for each. Keeps what the server says in `folder`. */
export async function mapped(folder: string): Promise<Source> {
  const dropped: Record<string, number> = {};
  const drop = (reason: string): void => void (dropped[reason] = (dropped[reason] ?? 0) + 1);
  const compared: Compared[] = [];
  let [found, drawn] = [0, 0];
  for (const state of STATES) {
    const ways = await overpass(folder, `${state}-tagged`, `[out:json][timeout:90];area["ISO3166-2"="US-${state}"]->.a;way(area.a)["maxspeed:advisory"]["highway"];out geom;`);
    found += ways.length;
    const fair = ways.filter((way) => {
      const reason = unfair(way);
      if (reason) drop(reason);
      return !reason;
    });
    const stretches = stretchesOf(state, fair).filter(({ points }) => {
      if (lengthOf(points) <= LONGEST) return true;
      drop('3 longer than 1,200 m');
      return false;
    });
    const random = new Random(2026);
    const picked = stretches.map((stretch) => ({ stretch, order: random.next() })).sort((a, b) => a.order - b.order).slice(0, PER_STATE).map(({ stretch }) => stretch);
    drawn += picked.length;
    const ids = picked.flatMap((stretch) => stretch.ways.map(({ id }) => id)).join(',');
    const around = await overpass(folder, `${state}-around`, `[out:json][timeout:90];way(id:${ids});node(w)->.n;way(bn.n)["highway"];out geom;`);
    for (const stretch of picked) {
      const result = judge(stretch, around);
      if (typeof result === 'string') drop(result);
      else compared.push(result);
    }
  }
  return { found, drawn, dropped, compared };
}

const pause = (seconds: number): Promise<void> => new Promise((done) => setTimeout(done, seconds * 1000));

/** One question, kept once answered. A busy server gets longer and longer pauses, and after five tries we leave it alone. */
async function overpass(folder: string, name: string, question: string): Promise<Way[]> {
  const file = `${folder}/${name}.json`;
  if (!existsSync(file)) {
    for (let tries = 0, wait = 60; ; tries++, wait *= 2) {
      const reply = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: { 'User-Agent': 'curve-sign-check/1.0 (one-off research script)', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: question }),
      }).catch(() => null);
      const text = reply?.ok ? await reply.text() : '';
      if (text.trimStart().startsWith('{') && !JSON.parse(text).remark) {
        writeFileSync(file, text);
        console.log(`${name}: ${(text.length / 1024).toFixed(0)} KB`);
        break;
      }
      if (reply && [400, 401, 403].includes(reply.status)) throw new Error(`The server said no (${reply.status}).`);
      if (tries === 4) throw new Error(`${name}: no answer after five tries.`);
      console.log(`${name}: busy (${reply?.status ?? 'no reply'}), waiting ${wait} s`);
      await pause(wait);
    }
    await pause(15);
  }
  return JSON.parse(readFileSync(file, 'utf8')).elements.filter((one: { type: string }) => one.type === 'way');
}

const distance = (a: LatLon, b: LatLon): number => {
  const { x, y } = flatGrid(a).toMetres(b);
  return Math.hypot(x, y);
};
const lengthOf = (points: readonly LatLon[]): number => points.reduce((sum, p, i) => (i ? sum + distance(points[i - 1], p) : 0), 0);

/** Rules 1 and 2, for one way: why it's dropped, or null. */
function unfair({ tags }: Way): string | null {
  if (!TWO_WAY.has(tags.highway) || tags.junction || UNPAVED.test(tags.surface ?? '') || /^(yes|1|-1|true|reversible)$/.test(tags.oneway ?? '')) {
    return '1 not a normal paved two-way road';
  }
  return isSpeed(speedIn(tags['maxspeed:advisory'])) ? null : '2 not a whole 5 mph from 10 to 60';
}

const speedIn = (text = ''): number | null => (/^\d+ ?mph$/.test(text) ? parseInt(text, 10) : null);
const roadOf = ({ tags }: Way): string => tags.ref ?? tags.name ?? '';

/** Ways that touch end to end, on the same road and with the same speed, are one sign. Where three meet, it stops. */
function stretchesOf(state: string, ways: readonly Way[]): Stretch[] {
  const left = new Set(ways);
  const keyOf = (way: Way): string => `${roadOf(way)}|${way.tags['maxspeed:advisory']}`;
  const ends = new Map<string, Way[]>();
  for (const way of ways) {
    if (!roadOf(way)) continue;
    for (const node of new Set([way.nodes[0], way.nodes[way.nodes.length - 1]])) {
      const key = `${node}|${keyOf(way)}`;
      ends.set(key, [...(ends.get(key) ?? []), way]);
    }
  }
  return ways.flatMap((way): Stretch[] => {
    if (!left.delete(way)) return [];
    const stretch: Stretch = { state, ways: [way], nodes: [...way.nodes], points: [...way.geometry], posted: speedIn(way.tags['maxspeed:advisory'])! };
    for (const atStart of [false, true]) {
      for (;;) {
        const node = atStart ? stretch.nodes[0] : stretch.nodes[stretch.nodes.length - 1];
        const meeting = ends.get(`${node}|${keyOf(way)}`) ?? [];
        const next = meeting.find((one) => left.has(one));
        if (!next || meeting.length > 2) break;
        left.delete(next);
        stretch.ways.push(next);
        extend(stretch, next, atStart);
      }
    }
    return [stretch];
  });
}

/** Adds a way to one end of a line of points. */
function extend(line: { nodes: number[]; points: LatLon[] }, way: Way, atStart: boolean): void {
  const node = atStart ? line.nodes[0] : line.nodes[line.nodes.length - 1];
  const forward = way.nodes[0] === node;
  const [nodes, points] = forward ? [way.nodes, way.geometry] : [[...way.nodes].reverse(), [...way.geometry].reverse()];
  if (atStart) {
    line.nodes.unshift(...nodes.slice(1).reverse());
    line.points.unshift(...points.slice(1).reverse());
  } else {
    line.nodes.push(...nodes.slice(1));
    line.points.push(...points.slice(1));
  }
}

/** Follows the road past one end: the same road if it goes on, else whatever goes nearly straight on. Returns metres added. */
function follow(line: { nodes: number[]; points: LatLon[] }, around: readonly Way[], road: string, atStart: boolean): number {
  let added = 0;
  const used = new Set<number>();
  while (added < AROUND) {
    const [node, here, before] = atStart
      ? [line.nodes[0], line.points[0], line.points[1]]
      : [line.nodes[line.nodes.length - 1], line.points[line.points.length - 1], line.points[line.points.length - 2]];
    const grid = flatGrid(here);
    const back = grid.toMetres(before);
    const choices = around.flatMap((way) => {
      const i = way.nodes.indexOf(node);
      if (i < 0 || used.has(way.id) || way.nodes[0] === way.nodes[way.nodes.length - 1]) return [];
      return [-1, 1].flatMap((step) => {
        const next = way.geometry[i + step];
        if (!next || line.nodes.includes(way.nodes[i + step])) return [];
        const to = grid.toMetres(next);
        const bend = Math.abs(turn(-back.x, -back.y, to.x, to.y)) * (180 / Math.PI);
        const same = road !== '' && roadOf(way) === road;
        return bend < (same ? 75 : 40) ? [{ way, i, step, rank: bend + (same ? 0 : 1000) }] : [];
      });
    });
    const best = choices.sort((a, b) => a.rank - b.rank)[0];
    if (!best) break;
    used.add(best.way.id);
    const piece: Way = best.step > 0
      ? { ...best.way, nodes: best.way.nodes.slice(best.i), geometry: best.way.geometry.slice(best.i) }
      : { ...best.way, nodes: best.way.nodes.slice(0, best.i + 1), geometry: best.way.geometry.slice(0, best.i + 1) };
    added += lengthOf(piece.geometry);
    extend(line, piece, atStart);
  }
  return added;
}

/** The curve the sign is about and our speed for it, or why it's dropped, by rules 4 and 5. */
function judge(stretch: Stretch, around: readonly Way[]): Compared | string {
  const line = { nodes: [...stretch.nodes], points: [...stretch.points] };
  const road = roadOf(stretch.ways[0]);
  const own = new Set(stretch.ways.map(({ id }) => id));
  const others = around.filter(({ id, tags }) => !own.has(id) && tags.highway);
  const before = follow(line, others, road, true);
  follow(line, others, road, false);
  const grid = flatGrid(stretch.points[0]);
  const smoothed = smooth(line.points.map((p): Point => grid.toMetres(p)));
  const { ds, kappa } = smoothed;
  const whole = (kappa.length - 1) * ds;
  // The smoothed line is a hair longer or shorter than the map's own.
  const scale = whole / lengthOf(line.points);
  const [from, to] = [before * scale, (before + lengthOf(stretch.points)) * scale];
  const here = findCurves(smoothed).filter(isCurve).filter((curve) => {
    const at = tightest(kappa, ds, curve);
    return at >= from && at <= to;
  });
  if (!here.length) return '4 no curve found on the stretch';
  const worst = here.reduce((a, b) => (ourSign(b, 'dry') < ourSign(a, 'dry') ? b : a));
  if (worst.start < ROOM || whole - worst.end < ROOM) return '5 the road ends too close to the curve';
  const i = Math.round(tightest(kappa, ds, worst) / ds);
  const place = grid.toLatLon({ x: smoothed.mapX[i], y: smoothed.mapY[i] });
  return {
    place: `${stretch.state} ${road || 'unnamed'}`,
    id: `way ${stretch.ways[0].id}`,
    at: [Number(place.lat.toFixed(5)), Number(place.lon.toFixed(5))],
    posted: stretch.posted,
    limit: speedIn(stretch.ways[0].tags.maxspeed),
    ...signsFor(worst),
  };
}

/** Where a curve bends most over 20 m, in metres along the line. */
function tightest(kappa: Float64Array, ds: number, { start, end }: Curve): number {
  const reach = Math.round(10 / ds);
  let [most, at] = [0, start];
  for (let i = Math.round(start / ds); i <= Math.min(kappa.length - 1, Math.round(end / ds)); i++) {
    let sum = 0;
    for (let k = Math.max(0, i - reach); k <= Math.min(kappa.length - 1, i + reach); k++) sum += Math.abs(kappa[k]);
    if (sum > most) [most, at] = [sum, i * ds];
  }
  return at;
}
