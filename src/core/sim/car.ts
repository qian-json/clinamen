import { CAR, USUAL, type Machine } from './machine';
import { F, STRIDE, type CarState } from './types';
import { G } from './units';

export { CAR };

/**
 * The car. A "single-track" model: both front wheels act as one and both rear wheels act as one.
 * Weight moves to the front when braking, and every tyre shares one grip budget between slowing down
 * and turning. README.md has the equations in plain words.
 *
 * Two choices here are worth knowing, because the proof in bound.ts leans on them:
 * - The tyres together never push harder than grip x weight, at any slip, on any step.
 * - The step moves the car exactly as a point with constant acceleration would move, so a simulated
 *   drive is a legal path for an "ideal car", with no rounding to excuse.
 */

/** The fixed time step every drive uses, seconds. */
export const DT = 0.01;

/** Below this speed, m/s, the car counts as stopped. */
export const STOPPED = 0.05;

const ROOT3 = Math.sqrt(3);
/** Keeps slip angles finite when the car is barely moving, m/s. */
const SLOW = 2.5;
/** Brakes fade in over this much speed, so the car settles to a stop without shaking, m/s. */
const SETTLE = 0.15;
/** Pedals as shares of the car's weight, to keep divisions out of the step. */
const BRAKE_SHARE = CAR.fullBrake / G;
const COAST_SHARE = CAR.coast / G;

const clamp = (value: number, low: number, high: number): number => (value < low ? low : value > high ? high : value);

/** Slip (tangent of the slip angle) where a tyre pushes hardest. Slippery roads peak sooner, loose ones later. */
export const peakSlip = (grip: number, machine: Machine = USUAL): number => (0.055 + 0.105 * grip) * machine.slide;
/** The front needs a bit more slip than the rear, so the front lets go first, as in most road cars. */
export const FRONT_SLIP = 1.1;
export const REAR_SLIP = 0.95;

/**
 * Share of the sideways grip a tyre gives at slip y = across / along, where y = sqrt(3) is the peak.
 * This is the "magic formula" sin(1.5 atan(y)). With c = cos(atan(y)) it equals
 * y c (1 + 2c) / sqrt(2 + 2c), and the last part is so close to a cubic in c that the cubic stands in for
 * it (within 0.0003). It rises to exactly 1 at the peak, then falls toward 0.71 as the tyre slides.
 */
export function tyreCurve(across: number, along = 1): number {
  const size = 1 / Math.sqrt(along * along + across * across);
  const c = along * size;
  const x = c - 0.5;
  return across * size * (2 / ROOT3 + x * (4 / (3 * ROOT3) + x * (CURVE_2 + x * CURVE_3)));
}
const CURVE_2 = 2 * (Math.SQRT1_2 + 1.5 - 4 / ROOT3);
const CURVE_3 = 4 * (1.5 - Math.SQRT1_2 - 4 / (3 * ROOT3));

/** The same, on ground where a tyre that slides past its best still holds most of it. */
function looseCurve(across: number, along: number, flat: number): number {
  const share = tyreCurve(across, along);
  if (Math.abs(across) <= ROOT3 * along) return share;
  return share > 0 ? share + (1 - share) * flat : share - (1 + share) * flat;
}

const sideways = (across: number, along: number, flat: number): number =>
  flat > 0 ? looseCurve(across, along, flat) : tyreCurve(across, along);

/** Strongest push from the engine at a speed, N. */
export const engineForce = (u: number): number => {
  const fromPower = u > 1 ? CAR.drivePower / u : CAR.drivePower;
  return fromPower < CAR.driveForce ? fromPower : CAR.driveForce;
};

/**
 * Move a car forward by one time step, in place.
 *
 * `c` holds one frame in the order of F. `steerTarget`, `brake` and `gas` are what the driver asks for;
 * hands and feet take time to get there. `offFront` and `offRear` say how deep each axle sits in whatever is
 * beside the road, 0 to 1. `pullX` and `pullY` are the pull of a hill, m/s² east and north.
 */
export function advance(
  c: Float64Array,
  steerTarget: number,
  brake: number,
  gas: number,
  grip: number,
  dt: number,
  offFront: number,
  offRear: number,
  machine: Machine = USUAL,
  pullX = 0,
  pullY = 0,
): void {
  const { toFront, toRear, abs, flat } = machine;
  const turn = CAR.steerRate * dt;
  const press = dt / CAR.pedalTime;
  const steer = clamp(c[6] + clamp(steerTarget - c[6], -turn, turn), -CAR.maxSteer, CAR.maxSteer);
  const brakeNow = c[7] + clamp(brake - c[7], -press, press);
  const gasNow = c[8] + clamp(gas - c[8], -press, press);

  const psi = c[2];
  const u = c[3];
  const v = c[4];
  const r = c[5];
  // Short series for sine and cosine: exact to seven digits at full lock, and much faster.
  const d2 = steer * steer;
  const sinD = steer * (1 - d2 * (1 / 6 - d2 * (1 / 120 - d2 * (1 / 5040))));
  const cosD = 1 - d2 * (1 / 2 - d2 * (1 / 24 - d2 * (1 / 720 - d2 * (1 / 40320))));

  // Along-the-car forces wanted, as a share of the car's weight.
  const slow = brakeNow * BRAKE_SHARE + CAR.rolling;
  const engine = gasNow > 0 ? (gasNow * engineForce(u)) / (CAR.mass * G) : 0;
  const push = engine - (1 - gasNow) * COAST_SHARE * clamp(u * (1 / 3), 0, 1);

  // Braking tips weight onto the front axle.
  const limit = abs * grip;
  const tip = clamp((slow < limit ? slow : limit) - push, -limit, limit);
  const loadFront = machine.frontAtRest + machine.tip * tip;
  const loadRear = 1 - loadFront;
  const perGrip = 1 / grip;
  const curve = ROOT3 / peakSlip(grip, machine);
  const isOff = offFront > 0 || offRear > 0;
  const keepFront = isOff ? 1 - machine.vergeSlip * offFront : 1;
  const keepRear = isOff ? 1 - machine.vergeSlip * offRear : 1;

  // Front tyres, worked out along and across the turned wheel.
  const sideFront = v + toFront * r;
  const alongF = u * cosD + sideFront * sinD;
  const acrossF = sideFront * cosD - u * sinD;
  const shareF = clamp(
    (push / loadFront - slow * clamp(alongF * (1 / SETTLE), -1, 1)) * (perGrip / keepFront),
    -abs,
    abs,
  );
  const holdFront = grip * loadFront * keepFront;
  const wheelX = holdFront * shareF;
  const wheelY =
    holdFront * Math.sqrt(1 - shareF * shareF) *
    sideways(-acrossF * curve * (1 / FRONT_SLIP), Math.sqrt(alongF * alongF + SLOW * SLOW), flat);
  const frontX = wheelX * cosD - wheelY * sinD;
  const frontY = wheelX * sinD + wheelY * cosD;

  // Rear tyres.
  const sideRear = v - toRear * r;
  const shareR = clamp(-slow * clamp(u * (1 / SETTLE), -1, 1) * (perGrip / keepRear), -abs, abs);
  const holdRear = grip * loadRear * keepRear;
  const rearX = holdRear * shareR;
  const rearY =
    holdRear * Math.sqrt(1 - shareR * shareR) *
    sideways(-sideRear * curve * (1 / REAR_SLIP), Math.sqrt(u * u + SLOW * SLOW), flat);

  const drag = machine.air * Math.sqrt(u * u + v * v);
  let ax = G * (frontX + rearX) - drag * u;
  let ay = G * (frontY + rearY) - drag * v;
  let spin = (G / machine.spinRadius2) * (toFront * frontY - toRear * rearY);

  if (isOff) {
    // Snow or grass pushes back against whichever way each axle is moving, so the car swings as it digs in.
    const { vergePush, vergePlough } = machine;
    const speedF = Math.sqrt(u * u + sideFront * sideFront);
    const speedR = Math.sqrt(u * u + sideRear * sideRear);
    const holdF = (loadFront * offFront * (vergePush + vergePlough * speedF * speedF)) / (speedF + SETTLE);
    const holdR = (loadRear * offRear * (vergePush + vergePlough * speedR * speedR)) / (speedR + SETTLE);
    ax -= (holdF + holdR) * u;
    ay -= holdF * sideFront + holdR * sideRear;
    spin -= (toFront * holdF * sideFront - toRear * holdR * sideRear) / machine.spinRadius2;
  }

  const cosP = Math.cos(psi);
  const sinP = Math.sin(psi);
  ax += pullX * cosP + pullY * sinP;
  ay += pullY * cosP - pullX * sinP;

  // Position moves with the average of the old and new velocity.
  const midU = u + 0.5 * dt * ax;
  const midV = v + 0.5 * dt * ay;
  c[0] += dt * (midU * cosP - midV * sinP);
  c[1] += dt * (midU * sinP + midV * cosP);

  // Turning the car must not change its speed, so the velocity is rotated rather than nudged.
  const newR = r + dt * spin;
  const angle = 0.5 * dt * (r + newR);
  const a2 = angle * angle;
  const sinA = angle * (1 - a2 * (1 / 6 - a2 / 120));
  const cosA = 1 - a2 * (1 / 2 - a2 * (1 / 24 - a2 / 720));
  const newU = u + dt * ax;
  const newV = v + dt * ay;
  c[2] = psi + angle;
  c[3] = newU * cosA + newV * sinA;
  c[4] = newV * cosA - newU * sinA;
  c[5] = newR;
  c[6] = steer;
  c[7] = brakeNow;
  c[8] = gasNow;
  c[11] = ax;
  c[12] = ay;
}

/** True once the car has come to rest with no foot on the gas. */
export const isStopped = (c: Float64Array): boolean =>
  c[3] * c[3] + c[4] * c[4] < STOPPED * STOPPED && Math.abs(c[5]) < STOPPED && c[8] < 0.01;

/**
 * The same on a hill, where brakes that only just hold let the model creep. If the tyres could hold the car
 * there, it's standing, because anyone would put a foot on the brake. If they couldn't, as on wet ice on a
 * steep hill, it never counts as stopped.
 */
export const isStanding = (c: Float64Array, grip: number, pull: number, machine: Machine): boolean =>
  c[3] * c[3] + c[4] * c[4] < CREEP * CREEP && Math.abs(c[5]) < CREEP && 0.95 * machine.abs * grip * G > Math.abs(pull);
const CREEP = 0.2;

/** Write a state into a frame. */
export function packState(state: CarState, c: Float64Array = new Float64Array(STRIDE)): Float64Array {
  c[F.x] = state.x;
  c[F.y] = state.y;
  c[F.psi] = state.psi;
  c[F.u] = state.u;
  c[F.v] = state.v;
  c[F.r] = state.r;
  c[F.steer] = state.steer;
  c[F.brake] = state.brake;
  c[F.gas] = state.gas;
  c[F.s] = state.s;
  c[F.n] = state.n;
  c[F.ax] = 0;
  c[F.ay] = 0;
  return c;
}

/** The other way round: write a frame into a state. Leaves the time alone. */
export function unpackState(c: Float64Array, state: CarState): void {
  state.x = c[F.x];
  state.y = c[F.y];
  state.psi = c[F.psi];
  state.u = c[F.u];
  state.v = c[F.v];
  state.r = c[F.r];
  state.steer = c[F.steer];
  state.brake = c[F.brake];
  state.gas = c[F.gas];
  state.s = c[F.s];
  state.n = c[F.n];
}

const scratch = new Float64Array(STRIDE);

/**
 * One step for a single car held as an object, with no road around it. `s` and `n` are left alone, because
 * only the road knows them. To drive on a road, use `takeWheel`.
 */
export function step(
  state: CarState,
  steerTarget: number,
  brake: number,
  gas: number,
  grip: number,
  dt: number = DT,
  machine: Machine = USUAL,
): void {
  const c = packState(state, scratch);
  advance(c, steerTarget, brake, gas, grip, dt, 0, 0, machine);
  unpackState(c, state);
  state.t += dt;
}
