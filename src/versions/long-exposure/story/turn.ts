/** Someone else at the wheel: you. Everything goes dark but the headlights, and your own line is drawn as you go. */
import { curveSpeedLimit, driveWith, G, ordinaryDriver, splice, takeWheel, type CarState, type Drive, type Player } from '../../../core/sim';
import type { View } from '../picture/eye';
import { chaseView } from '../picture/framing';
import type { Studio } from '../picture/studio';
import type { Wheel } from '../page/wheel';
import { speed } from '../page/units';
import type { Show } from './show';

export interface Result {
  run: Drive;
  /** The whole story with your part in it, from the start of the photo. */
  whole: Drive;
  stayed: boolean;
  began: number;
}

export interface Turn {
  start(t: number): void;
  stop(): void;
  readonly on: boolean;
  /** True once they've touched the wheel. */
  readonly moving: boolean;
  /** The view from behind the car, read every picture. */
  view(): View;
  update(dt: number): void;
}

/** Let a slide play out this long before saying anything about it. */
const AFTER_LOST = 1.7, AFTER_SAVED = 0.5;
/** Seconds of holding the curve before it counts as made. */
const STEADY = 1;
/** Slower than this, in m/s, for this many seconds is a stop. */
const STILL = 0.3, STOPPED = 0.4;
/** Pictures between two updates of your line. It's long, so it needn't change with every one. */
const EVERY = 3;
/** The headlights are all there is to see by here, so they're much brighter than in the photo. */
const BEAM = 5;

export function makeTurn(studio: Studio, show: Show, wheel: Wheel, gauge: HTMLElement, finished: (result: Result) => void): Turn {
  let player: Player | null = null, began = 0, done = 0, count = 0, steady = 0, still = 0, heading = 0;
  const eye: View = { at: studio.view.at.clone(), turn: 0, tilt: 0, far: 10, wide: 50, aside: 0, above: 0 };

  /** The direction of the road a little way ahead, so the camera turns into the bend before the car does. */
  function ahead({ s }: CarState): number {
    const { road } = show.exposure;
    return road.psi[Math.max(0, Math.min(road.n - 1, Math.round((s + 12) / road.ds)))];
  }

  /** Well into the curve, in the middle of the lane, and a good bit slower than it can hold. */
  function held({ s, n, u, v }: CarState): boolean {
    const { road: { curve }, setup } = show.exposure;
    return player!.outcome === 'driving' && s > curve.start + 14 && Math.abs(n) < 0.8 && u * u < 0.8 * setup.grip * G * curve.radius && Math.abs(v) < 0.06 * u;
  }
  /** From there the rest is just driving, so the line is finished by an ordinary driver at the same speed. */
  function home(run: Drive, now: CarState): Drive {
    const { road, setup } = show.exposure, rest = driveWith(road, now, { ...setup, speed: Math.max(3, now.u) }, ordinaryDriver);
    return rest.saved ? splice(run, run.frames, rest) : run;
  }

  return {
    get on() { return player !== null; },
    get moving() { return player !== null && wheel.touched; },
    start(t) {
      const { road, setup } = show.exposure, from = show.carAt(t);
      began = from.t = t;
      done = count = steady = still = 0;
      player = takeWheel(road, from, setup);
      wheel.start(setup.grip);
      heading = ahead(from);
      gauge.textContent = `${speed(from.u)}. This curve holds about ${speed(curveSpeedLimit(road.curve.radius, setup.grip))}.`;
      gauge.hidden = false;
      studio.park(from, 0, { brake: 0, head: 1, beam: BEAM });
      studio.showYours(player.record(), t);
    },
    stop() {
      player = null;
      wheel.stop();
      gauge.hidden = true;
    },
    view: () => chaseView(player?.state ?? show.carAt(began), heading, show.shape(), eye),
    update(dt) {
      if (!player) return;
      const { state } = player;
      wheel.update(dt, state);
      if (wheel.touched) player.drive(wheel.ask, dt);
      heading += (ahead(state) - heading) * (1 - Math.exp(-dt * 2.4));
      studio.park(state, 0, { brake: Math.min(1, state.brake * 5), head: 1, beam: BEAM });
      if (wheel.touched && count++ % EVERY === 0) {
        studio.showYours(player.record(), began);
        gauge.textContent = `${speed(Math.hypot(state.u, state.v))}. This curve holds about ${speed(curveSpeedLimit(show.exposure.road.curve.radius, show.exposure.setup.grip))}.`;
      }
      if (player.outcome !== 'driving' || player.over) done += dt;
      const lost = player.outcome === 'lost';
      steady = held(state) ? steady + dt : 0;
      still = wheel.touched && Math.hypot(state.u, state.v) < STILL ? still + dt : 0;
      if (steady > STEADY || still > STOPPED || done > (lost && !player.over ? AFTER_LOST : AFTER_SAVED)) {
        const mine = player.record(), run = steady > STEADY ? home(mine, state) : mine, { drive } = show.exposure, whole = splice(drive, Math.round(began / drive.dt), run);
        this.stop();
        studio.showYours(run, began);
        finished({ run, whole, stayed: !lost, began });
      }
    },
  };
}
