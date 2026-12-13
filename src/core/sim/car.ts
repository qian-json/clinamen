import { F, STRIDE, type CarState } from './types';
import { G } from './units';

/**
 * The car. A flat "single-track" model: both front wheels act as one and both rear wheels act as one.
 * Weight moves to the front when braking, and every tyre shares one grip budget between slowing down
 * and turning. README.md has the equations in plain words.
 *
 * Two choices here are worth knowing, because the proof in bound.ts leans on them:
 * - The tyres together never push harder than grip x weight, at any slip, on any step.
 * - The step moves the car exactly as a point with constant acceleration would move, so a simulated
 *   drive is a legal path for an "ideal car", with no rounding to excuse.
 */
export const CAR = {
  mass: 1500,
  /** Turning inertia divided by mass, m². */
  spinRadius2: 1.667,
  /** Centre of mass to front axle and rear axle. */
  toFront: 1.2,
  toRear: 1.5,
  wheelbase: 2.7,
  /** Height of the centre of mass. Decides how much weight moves forward under braking. */
  height: 0.55,
  width: 1.85,
  /** Centre of mass to the nose and to the tail. */
  nose: 2.1,
  tail: 2.4,

  /** Biggest front wheel angle, and how fast hands can turn it (about 600 degrees a second at the steering wheel). */
  maxSteer: 0.55,
  steerRate: 0.7,
  /** Seconds from no pedal to full pedal. */
  pedalTime: 0.2,

  /** What a full brake pedal asks for, m/s². More than any road can give, so full pedal always means anti-lock. */
  fullBrake: 10,
  /**
   * Anti-lock brakes and traction control: at most this share of a tyre's grip goes to slowing down or
   * speeding up. What is left sideways is sqrt(1 - 0.98²), about a fifth.
   */
  abs: 0.98,
  /** Front wheel drive: strongest push and engine power. */
  driveForce: 4500,
  drivePower: 100_000,
  /** Slowing from the engine when the foot is off the gas, m/s². */
  coast: 0.3,
  /** Rolling resistance as a share of weight. */
  rolling: 0.012,
  /** Air drag, m/s² per (m/s)². */
  air: 0.000264,
} as const;

/** The fixed time step every drive uses, seconds. */
export const DT = 0.01;

/** Below this speed, m/s, the car counts as stopped. */
export const STOPPED = 0.05;

const ROOT3 = Math.sqrt(3);
/** Keeps slip angles finite when the car is barely moving, m/s. */
const SLOW = 2.5;
/** Brakes fade in over this much speed, so the car settles to a stop without shaking, m/s. */
const SETTLE = 0.15;
/** Deep snow: a steady push, m/s², plus the cost of ploughing, m/s² per (m/s)². */
const SNOW_PUSH = 3;
const SNOW_PLOUGH = 0.07;

/** Car numbers turned into shares of its weight once, to keep divisions out of the step. */
const BRAKE_SHARE = CAR.fullBrake / G;
const COAST_SHARE = CAR.coast / G;
const FRONT_AT_REST = CAR.toRear / CAR.wheelbase;
const TIP = CAR.height / CAR.wheelbase;

const clamp = (value: number, low: number, high: number): number => (value < low ? low : value > high ? high : value);

/** Slip (tangent of the slip angle) where a tyre pushes hardest. Slippery roads peak sooner. */
export const peakSlip = (grip: number): number => 0.055 + 0.105 * grip;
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

/** Strongest push from the engine at a speed, N. */
export const engineForce = (u: number): number => {
  const fromPower = u > 1 ? CAR.drivePower / u : CAR.drivePower;
  return fromPower < CAR.driveForce ? fromPower : CAR.driveForce;
};

/**
 * Move a car forward by one time step, in place.
 *
 * `c` holds one frame in the order of F. `steerTarget`, `brake` and `gas` are what the driver asks for;
 * hands and feet take time to get there. `snowFront` and `snowRear` say how deep each axle sits in the
 * snow bank, 0 to 1.
 */
export function advance(
  c: Float64Array,
  steerTarget: number,
  brake: number,
  gas: number,
  grip: number,
  dt: number,
  snowFront: number,
  snowRear: number,
): void {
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
  const limit = CAR.abs * grip;
  const tip = clamp((slow < limit ? slow : limit) - push, -limit, limit);
  const loadFront = FRONT_AT_REST + TIP * tip;
  const loadRear = 1 - loadFront;
  const perGrip = 1 / grip;
  const curve = ROOT3 / peakSlip(grip);

  // Front tyres, worked out along and across the turned wheel.
  const sideFront = v + CAR.toFront * r;
  const alongF = u * cosD + sideFront * sinD;
  const acrossF = sideFront * cosD - u * sinD;
  const shareF = clamp(
    (push / loadFront - slow * clamp(alongF * (1 / SETTLE), -1, 1)) * perGrip,
    -CAR.abs,
    CAR.abs,
  );
  const holdFront = grip * loadFront;
  const wheelX = holdFront * shareF;
  const wheelY =
    holdFront * Math.sqrt(1 - shareF * shareF) *
    tyreCurve(-acrossF * curve * (1 / FRONT_SLIP), Math.sqrt(alongF * alongF + SLOW * SLOW));
  const frontX = wheelX * cosD - wheelY * sinD;
  const frontY = wheelX * sinD + wheelY * cosD;

  // Rear tyres.
  const sideRear = v - CAR.toRear * r;
  const shareR = clamp(-slow * clamp(u * (1 / SETTLE), -1, 1) * perGrip, -CAR.abs, CAR.abs);
  const holdRear = grip * loadRear;
  const rearX = holdRear * shareR;
  const rearY =
    holdRear * Math.sqrt(1 - shareR * shareR) *
    tyreCurve(-sideRear * curve * (1 / REAR_SLIP), Math.sqrt(u * u + SLOW * SLOW));

  const drag = CAR.air * Math.sqrt(u * u + v * v);
  let ax = G * (frontX + rearX) - drag * u;
  let ay = G * (frontY + rearY) - drag * v;
  let spin = (G / CAR.spinRadius2) * (CAR.toFront * frontY - CAR.toRear * rearY);

  if (snowFront > 0 || snowRear > 0) {
    // Snow pushes back against whichever way each axle is moving, so the car swings as it digs in.
    const speedF = Math.sqrt(u * u + sideFront * sideFront);
    const speedR = Math.sqrt(u * u + sideRear * sideRear);
    const holdF = (loadFront * snowFront * (SNOW_PUSH + SNOW_PLOUGH * speedF * speedF)) / (speedF + SETTLE);
    const holdR = (loadRear * snowRear * (SNOW_PUSH + SNOW_PLOUGH * speedR * speedR)) / (speedR + SETTLE);
    ax -= (holdF + holdR) * u;
    ay -= holdF * sideFront + holdR * sideRear;
    spin -= (CAR.toFront * holdF * sideFront - CAR.toRear * holdR * sideRear) / CAR.spinRadius2;
  }

  // Position moves with the average of the old and new velocity.
  const cosP = Math.cos(psi);
  const sinP = Math.sin(psi);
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
): void {
  const c = packState(state, scratch);
  advance(c, steerTarget, brake, gas, grip, dt, 0, 0);
  unpackState(c, state);
  state.t += dt;
}
