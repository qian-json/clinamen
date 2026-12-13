import { F, STRIDE, type CarState, type Drive, type Hands, type Road, type Setup, type Ask } from '../../../core/sim';
import { FRAME_STEPS, Ride } from '../../../core/sim/drive';
import { DT, packState } from '../../../core/sim/car';
import { trackOf } from '../../../core/sim/track';

/**
 * The last drive, recorded as it happens, so time can be pulled back to any moment and carried on from
 * there. Times are in seconds from the first frame on the tape.
 */
export interface Tape {
  readonly seconds: number;
  /** When the car left its lane, or null. */
  readonly leftLaneAt: number | null;
  readonly outcome: 'driving' | 'saved' | 'lost';
  /** Where the car was at a moment, smoothly between frames. The same object every time. */
  at(t: number): CarState & { ax: number; ay: number };
  /** Hands the wheel over from moment `t`, and forgets what came after. */
  takeOver(t: number, hands: Hands): void;
  /** Carries on from the end of the tape. */
  drive(seconds: number): void;
  /** Start again with a whole recorded drive. */
  load(drive: Drive): void;
  /** Start again with an empty tape, from one moment. */
  start(state: CarState, hands: Hands): void;
  /** The same moment, but at another speed or on another surface. */
  change(setup: Partial<Setup>, hands: Hands): void;
  /** When the car first got to a place on the road. */
  when(s: number): number;
  asDrive(): Drive;
}

const FRAME = FRAME_STEPS * DT;

export function makeTape(road: Road, grip: number): Tape {
  let data = new Float32Array(4096 * STRIDE), frames = 0, ride: Ride | null = null, hands: Hands | null = null;
  let owed = 0, began = 0, leftLaneAt: number | null = null, outcome: Tape['outcome'] = 'driving', hold = grip;
  const ask: Ask = { steer: 0, brake: 0, gas: 0 };
  const shown = { t: 0, x: 0, y: 0, psi: 0, u: 0, v: 0, r: 0, steer: 0, brake: 0, gas: 0, s: 0, n: 0, ax: 0, ay: 0 };
  const names = Object.keys(F) as (keyof typeof F)[];

  function keep(c: ArrayLike<number>) {
    if ((frames + 1) * STRIDE > data.length) {
      const bigger = new Float32Array(data.length * 2);
      bigger.set(data);
      data = bigger;
    }
    data.set(c, frames * STRIDE);
    frames++;
  }

  const tape: Tape = {
    get seconds() { return Math.max(0, frames - 1) * FRAME; },
    get leftLaneAt() { return leftLaneAt; },
    get outcome() { return outcome; },
    at(t) {
      const x = Math.max(0, Math.min(frames - 1, t / FRAME)), i = Math.max(0, Math.min(frames - 2, Math.floor(x))), f = frames > 1 ? x - i : 0;
      for (const name of names) {
        const a = data[i * STRIDE + F[name]], b = data[(i + 1) * STRIDE + F[name]];
        shown[name] = a + (b - a) * f;
      }
      shown.t = x * FRAME;
      return shown;
    },
    takeOver(t, next) {
      const state = { ...tape.at(t) };
      frames = Math.max(1, Math.min(frames, Math.floor(t / FRAME) + 1));
      began = (frames - 1) * FRAME;
      ride = new Ride(trackOf(road), state, hold, DT);
      hands = next;
      ask.steer = state.steer;
      owed = 0;
      outcome = 'driving';
      leftLaneAt = null;
    },
    drive(seconds) {
      owed += Math.min(seconds, 0.1);
      while (ride && hands && owed >= DT) {
        owed -= DT;
        if (ride.c[F.s] >= ride.track.length - 2) break;
        hands(ride.c, ride.chi, ride.steps * DT, DT, ask);
        ride.move(ask);
        if (ride.steps % FRAME_STEPS === 0) keep(ride.c);
        if (outcome !== 'driving') continue;
        if (ride.leftLaneAt !== null || ride.spun) {
          outcome = 'lost';
          leftLaneAt = began + (ride.leftLaneAt ?? ride.steps * DT);
        } else if (ride.stopped || ride.clearAt < Infinity) outcome = 'saved';
      }
    },
    load(drive) {
      frames = 0;
      for (let k = 0; k < drive.frames; k++) keep(drive.data.subarray(k * STRIDE, (k + 1) * STRIDE));
      ride = null;
      leftLaneAt = drive.leftLaneAt;
      outcome = drive.leftLaneAt === null ? 'saved' : 'lost';
    },
    start(state, next) {
      frames = 0;
      keep(packState(state));
      keep(packState(state));
      tape.takeOver(0, next);
    },
    change(setup, next) {
      if (setup.grip) hold = setup.grip;
      const state = { ...tape.at(tape.seconds) }, was = outcome, left = leftLaneAt;
      if (setup.speed) {
        // Keeps the car's slide and swing in step with its speed, so it doesn't lurch.
        const by = setup.speed / Math.max(state.u, 1);
        state.u = setup.speed;
        state.v *= by;
        state.r *= by;
      }
      ride = new Ride(trackOf(road), state, hold, DT);
      began = tape.seconds;
      hands = next;
      outcome = was;
      leftLaneAt = left;
    },
    when(s) {
      for (let k = 0; k < frames; k++) if (data[k * STRIDE + F.s] >= s) return k * FRAME;
      return tape.seconds;
    },
    asDrive: () => ({ dt: FRAME, frames, data: data.slice(0, frames * STRIDE), leftLaneAt, saved: outcome === 'saved' }),
  };
  return tape;
}
