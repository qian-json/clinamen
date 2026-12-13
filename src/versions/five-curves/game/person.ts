import { brakingDistance, CAR, cruiseGas, curveSpeedLimit, F, G, run, splice, stateAt, type Drive, type Driver, type Road } from '../../../core/sim';
import type { Curve } from './curves';

/**
 * Seconds from seeing to braking: ready for it, and really surprised. Green, 2000. A press anywhere between the
 * two counts as right, because people differ by that much.
 */
export const REACTS = { quick: 0.7, slow: 1.5 };
/** Share of the grip this person brakes with, and the share of a bend's top speed they're happy to take it at. */
export const FIRM = 0.6;
const HAPPY = 0.92;

/**
 * Real hands on a road they know is slippery: steady braking in good time, done before the bend, then through it
 * at an even speed. They steer well. It's the braking that ordinary people can't do any later than this.
 */
const careful = (grip: number): Driver => (road) => {
  const { most, slow } = planFor(road, grip), { start, end } = road.curve;
  let keep = 0;
  return (c, chi, _time, _dt, ask) => {
    const u = Math.max(1, c[F.u]), s = c[F.s];
    ask.steer = alongLane(road, s, c[F.n], u, c[F.v], c[F.r], chi);
    const enough = most[Math.max(0, Math.min(road.n - 1, Math.round(s / road.ds)))], busy = s > start && s < end, braking = !busy && u > enough;
    if (!busy) keep = Math.min(enough, u);
    else if (!keep) keep = u;
    ask.brake = braking ? pedalFor(slow, u) : 0;
    ask.gas = braking ? 0 : Math.max(0, cruiseGas(keep) + 0.2 * (keep - u));
  };
};

/** The brake pedal that slows the car by this much, in m/s². Drag and the engine do part of it. */
const pedalFor = (slowing: number, u: number): number => Math.max(0, (slowing - CAR.coast - CAR.rolling * G - CAR.air * u * u) / CAR.fullBrake);

/** Front wheels that keep the car in the middle of its lane for as long as the grip lasts: half a second ahead, with a feel for the slide. */
export function alongLane(road: Road, s: number, n: number, u: number, v: number, r: number, chi: number): number {
  const f = Math.max(0, Math.min(road.n - 2, (s + u * 0.5) / road.ds)), i = Math.floor(f), bend = road.kappa[i] + (road.kappa[i + 1] - road.kappa[i]) * (f - i);
  const turn = bend - n / (u * u) - (2 * (chi + v / u)) / u;
  return Math.max(-0.2, Math.min(0.2, turn * CAR.wheelbase + 0.25 * (u * turn - r)));
}

/** How hard the road bends where it's tightest, inside the curve. */
function tightest({ curve: { start, end }, ds, n, kappa }: Road): number {
  let tight = 1e-4;
  for (let i = 0; i < n; i++) if (i * ds >= start && i * ds <= end) tight = Math.max(tight, Math.abs(kappa[i]));
  return tight;
}
/** The speed this person wants to have before the bend starts. */
const bendSpeed = (road: Road, grip: number): number => HAPPY * Math.sqrt((grip * G) / tightest(road));
/** Any slower than this gets a careful driver round, also where the bend is tightest. */
export const slowEnough = (road: Road, grip: number): number => Math.min(curveSpeedLimit(road.curve.radius, grip), bendSpeed(road, grip) * 1.06);

/**
 * The same foot, for whoever holds the brake in "Drive it yourself": steady, with less in a bend, because turning
 * needs some of the grip. Once the car is slow enough for the curve it eases off by itself, as a careful foot would.
 */
export function steadyFoot(road: Road, grip: number) {
  const slow = bendSpeed(road, grip), ask = { brake: 0, gas: 0, enough: false };
  const press = (u: number, s: number): typeof ask => {
    let bend = 0;
    for (let ahead = 0; ahead <= 12; ahead += 2) bend = Math.max(bend, Math.abs(road.kappa[Math.max(0, Math.min(road.n - 1, Math.round((s + ahead) / road.ds)))]));
    const turning = Math.min(1, (1.15 * u * u * bend) / (grip * G));
    ask.enough = u <= slow;
    ask.brake = ask.enough ? 0 : pedalFor(FIRM * grip * G * Math.sqrt(Math.max(0.08, 1 - turning * turning)), u);
    ask.gas = ask.enough ? cruiseGas(u) : 0;
    return ask;
  };
  return press;
}

/** What they know before they set off: how fast to be at every spot. */
function planFor(road: Road, grip: number) {
  const { start, end } = road.curve, slow = FIRM * grip * G, inside = (s: number) => s >= start && s <= end, tight = tightest(road);
  // How fast they'd let themselves go at each spot, knowing what comes after it.
  const most = new Float64Array(road.n);
  for (let i = road.n - 1; i >= 0; i--) {
    const bend = inside(i * road.ds) ? tight : Math.max(1e-4, Math.abs(road.kappa[i])), here = HAPPY * Math.sqrt((grip * G) / bend);
    most[i] = i === road.n - 1 ? here : Math.min(here, Math.sqrt(most[i + 1] ** 2 + 2 * slow * road.ds));
  }
  return { most, slow };
}

/** The drive as it goes when this person's brakes come on at `at`. */
export function brakesAt({ road, setup }: Curve, drive: Drive, at: number): Drive {
  const frame = Math.round(at / drive.dt);
  return splice(drive, frame, run(road, stateAt(drive, frame), setup, careful(setup.grip)(road, setup.speed), { seconds: 60, afterClear: 2 }));
}

/** When braking has to begin to be down to the bend's speed before it starts, by the hand formula, in seconds from the start of the drive. */
export const brakeByHand = ({ road, setup: { speed, grip }, from }: Pick<Curve, 'road' | 'setup' | 'from'>): number =>
  (road.curve.start - from - brakingDistance(speed, curveSpeedLimit(road.curve.radius, grip), grip * FIRM)) / speed;

/** What real hands need on one curve, in seconds from the start of the drive. Below zero is before it began. */
export interface Hands {
  /** Decide to brake here, and even a surprised person makes it. The more careful of the formula and the model driver. */
  from: number;
  /** Decide here, and only a quick one does, with the model driver's luck. */
  until: number;
  /** Where the model driver alone would put `from`. It's often later, because the first metres of a bend are gentle. */
  driven: number;
}

/** Looks for the last moment this person's brakes can come on, to within `grain` seconds, and checks it against the hand formula. */
export function handsFor(curve: Curve, drive: Drive, grain = 0.02): Hands {
  const { road, setup } = curve, driver = careful(setup.grip), formula = brakeByHand(curve);
  const makesIt = (at: number) => run(road, stateAt(drive, at / drive.dt), setup, driver(road, setup.speed), { seconds: 60, afterClear: 0, every: 1000 }).saved;
  let works = 0, fails = drive.leftLaneAt ?? 0;
  if (makesIt(0)) {
    while (fails - works > grain) {
      const middle = (works + fails) / 2;
      if (makesIt(middle)) works = middle;
      else fails = middle;
    }
  } else works = Math.min(0, formula); // The drive starts too late to tell. The formula still can.
  const from = Math.min(works, formula) - REACTS.slow;
  return { from, until: Math.max(from, works - REACTS.quick), driven: works - REACTS.slow };
}
