/**
 * Where to start slowing down for every curve on the map, on each of the five roads at once, so turning the dial only
 * looks an answer up. It's the same instant answer the table gives while its knob turns. A curve takes a few
 * milliseconds, so they're worked out a few at a time between pictures.
 */
import type { OwnCar } from '../../core/cars';
import { cutCurve, toRoad, type RealCurve } from '../../core/road';
import type { RoadCurve } from '../../core/road/pick';
import { gripOn, mphToMps, roughSlowDown, SURFACES, type Road, type SurfaceId, type TyreId } from '../../core/sim';
import { approachTo } from '../drive/approach';
import { PACE, type WholeRoad } from './wholeRoad';

export interface Driving {
  /** Metres a second. */
  speed: number;
  car: OwnCar;
  tyres: TyreId;
}

/** One curve, as you meet it driving one way. */
export interface Bend {
  road: WholeRoad;
  curve: RoadCurve;
}

/** A curve with its answers. */
export interface Spot extends Bend {
  /** How fast you'd come to it, in metres a second. */
  speed: number;
  /** Metres before the curve to start slowing down. 0 where that speed is already right. */
  back: Record<SurfaceId, number>;
}

/** As fast as asked, but no faster than people drive that kind of road. */
export const speedOn = (road: WholeRoad, speed: number): number => Math.min(speed, mphToMps(PACE[road.kind] ?? 65));

/** Where nothing works at that speed, the sign stands about this far out, in metres. */
const NOWHERE = 900;
/** Longest to keep the page busy in one go, in ms. */
const SLICE = 5;

const cuts = new WeakMap<RoadCurve, { real: RealCurve; drawn: Road }>();

function cut({ road, curve }: Bend): { real: RealCurve; drawn: Road } {
  let made = cuts.get(curve);
  if (!made) {
    const real = cutCurve(road, curve, { place: road.place });
    cuts.set(curve, (made = { real, drawn: approachTo(toRoad(real)) }));
  }
  return made;
}

/** The curve by itself, for the table. */
export const realCurve = (bend: Bend): RealCurve => cut(bend).real;

export function spotFor(bend: Bend, { speed: asked, car, tyres }: Driving): Spot {
  const { drawn } = cut(bend);
  const speed = speedOn(bend.road, asked);
  const back = Object.fromEntries(SURFACES.map(({ id }) => {
    const answer = roughSlowDown(drawn, { speed, grip: gripOn(id, tyres), surface: id, car: car.spec });
    return [id, answer.kind === 'slow' ? Math.max(0, drawn.curve.start - answer.start) : answer.kind === 'fine' ? 0 : NOWHERE];
  })) as Record<SurfaceId, number>;
  return { road: bend.road, curve: bend.curve, speed, back };
}

export interface SpotFinder {
  /** Work these out. `found` gets them all at once, in the same order. Whatever was being worked out before is dropped. */
  ask(bends: readonly Bend[], driving: Driving): void;
}

export function createSpotFinder(found: (spots: readonly Spot[]) => void): SpotFinder {
  let timer = 0;
  /** Answers so far, for one speed, car and set of tyres. */
  let known = new Map<RoadCurve, Spot>();
  let knownFor = '';
  return {
    ask(bends, driving) {
      clearTimeout(timer);
      const asked = JSON.stringify([driving.speed, driving.car.spec, driving.tyres]);
      if (asked !== knownFor) known = new Map();
      knownFor = asked;
      // Only what's still on the map is worth keeping.
      known = new Map(bends.flatMap(({ curve }) => (known.has(curve) ? [[curve, known.get(curve)!]] : [])));
      const work = () => {
        const until = performance.now() + SLICE;
        for (const bend of bends) {
          if (known.has(bend.curve)) continue;
          if (performance.now() > until) return void (timer = setTimeout(work, 8) as unknown as number);
          known.set(bend.curve, spotFor(bend, driving));
        }
        found(bends.map(({ curve }) => known.get(curve)!));
      };
      work();
    },
  };
}
