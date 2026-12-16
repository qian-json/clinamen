import { DT, unpackState } from './car';
import { FRAME_STEPS, Ride, type Ask, type Field } from './drive';
import { machineFor } from './machine';
import { trackOf } from './track';
import { F, STRIDE, type CarState, type Drive, type Road, type Setup } from './types';

/** A person at the wheel, live. */
export interface Player {
  /** The car right now. The same object every time, updated by `drive`. */
  readonly state: CarState;
  /** 'driving' until it's decided: 'saved' once stopped or through the curve in control, 'lost' once out of the lane. */
  readonly outcome: 'driving' | 'saved' | 'lost';
  /**
   * How it was decided, or null while it isn't. A car that 'stopped' before the curve is saved too, but it
   * never drove the curve, so check this before saying someone made it round.
   */
  readonly ending: 'cleared' | 'stopped' | 'left' | 'spun' | null;
  /** True once there's nothing left to drive: the car has stopped or the road has run out. */
  readonly over: boolean;
  /** Move on by the time since the last picture. Steering is the front wheel angle in radians, pedals are 0 to 1. */
  drive(ask: Ask, seconds: number): void;
  /** Everything so far, to draw as a trail or play back. */
  record(): Drive;
  /** How the field slopes under the car, for when it goes off the paving. Set it as the car moves; null means flat as the road. */
  field: Field | null;
}

/** Take the wheel from any moment. Same car and same rules as every other drive, at the same time step. */
export function takeWheel(road: Road, start: CarState, setup: Setup): Player {
  const ride = new Ride(trackOf(road), start, setup.grip, DT, machineFor(setup.car, setup.surface));
  const state: CarState = { ...start };
  let data = new Float32Array(1024 * STRIDE);
  let frames = 0;
  let owed = 0;
  let outcome: Player['outcome'] = 'driving';
  let ending: Player['ending'] = null;

  function keep(): void {
    if (ride.steps % FRAME_STEPS === 0) {
      if ((frames + 1) * STRIDE > data.length) {
        const bigger = new Float32Array(data.length * 2);
        bigger.set(data);
        data = bigger;
      }
      data.set(ride.c, frames * STRIDE);
      frames++;
    }
    if (outcome === 'driving') {
      if (ride.leftLaneAt !== null) ending = 'left';
      else if (ride.spun) ending = 'spun';
      else if (ride.clearAt < Infinity) ending = 'cleared';
      else if (ride.stopped) ending = 'stopped';
      if (ending) outcome = ending === 'left' || ending === 'spun' ? 'lost' : 'saved';
    }
  }
  keep();

  const isOver = (): boolean => ride.stopped || ride.c[F.s] >= ride.track.length - 1;

  return {
    state,
    get outcome() {
      return outcome;
    },
    get ending() {
      return ending;
    },
    get over() {
      return isOver();
    },
    drive(ask, seconds) {
      // After a pause, such as a hidden tab, carry on from here instead of racing to catch up.
      owed += Math.min(seconds, 0.1);
      while (owed >= DT && !isOver()) {
        ride.move(ask);
        keep();
        owed -= DT;
      }
      unpackState(ride.c, state);
      state.t = start.t + ride.steps * DT;
    },
    get field() {
      return ride.field;
    },
    set field(slope) {
      ride.field = slope;
    },
    record: () => ({
      dt: FRAME_STEPS * DT,
      frames,
      data: data.slice(0, frames * STRIDE),
      leftLaneAt: ride.leftLaneAt,
      saved: outcome === 'saved',
    }),
  };
}
