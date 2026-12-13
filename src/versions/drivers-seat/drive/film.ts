import {
  CAR, driveSeconds, F, overLine, run, splice, stateAt, STRIDE, type Drive, type Hands, type Sim,
} from '../../../core/sim';
import { nearestIndex } from '../../../core/sim/track';
import { frameAt, type Answer, type Case } from './case';

/** A drive to watch from the driver's seat. Times run on the clock of the case it belongs to. */
export interface Film {
  drive: Drive;
  /** When the perfect hands take over, and when there's nothing more to see. */
  from: number;
  until: number;
  /** Metres left before the car is over the edge line, and when that was least. Below zero it's over. */
  closest: number;
  closestAt: number;
  room(t: number): number;
}

/** The same hands twice: from the last chance, where they make it, and from a little later, where they don't. */
export interface Films {
  made: Film;
  late: Film | null;
  /** How much later the second one starts, in metres. Null when that's one length of the car. */
  by: number | null;
  /** Other ways the search tried from there, with none that worked. */
  tried: number;
}

const LONG = CAR.nose + CAR.tail;
/** Closer to the line than this is worth watching, in metres. */
const NEAR = 0.25;

function film({ road }: Case, drive: Drive, from: number): Film {
  const frames: number[] = [];
  for (let k = 0; k < drive.frames; k++) {
    const at = k * STRIDE, i = nearestIndex(road, drive.data[at + F.s]), off = drive.data[at + F.psi] - road.psi[i];
    frames.push(-overLine(drive.data[at + F.n], Math.atan2(Math.sin(off), Math.cos(off)), road.kappa[i], road.lane));
  }
  const first = Math.round(from / drive.dt);
  let least = first, last = first;
  for (let k = first; k < drive.frames; k++) {
    if (frames[k] < frames[least]) least = k;
    if (frames[k] < NEAR) last = k;
  }
  return {
    drive, from, closest: frames[least], closestAt: least * drive.dt,
    until: Math.min(driveSeconds(drive), Math.max(from + 5, last * drive.dt + 1.2)),
    room: (t) => frames[Math.max(0, Math.min(drive.frames - 1, Math.round(t / drive.dt)))],
  };
}

/** Makes both, or gives null where the search never found a way out. */
export async function makeFilms(sim: Sim, { of, last, hopeless, way }: Answer): Promise<Films | null> {
  if (last === null || !way) return null;
  const { road, drive, setup } = of, start = frameAt(drive, last);
  const made = film(of, splice(drive, start, way), start * drive.dt);

  // Exactly what the hands and feet did the first time, only started later.
  const same: Hands = (_c, _chi, time, _dt, ask) => {
    const at = Math.min(way.frames - 1, Math.round(time / way.dt)) * STRIDE;
    Object.assign(ask, { steer: way.data[at + F.steer], brake: way.data[at + F.brake], gas: way.data[at + F.gas] });
  };
  for (const by of [null, hopeless === null ? null : hopeless - last]) {
    const k = frameAt(drive, last + (by ?? LONG)), state = stateAt(drive, k);
    const again = run(road, state, setup, same, { seconds: driveSeconds(way) });
    if (again.leftLaneAt === null) continue;
    // Only shown as too late if a full search finds nothing else from there.
    const other = await sim.findWayOut(road, state, setup);
    if (!other || other.savable) continue;
    return { made, late: film(of, splice(drive, k, again), k * drive.dt), by, tried: other.tried };
  }
  return { made, late: null, by: null, tried: 0 };
}
