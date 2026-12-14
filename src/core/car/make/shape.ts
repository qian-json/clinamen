/**
 * A car's body as one smooth distance field. The side view, the plan view and the cross-section are
 * each drawn as curves. The solid is where they overlap, with rounded joins.
 */
import { box, bspline, bump, graph, outlineField, smax, smin, smooth } from './curves';
import type { Design } from './design';
import type { Field } from './mesh';

export type Shape = ReturnType<typeof shapeOf>;

export function shapeOf(d: Design) {
  const [frontAxle, rearAxle] = d.axles, long = [d.tail - 0.325, d.nose + 0.315] as const;
  const lower = outlineField(bspline(d.lower, true), ...long, 0, d.tall - 0.162);
  const upper = outlineField(bspline(d.upper, true), ...long, 0.5, d.tall + 0.238);
  const plan = graph(d.plan), overWheels = graph(d.overWheels), overDoors = graph(d.overDoors), cabin = graph(d.cabin), cabinPlan = graph(d.cabinPlan);

  /** The windscreen and nose are bowed as seen from above: this is how far their edges sit back. */
  const screenBow = (y: number) => d.bow.screen * (y / 0.7) ** 2;
  const bowed = ([square, fourth]: [number, number], q: number) => square * q + fourth * q * q;
  const noseBow = (y: number) => bowed(d.bow.nose, (y / 0.8) ** 2);
  /** Distance walked round the nose or tail from the middle of the car, as seen from above. */
  const roundNose = (x: number, y: number) => Math.abs(y) + d.nose - x;
  const roundTail = (x: number, y: number) => Math.abs(y) + x - d.tail;

  /** Door handles sit over shallow dishes, so fingers fit behind them. */
  const dish = (x: number, z: number) => {
    const v = (z - d.handles.z) / 0.038;
    if (Math.abs(v) > 1.8) return 0;
    return d.handles.dish * d.handles.x.reduce((sum, at) => sum + Math.exp(-(((x - at) / 0.07) ** 4) - v ** 4), 0);
  };
  const [[rearMuch, rearAt, rearTall, rearLong], [frontMuch, frontAt, frontTall, frontLong]] = d.haunch, [a0, a1, b0, b1] = d.doorZone;
  const sideWidth = (x: number, z: number) => {
    const doors = smooth(a0, a1, x) * (1 - smooth(b0, b1, x));
    const haunch = rearMuch * bump(z, rearAt, rearTall) * bump(x, rearAxle, rearLong) + frontMuch * bump(z, frontAt, frontTall) * bump(x, frontAxle, frontLong);
    return plan(x) - dish(x, z) + haunch + overWheels(z) * (1 - doors) + overDoors(z) * doors;
  };

  /** The hollow the rear number plate sits in. */
  const plateHollow = (x: number, y: number, z: number) =>
    x > d.tail + 0.425 ? 0 : d.plates.hollow * (1 - smooth(-0.026, 0.006, box(y, z - d.plates.rear, 0.212, 0.098, 0.03)));
  const { vent } = d;
  const vents = (x: number, y: number, z: number) => {
    if (!vent || x < d.nose - 0.385) return 0;
    const t = roundNose(x, y);
    return vent.deep * (1 - smooth(-0.04, 0.03, vent.g(t, z))) * (1 - 0.75 * smooth(...vent.fade, t));
  };

  const [bonnetSquare, bonnetFourth] = d.bow.bonnet, { corners } = d;
  const lowerBody: Field = (x, y, z) => {
    const a = Math.abs(y), q = (a / 0.8) ** 2, front = smooth(...d.middle.body, x);
    const bow = noseBow(y) * front - (1 - front) * bowed(d.bow.tail, q), top = smooth(0.62, 0.95, z);
    const side = lower(x + bow, z + top * (bonnetSquare * q + bonnetFourth * q * q));
    const ends = smooth(...corners.front, x) + smooth(...corners.back, x);
    const skin = smax(side, a - sideWidth(x, z), corners.edge + ends * corners.round * (1 - 0.45 * smooth(...corners.sharper, z)));
    return skin + plateHollow(x, y, z) + vents(x, y, z);
  };
  const upperBody: Field = (x, y, z) => {
    const a = Math.abs(y), q = (a / 0.7) ** 2, front = smooth(...d.middle.cabin, x);
    const side = upper(x + front * screenBow(y) - (1 - front) * d.bow.back * q, z + d.bow.roof * q);
    return smax(side, (a - cabin(z) - cabinPlan(x)) * 0.93, d.cabinEdge);
  };
  const whole: Field = (x, y, z) => smin(lowerBody(x, y, z), upperBody(x, y, z), d.fold), { carve } = d;
  const body: Field = carve ? (x, y, z) => smax(whole(x, y, z), -carve(x, y, z), 0.03) : whole;

  return { design: d, body, plan, cabin, cabinPlan, screenBow, noseBow, roundNose, roundTail };
}
