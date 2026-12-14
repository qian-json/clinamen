import { describe, expect, it, vi } from 'vitest';
import { STARTERS } from '../src/core/cars';
import { advance, CAR, DT, packState, peakSlip } from '../src/core/sim/car';
import { run, startState, stateAt } from '../src/core/sim/drive';
import { driveWith, ordinaryDriver } from '../src/core/sim/driver';
import { curveSpeedLimit } from '../src/core/sim/formulas';
import { machineFor, USUAL, type Machine } from '../src/core/sim/machine';
import { makeCurve } from '../src/core/sim/road';
import { lastChance } from '../src/core/sim/search';
import { gripOn, SURFACES, worstGrip } from '../src/core/sim/surfaces';
import { F, STRIDE, type CarSpec, type CarState, type Setup } from '../src/core/sim/types';
import { mphToMps } from '../src/core/sim/units';
import { widestReach } from './simHelpers';

// Slow is fine when the machine is busy. Wrong is not.
vi.setConfig({ testTimeout: 60_000 });

const road = makeCurve({ radius: 80, angleDeg: 90, lead: 40, left: true });
const crash = (setup: Setup, on = road) => driveWith(on, startState(on, setup), setup, ordinaryDriver);
const rolling = (u: number): CarState => ({ t: 0, x: 0, y: 0, psi: 0, u, v: 0, r: 0, steer: 0, brake: 0, gas: 0, s: 0, n: 0 });

/** Metres to stop with the pedal down. */
function stopping(speed: number, grip: number, machine: Machine): number {
  const c = packState(rolling(speed));
  for (let k = 0; k < 60_000 && c[F.u] > 0.01; k++) advance(c, 0, 1, 0, grip, DT, 0, 0, machine);
  return c[F.x];
}

describe('the usual car', () => {
  it('drives exactly as it did before cars could be chosen', () => {
    // Written down from the engine as it was on 12 December 2026.
    for (const [mph, grip, radius, frames, leaves, x, y, t, hopeless] of [
      [29, 0.12, 80, 371, 4.51, 77.90252685546875, 3.393261671066284, 1.72, 2.02],
      [60, 0.8, 80, 236, 2.51, 94.95111846923828, 15.668346405029297, 1.44, 1.72],
      [26, 0.43, 22, 331, 4.65, 64.34090423583984, 10.265707015991211, 3.48, 3.62],
    ]) {
      const ground = makeCurve({ radius, angleDeg: 90, lead: 40, left: true });
      const setup = { speed: mphToMps(mph), grip };
      const drive = crash(setup, ground);
      expect(drive.frames).toBe(frames);
      expect(drive.leftLaneAt).toBeCloseTo(leaves, 9);
      const end = stateAt(drive, drive.frames);
      expect(end.x).toBe(x);
      expect(end.y).toBe(y);
      const chance = lastChance(ground, drive, setup);
      expect(chance.t).toBeCloseTo(t, 9);
      expect(chance.hopelessFrom).toBeCloseTo(hopeless, 9);
    }
  });
});

describe('any car', () => {
  it('turns a spec into the same car every time, and a spec like the usual car into nearly that car', () => {
    const like: CarSpec = { length: 4.5, width: 1.85, tall: 1.45, wheelbase: 2.7, mass: 1500, frontShare: 1.5 / 2.7, height: 0.55 };
    const machine = machineFor(like);
    expect(machineFor(like)).toBe(machine);
    for (const key of ['toFront', 'toRear', 'spinRadius2', 'nose', 'tail', 'width', 'tip', 'frontAtRest'] as const) {
      expect(machine[key]).toBeCloseTo(USUAL[key], 6);
    }
    expect(machine.air).toBeCloseTo(CAR.air, 5);
  });

  it('stays in its lane with its own body, whatever its size, and the check agrees with plain geometry', () => {
    const curve = makeCurve({ radius: 40, angleDeg: 80, lead: 60, left: true });
    for (const { spec: car } of STARTERS) {
      for (const grip of [0.12, 0.45, 0.8]) {
        const limit = curveSpeedLimit(40, grip);
        const calm = crash({ speed: 0.85 * limit, grip, car }, curve);
        expect(calm.saved).toBe(true);
        expect(widestReach(curve, calm, car)).toBeLessThan(1.955);
        expect(crash({ speed: 1.15 * limit, grip, car }, curve).saved).toBe(false);
      }
    }
  });

  it('leaves the lane as soon as its own body is over the line', () => {
    for (const { spec: car } of STARTERS) {
      const drive = crash({ speed: mphToMps(29), grip: 0.12, car });
      const upTo = { ...drive, frames: Math.floor(drive.leftLaneAt! / drive.dt) };
      expect(widestReach(road, upTo, car)).toBeLessThan(1.955);
      expect(widestReach(road, { ...drive, frames: upTo.frames + 3 }, car)).toBeGreaterThan(1.94);
    }
  });

  it('shrugs off a listing with missing or silly numbers', () => {
    for (const bad of [0, -3, Number.NaN, Number.POSITIVE_INFINITY, 1e9]) {
      const car: CarSpec = { length: bad, width: bad, tall: bad, wheelbase: bad, mass: bad, frontShare: bad, height: bad };
      const drive = crash({ speed: 12, grip: 0.3, car });
      expect(drive.data.every(Number.isFinite)).toBe(true);
      expect(drive.saved).toBe(true);
    }
  });

  it('a stop takes about the same room for every car, because weight helps as much as it hurts', () => {
    const all = STARTERS.map(({ spec }) => stopping(20, 0.5, machineFor(spec)));
    expect(Math.max(...all) / Math.min(...all)).toBeLessThan(1.01);
  });
});

describe('surfaces', () => {
  it('go from most to least grip, and plan for a worse day than usual', () => {
    for (let i = 1; i < SURFACES.length; i++) expect(SURFACES[i].grip).toBeLessThan(SURFACES[i - 1].grip);
    for (const { id, grip, least, most } of SURFACES) {
      expect(least).toBeLessThan(grip);
      expect(most).toBeGreaterThan(grip);
      expect(worstGrip(grip, id)).toBeCloseTo(least, 9);
      expect(worstGrip(gripOn(id, 'winter'), id)).toBeCloseTo((least * gripOn(id, 'winter')) / grip, 9);
    }
    // With no surface named, it only ever rises with the grip and is never above it.
    for (let grip = 0.05; grip < 1; grip += 0.01) {
      expect(worstGrip(grip + 0.01)).toBeGreaterThanOrEqual(worstGrip(grip));
      expect(worstGrip(grip)).toBeLessThanOrEqual(grip);
    }
  });

  it('tyres matter most where the test data says they do', () => {
    // AAA, 2018: worn tyres took about 43% further to stop on a wet road.
    expect(gripOn('rain', 'allSeason') / gripOn('rain', 'worn')).toBeCloseTo(1.43, 1);
    expect(gripOn('ice', 'winter')).toBeGreaterThan(1.3 * gripOn('ice', 'allSeason'));
    expect(gripOn('dry', 'winter')).toBeLessThan(gripOn('dry', 'allSeason'));
  });

  it('gravel lets a tyre slide further, forgives it more, and takes longer to stop on with anti-lock brakes', () => {
    const firm = machineFor(undefined, 'rain');
    const gravel = machineFor(undefined, 'gravel');
    expect(peakSlip(0.5, gravel)).toBeGreaterThan(1.3 * peakSlip(0.5, firm));
    expect(stopping(20, 0.5, gravel)).toBeGreaterThan(1.04 * stopping(20, 0.5, firm));
    // Sideways push while sliding far past the best slip.
    const push = (machine: Machine): number => {
      const c = packState({ ...rolling(12), v: 12 });
      advance(c, 0, 0, 0, 0.5, DT, 0, 0, machine);
      return Math.abs(c[F.ay]) / (0.5 * 9.81);
    };
    expect(push(gravel)).toBeGreaterThan(push(firm) + 0.08);
    expect(push(gravel)).toBeLessThanOrEqual(1.01);
  });

  it('a car that slides off ends up further away on grass than in deep snow', () => {
    const off = (surface?: Setup['surface']): number => {
      const drive = crash({ speed: 20, grip: 0.28, surface });
      expect(drive.leftLaneAt).not.toBeNull();
      const end = stateAt(drive, drive.frames);
      expect(drive.data.every(Number.isFinite)).toBe(true);
      return Math.abs(end.n);
    };
    expect(off('snow')).toBe(off());
    expect(off('rain')).toBeGreaterThan(1.5 * off('snow'));
  });

  it('changes nothing on the road itself except on gravel', () => {
    const setup = { speed: 12, grip: 0.3 };
    const plain = crash(setup);
    for (const surface of ['dry', 'rain', 'snow', 'ice'] as const) expect(crash({ ...setup, surface })).toEqual(plain);
    expect(crash({ ...setup, surface: 'gravel' })).not.toEqual(plain);
  });

  it('the last chance takes the car and the surface into account', () => {
    const base = { speed: 22, grip: 0.45 };
    const answer = (setup: Setup) => {
      const drive = crash(setup);
      const chance = lastChance(road, drive, setup);
      if (chance.way) {
        expect(chance.way.saved).toBe(true);
        expect(widestReach(road, chance.way, setup.car)).toBeLessThan(1.955);
      }
      return chance;
    };
    const small = answer({ ...base, car: STARTERS[0].spec });
    const pickup = answer({ ...base, car: STARTERS[3].spec });
    expect(pickup.hopelessFrom!).toBeLessThan(small.hopelessFrom!);
    expect(answer({ ...base, surface: 'gravel' }).t).not.toBeNull();
  });

  it('keeps pace: a drive with a chosen car takes about as long to work out', () => {
    const time = (setup: Setup): number => {
      const start = performance.now();
      for (let i = 0; i < 150; i++) run(road, startState(road, setup), setup, ordinaryDriver(road, setup.speed, setup.car), { seconds: 12 });
      return performance.now() - start;
    };
    const plain = { speed: 13, grip: 0.12 };
    const chosen: Setup = { ...plain, car: STARTERS[3].spec, surface: 'ice' };
    time(plain);
    time(chosen);
    const [a, b] = [0, 1, 2].reduce(([x, y]) => [Math.min(x, time(plain)), Math.min(y, time(chosen))], [Infinity, Infinity]);
    expect(b).toBeLessThan(2 * a);
  });

  it('every frame has the usual number of columns', () => expect(crash({ speed: 12, grip: 0.3, surface: 'gravel' }).data.length % STRIDE).toBe(0));
});
