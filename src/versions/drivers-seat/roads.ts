import type { Road } from '../../core/sim';

/** One stretch of a made-up road: how long it is, and how it bends. Positive radius is left, 0 is straight. */
type Stretch = [length: number, radius: number];

/** Straight road blends into a bend over about this many metres, the way real roads do. */
const EASE = 14;

/** Joins stretches into one smooth road. `curve` says which stretch is the one this is all about. */
function build(stretches: Stretch[], curve: number, name: string): Road {
  const ds = 1;
  const raw: number[] = [];
  let start = 0, end = 0;
  stretches.forEach(([length, radius], i) => {
    if (i === curve) start = raw.length;
    for (let k = 0; k < length; k++) raw.push(radius ? 1 / radius : 0);
    if (i === curve) end = raw.length;
  });
  const n = raw.length, half = EASE / 2;
  const road: Road = {
    ds, n, lane: 3.6, name,
    x: new Float64Array(n), y: new Float64Array(n), psi: new Float64Array(n), kappa: new Float64Array(n), z: new Float64Array(n),
    curve: { start, end, radius: Math.abs(stretches[curve][1]), left: stretches[curve][1] > 0 },
  };
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = -half; k <= half; k++) sum += raw[Math.max(0, Math.min(n - 1, i + k))];
    road.kappa[i] = sum / (EASE + 1);
  }
  for (let i = 1; i < n; i++) {
    const turn = ((road.kappa[i] + road.kappa[i - 1]) / 2) * ds, way = road.psi[i - 1] + turn / 2;
    road.psi[i] = road.psi[i - 1] + turn;
    road.x[i] = road.x[i - 1] + Math.cos(way) * ds;
    road.y[i] = road.y[i - 1] + Math.sin(way) * ds;
  }
  return road;
}

/**
 * Some real bends go on and on before they get tight. Seen from the driver's seat the curve starts where it
 * tightens, so that's where distances count from.
 */
export function fromTightest(road: Road): Road {
  const { start, end } = road.curve, hard = Array.from(road.kappa.slice(Math.round(start / road.ds), Math.round(end / road.ds)), Math.abs), most = Math.max(...hard);
  const reaches = (share: number) => hard.findIndex((bend) => bend >= share * most) * road.ds;
  return reaches(0.65) < 100 ? road : { ...road, curve: { ...road.curve, start: start + reaches(0.8) } };
}

/** Metres of road before the curve. Enough for the fastest the dial goes. */
const LEAD: Stretch[] = [[150, 0], [110, -900], [40, 0], [90, 1100], [80, 0]];

/** The road you're already on when the page opens. */
export const firstRoad = (radius = 80): Road =>
  build([...LEAD, [Math.round(1.6 * radius), radius], [60, 0], [120, -420], [160, 0]], LEAD.length, 'County Road 9');
