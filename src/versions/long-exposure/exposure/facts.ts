/** What a photograph says, in metres before the curve. Below zero is inside it. */
import { brakingDistance, curveSpeedLimit, driveWith, F, ordinaryDriver, startState, stateAt, STRIDE, type Drive, type Road, type Setup } from '../../../core/sim';
import type { Exposure, Scene } from './types';

/** A person, not a search: a second to get a foot to the brake, then firm braking in a straight line. */
export const REACTS = 1, FIRM = 0.6;

/** Where a person has to go for the brake to be slow enough when the curve starts. 0 when they needn't. */
export function personBrakes({ road, setup }: Pick<Scene, 'road' | 'setup'>): number {
  const limit = curveSpeedLimit(road.curve.radius, setup.grip);
  return setup.speed <= limit ? 0 : setup.speed * REACTS + brakingDistance(setup.speed, limit, FIRM * setup.grip);
}

/** What happens when nobody steps in. It takes a fifth of a millisecond, so nobody has to wait for it. */
export const driveOf = ({ road, from, setup }: Scene): Drive => driveWith(road, startState(road, setup, from), setup, ordinaryDriver);

/** The same for a drive that's known to end badly. Right at what the curve can hold, there's nothing to brake off but a person still needs their second. */
const neededFor = (scene: Pick<Scene, 'road' | 'setup'>, crashes: boolean): number => (crashes ? Math.max(scene.setup.speed * REACTS, personBrakes(scene)) : 0);

/** When the drive passed a place, in seconds. `s` is metres along the road. */
export function passed(drive: Drive, s: number): number {
  for (let k = 0; k < drive.frames; k++) if (drive.data[k * STRIDE + F.s] >= s) return k * drive.dt;
  return (drive.frames - 1) * drive.dt;
}

/** Metres left before the curve at a moment of the drive. */
export const before = ({ drive, road }: Pick<Exposure, 'drive' | 'road'>, t: number): number => road.curve.start - stateAt(drive, t / drive.dt).s;

export interface Facts {
  road: Road;
  setup: Setup;
  /** False when the car just goes round. */
  crashes: boolean;
  person: number;
  /** Where the last ordinary driver who still made it went for the brake. Null when none did. */
  quick: number | null;
  /** Where the last line that stays starts. Null when there is none. */
  last: number | null;
  /** From here on it's proven too late for any car. Null when there's no proof. */
  late: number | null;
  /** True when that's already so from the first moment. */
  hopeless: boolean;
  /** Road there is in the photo before the curve. */
  room: number;
  /** Drives the search went through. */
  tried: number;
  /** False while a strip is ahead of the search. Then the lines on show belong to a slightly different drive. */
  settled: boolean;
}

/** The stretch of road where only perfect hands still save it, in metres before the curve. Null when there's none to speak of. */
export function skilled({ crashes, person, quick, last, room }: Facts): { from: number; to: number } | null {
  const from = Math.min(person, room, quick ?? Infinity);
  return crashes && last !== null && from - last > 1 ? { from, to: last } : null;
}

export function factsOf(exposure: Exposure): Facts {
  const { road, setup, from, chance, timing, ordinary } = exposure, quickest = ordinary.findLastIndex((n) => n > 0);
  const crashes = chance.leavesAt !== null;
  return {
    road, setup, crashes, person: neededFor(exposure, crashes),
    quick: quickest < 0 ? null : before(exposure, timing.moments[quickest]),
    last: chance.t === null ? null : before(exposure, chance.t),
    late: chance.hopelessFrom ? before(exposure, chance.hopelessFrom) : null,
    hopeless: chance.hopelessFrom === 0, room: road.curve.start - from, tried: chance.tried, settled: true,
  };
}

/** The facts between two photographs, so the numbers run along with a strip instead of jumping. */
export function mixFacts(a: Facts, b: Facts, mix: number): Facts {
  const near = mix < 0.5 ? a : b, between = (x: number, y: number): number => x + (y - x) * mix;
  if (a.crashes !== b.crashes) return near;
  return {
    ...near,
    setup: { speed: between(a.setup.speed, b.setup.speed), grip: between(a.setup.grip, b.setup.grip) },
    person: between(a.person, b.person), room: between(a.room, b.room),
    quick: a.quick === null || b.quick === null ? near.quick : between(a.quick, b.quick),
    last: a.last === null || b.last === null ? near.last : between(a.last, b.last),
    late: a.late === null || b.late === null ? near.late : between(a.late, b.late),
  };
}

/** The part of a drive that needs no search: whether it ends badly, and where a person would have to brake. */
export type Asked = Pick<Facts, 'road' | 'setup' | 'crashes' | 'person' | 'room'>;

export function askAbout(scene: Scene): Asked {
  const crashes = driveOf(scene).leftLaneAt !== null;
  return { road: scene.road, setup: scene.setup, crashes, person: neededFor(scene, crashes), room: scene.road.curve.start - scene.from };
}

/** What can be said about a drive while the lines on show still catch up with it. `exact` when they already have. */
export function ahead(shown: Facts, asked: Asked, exact: boolean): Facts {
  if (shown.crashes !== asked.crashes) return { ...shown, ...asked, quick: null, last: null, late: null, hopeless: false, settled: false };
  return { ...shown, ...asked, settled: exact };
}
