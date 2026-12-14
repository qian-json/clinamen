import type { SurfaceId } from './surfaces';
import type { CarSpec } from './types';

/**
 * One car on one kind of road, as the numbers the time step needs. They're worked out once and kept, so the
 * step itself does no extra work for an unusual car.
 */
export interface Machine {
  /** Centre of mass to front axle and rear axle. */
  toFront: number;
  toRear: number;
  wheelbase: number;
  /** Turning inertia divided by mass, m². */
  spinRadius2: number;
  /** Share of the weight on the front wheels standing still, and how much of it moves there per g of braking. */
  frontAtRest: number;
  tip: number;
  width: number;
  /** Centre of mass to the nose and to the tail. */
  nose: number;
  tail: number;
  /** Air drag, m/s² per (m/s)². */
  air: number;

  /** Most of a tyre's grip that anti-lock brakes get to use. */
  abs: number;
  /** How much further the tyres slide before they push their hardest. 1 on a firm road. */
  slide: number;
  /** How flat the top is: 0 loses grip past the peak like a tyre on a firm road, 1 loses none. */
  flat: number;
  /** Beside the road: a steady push back, m/s², the cost of ploughing, m/s² per (m/s)², and the share of grip lost. */
  vergePush: number;
  vergePlough: number;
  vergeSlip: number;
}

/** The car everyone drives until they choose their own. */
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

  /**
   * Biggest front wheel angle, from turning circles: a radius of 5.5 m for a Toyota RAV4 and 47.8 ft across for a long
   * Ford F-150 [17, 18] both come to about 0.59. And how fast hands can turn it (about 600 degrees a second at the steering wheel).
   */
  maxSteer: 0.58,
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
  /** Front wheel drive: strongest push and engine power. A heavier car is taken to have an engine to match. */
  driveForce: 4500,
  drivePower: 100_000,
  /** Slowing from the engine when the foot is off the gas, m/s². */
  coast: 0.3,
  /** Rolling resistance as a share of weight. */
  rolling: 0.012,
  /** Air drag, m/s² per (m/s)². */
  air: 0.000264,
} as const;

type Ground = Pick<Machine, 'abs' | 'slide' | 'flat' | 'vergePush' | 'vergePlough' | 'vergeSlip'>;

/** A firm road with deep snow beside it. */
const FIRM: Ground = { abs: CAR.abs, slide: 1, flat: 0, vergePush: 3, vergePlough: 0.07, vergeSlip: 0 };
/** Grass and dirt hold a car back far less than snow does, and grip worse than the road. Our estimates. */
const GRASS = { vergePush: 1.2, vergePlough: 0.004, vergeSlip: 0.4 };

/**
 * What a surface does besides its grip. On loose gravel the stones move, so a tyre slides further before it
 * pushes its hardest, and it loses little by sliding on. A locked wheel also piles up stones in front of it and
 * anti-lock brakes don't, which is why they stop a car later there. README.md has the tests behind this.
 */
const GROUNDS: Record<SurfaceId, Ground> = {
  dry: { ...FIRM, ...GRASS },
  rain: { ...FIRM, ...GRASS, vergeSlip: 0.5 },
  gravel: { ...GRASS, abs: 0.92, slide: 1.6, flat: 0.6, vergeSlip: 0.25 },
  snow: FIRM,
  ice: FIRM,
};

type Body = Omit<Machine, keyof Ground>;

const USUAL_BODY: Body = {
  toFront: CAR.toFront,
  toRear: CAR.toRear,
  wheelbase: CAR.wheelbase,
  spinRadius2: CAR.spinRadius2,
  frontAtRest: CAR.toRear / CAR.wheelbase,
  tip: CAR.height / CAR.wheelbase,
  width: CAR.width,
  nose: CAR.nose,
  tail: CAR.tail,
  air: CAR.air,
};

const sane = (value: number, least: number, most: number, usual: number): number =>
  Number.isFinite(value) && value > 0 ? Math.min(most, Math.max(least, value)) : usual;

/** A car's own numbers. Anything missing or impossible falls back to something ordinary, so a bad listing can't break a drive. */
function bodyOf(car: CarSpec): Body {
  const length = sane(car.length, 2.5, 7.5, 4.5);
  const width = sane(car.width, 1.3, 2.4, CAR.width);
  const wheelbase = Math.min(0.9 * length, sane(car.wheelbase, 1.8, 5, 0.6 * length));
  const frontAtRest = sane(car.frontShare, 0.35, 0.7, 0.58);
  const toFront = wheelbase * (1 - frontAtRest);
  const toRear = wheelbase * frontAtRest;
  const overhang = (length - wheelbase) / 2;
  const front = 0.82 * width * sane(car.tall, 1, 3, 1.5);
  return {
    toFront,
    toRear,
    wheelbase,
    // The usual car's inertia next to its axle distances, kept in proportion.
    spinRadius2: (CAR.spinRadius2 / (CAR.toFront * CAR.toRear)) * toFront * toRear,
    frontAtRest,
    tip: sane(car.height, 0.3, 1.2, CAR.height) / wheelbase,
    width,
    nose: toFront + overhang,
    tail: toRear + overhang,
    // Half of air density x a drag number of 0.3 x the front of the car, per kilogram.
    air: (0.6 * 0.3 * front) / sane(car.mass, 500, 6000, CAR.mass),
  };
}

const usual = new Map<SurfaceId | undefined, Machine>();
const own = new WeakMap<CarSpec, Map<SurfaceId | undefined, Machine>>();

/** The car and road behind a setup. Asking again for the same car costs nothing. */
export function machineFor(car?: CarSpec, surface?: SurfaceId): Machine {
  let known = usual;
  if (car) {
    known = own.get(car) ?? new Map();
    own.set(car, known);
  }
  let machine = known.get(surface);
  if (!machine) {
    machine = { ...(car ? bodyOf(car) : USUAL_BODY), ...(surface ? GROUNDS[surface] : FIRM) };
    known.set(surface, machine);
  }
  return machine;
}

/** The usual car on a firm road. */
export const USUAL = machineFor();
