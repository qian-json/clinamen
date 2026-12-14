/**
 * What buildings look like, and the ones made up for towns where nobody has drawn them on the map yet. All of it is in the
 * metres of the curve's own road, so the board and the drive get the same houses in the same places.
 */
import type { RealCurve } from '../../../core/road';
import type { Road } from '../../../core/sim';
import { wholeRoad } from '../../drive/course';
import { townOf } from './around';
import { beside, spotAt } from './cut';
import { dice } from './random';
import { GENTLE, reliefAt } from './relief';
import { lengths, tidyStreets, wayAt, type Point, type SideStreet, type Street } from './streets';

export interface Footprint {
  /** Its outline on the ground, counter-clockwise. */
  corners: readonly Point[];
  /** Square metres. */
  area: number;
}

export interface Looks {
  wall: string;
  roof: string;
  /** Metres from the ground to the eaves. */
  tall: number;
  /** A flat roof, for shops, schools and barns. */
  flat: boolean;
}

const WALLS = ['#c8bda6', '#b05a45', '#7f9fb5', '#d9c088', '#93a98c', '#c98a62', '#e3e2da', '#5f7f99'];
const ROOFS = ['#4b4f55', '#6d4a3d', '#3f5560', '#7a5a45'];
/** Square metres: sheds are smaller than the first, and roofs are flat over the second. */
const [SHED, FLAT] = [60, 420];

/** The same for the same building every time. `corners` as the map has them, before anything is turned. */
export function looksOf({ corners: [{ x, y }], area }: Footprint): Looks {
  const roll = dice(Math.round(x * 31 + y * 17));
  const [wall, roof, more] = [roll(), roll(), roll()];
  return {
    wall: WALLS[Math.floor(wall * WALLS.length)], roof: ROOFS[Math.floor(roof * ROOFS.length)],
    tall: area < SHED ? 2.6 : area < FLAT ? 4 + more * 1.2 : 6 + more * 4, flat: area > FLAT,
  };
}

/** With no more real buildings than this nearby, in metres, a town gets a few toy houses nobody claims are real. */
const [FEW, NEAR] = [4, 115];
const HOUSES = 40;
/** It takes this much town, on land no hillier than this. What looks like streets on a mountain is mostly ski runs and tracks. */
const [VILLAGE, STEEP] = [0.22, 0.55];
/** Metres between two places for a house along a street, from the kerb to its middle, and from there to one behind it. */
const [LOT, YARD, ROW] = [27, 13, 18];
/** No wall stands closer than this to the middle of your lane, in metres. A car that slides off needs the room. */
const CLEAR = 15;
/** From where to where along the main road there are houses, in metres from the start of the curve. */
const [FIRST, LAST] = [-210, 156];

const known = new WeakMap<RealCurve, Promise<Footprint[]>>();

/**
 * Houses for a town whose buildings nobody has drawn on the map yet. Empty where the map has buildings, and where it isn't
 * a town. `around` is what `fetchNeighbourhood(curve, toRoad(curve))` found.
 */
export function madeUpHouses(curve: RealCurve, around: { streets: readonly Street[]; buildings: readonly Footprint[] }): Promise<Footprint[]> {
  let houses = known.get(curve);
  if (!houses) known.set(curve, (houses = (curve.at ? reliefAt(curve.at) : Promise.resolve(null)).then((relief) => makeUp(wholeRoad(curve), curve, around, relief?.hills ?? GENTLE))));
  return houses;
}

function makeUp(road: Road, { start, left }: RealCurve, around: Parameters<typeof madeUpHouses>[1], hills: number): Footprint[] {
  const here = spotAt({ road }, 0);
  const close = around.buildings.filter(({ corners: [p] }) => Math.hypot(p.x - here.x, p.y - here.y) < NEAR).length;
  if (close > FEW || hills > STEEP) return [];
  const streets = tidyStreets(road, around.streets);
  if (townOf(streets, around.buildings.length, here) < VILLAGE) return [];
  // Only beside the part of the road that the map knows.
  const [first, last] = [Math.max(FIRST, -start), Math.min(LAST, (road.n - 1) * road.ds - road.curve.start)];
  const spots = Array.from({ length: Math.max(2, Math.floor((last - first) / 6)) }, (_, i) => spotAt({ road }, first + i * 6));
  // The road itself gets some too, on its far side, where they hide nothing.
  return alongStreets(road, { line: spots.map((spot) => ({ ...spot, half: 7.5 })) }, left ? 1 : -1, streets, around);
}

/** Small houses on both sides of the streets, with gaps, and on the `far` side of the main road. */
function alongStreets(road: Road, main: SideStreet, far: number, streets: readonly SideStreet[], around: { streets: readonly Street[]; buildings: readonly Footprint[] }): Footprint[] {
  const roll = dice(23);
  const spots: Point[] = around.buildings.map(({ corners }) => corners[0]);
  const houses: Footprint[] = [];
  for (const street of [main, ...streets]) {
    const { line } = street;
    const along = lengths(line);
    for (let s = LOT * (0.6 + roll() * 0.5), i = 0; s < along.at(-1)! && houses.length < HOUSES; s += LOT * (0.85 + roll() * 0.4)) {
      while (along[i] < s) i++;
      const way = wayAt(line, i);
      for (const side of [-1, 1]) {
        const [luck, long, wide, yard] = [roll(), 10 + roll() * 5, 7.5 + roll() * 2, YARD + roll() * 3];
        if (luck > 0.55 || (street === main && side !== far)) continue;
        // Where another street takes the place, it stands one row back.
        for (const row of [0, ROW]) {
          const out = line[i].half + yard + row;
          const p = { x: line[i].x - way.y * side * out, y: line[i].y + way.x * side * out };
          const corner = (u: number, v: number) => ({ x: p.x + way.x * u * long - way.y * v * wide, y: p.y + way.y * u * long + way.x * v * wide });
          const corners = [corner(-0.5, -0.5), corner(0.5, -0.5), corner(0.5, 0.5), corner(-0.5, 0.5)];
          if (spots.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 22) || around.streets.some((other) => runsBy(other, p))) continue;
          if (corners.some(({ x, y }) => Math.abs(beside({ road }, x, y).n) < CLEAR)) continue;
          spots.push(p);
          houses.push({ corners, area: long * wide });
          break;
        }
      }
    }
  }
  return houses;
}

/** Would a house here stand on that street? */
const runsBy = ({ line, width }: Street, p: Point): boolean => line.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < width / 2 + 9);
