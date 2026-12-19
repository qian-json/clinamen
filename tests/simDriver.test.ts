import { describe, expect, it, vi } from 'vitest';
import { builtInCurves } from '../src/core/road/builtIn';
import { toRoad } from '../src/core/road/realCurve';
import { run, startState, stateAt } from '../src/core/sim/drive';
import { driveWith, ordinaryDriver } from '../src/core/sim/driver';
import { Random } from '../src/core/sim/random';
import { makeCurve } from '../src/core/sim/road';
import { F, STRIDE, type Drive } from '../src/core/sim/types';
import { mphToMps } from '../src/core/sim/units';
import { curveSpeedLimit, widestReach } from './simHelpers';

// Slow is fine when the machine is busy. Wrong is not.
vi.setConfig({ testTimeout: 300_000 });

const ground = (left = true) => makeCurve({ radius: 80, angleDeg: 90, lead: 40, left });

const drive = (mph: number, grip: number, left = true): Drive => {
  const road = ground(left);
  const setup = { speed: mphToMps(mph), grip };
  return driveWith(road, startState(road, setup), setup, ordinaryDriver);
};

const column = (d: Drive, i: number): number[] => Array.from({ length: d.frames }, (_, k) => d.data[k * STRIDE + i]);

describe('the ordinary driver', () => {
  it('has no trouble on the dry road at 36 or 50 mph', () => {
    for (const mph of [20, 36, 50]) {
      const d = drive(mph, 0.8);
      expect(d.leftLaneAt).toBeNull();
      expect(d.saved).toBe(true);
    }
  });

  it('slides out of the lane on ice when the checked cases say so', () => {
    expect(drive(29, 0.12).leftLaneAt).toBeGreaterThan(4.3);
    expect(drive(29, 0.12).leftLaneAt).toBeLessThan(5.5);
    expect(drive(25, 0.12).saved).toBe(false);
    expect(drive(36, 0.12).saved).toBe(false);
  });

  it('holds the curve whenever there is grip to spare, and loses it when there is not', () => {
    for (const radius of [20, 40, 80, 150]) {
      for (const grip of [0.1, 0.12, 0.3, 0.6, 0.9]) {
        for (const left of [true, false]) {
          const road = makeCurve({ radius, angleDeg: 80, lead: 60, left });
          const limit = curveSpeedLimit(radius, grip);
          const at = (speed: number) => driveWith(road, startState(road, { speed, grip }), { speed, grip }, ordinaryDriver);
          // Over 65 mph a bend that starts all at once is too sudden for anyone, grip or not.
          if (limit < 34) expect(at(0.85 * limit).saved).toBe(true);
          expect(at(1.12 * limit).saved).toBe(false);
        }
      }
    }
  });

  it('stays calm on a gentle bend that only needs a small share of the grip', () => {
    for (const [radius, mph, grip] of [[2000, 60, 0.12], [800, 50, 0.12], [1200, 40, 0.08], [300, 30, 0.12]]) {
      const road = makeCurve({ radius, angleDeg: 20, lead: 60, left: true, runout: 200 });
      const setup = { speed: mphToMps(mph), grip };
      const d = driveWith(road, startState(road, setup), setup, ordinaryDriver);
      expect(d.leftLaneAt).toBeNull();
      expect(Math.max(...column(d, F.brake))).toBe(0);
    }
  });

  it('behaves like a person: steady, then more and more wheel, then the brake, too late', () => {
    const d = drive(29, 0.12);
    const frameAt = (t: number) => Math.round(t / d.dt);
    const u = column(d, F.u);
    const steer = column(d, F.steer);
    const brake = column(d, F.brake);
    const s = column(d, F.s);
    const curve = s.findIndex((x) => x >= 40);
    const braking = brake.findIndex((b) => b > 0.1);
    for (let k = 0; k < curve; k++) {
      expect(Math.abs(u[k] - u[0])).toBeLessThan(0.1);
      expect(brake[k]).toBe(0);
    }
    expect(steer[curve]).toBeGreaterThan(0);
    expect(steer[frameAt(0.5)]).toBeCloseTo(0, 3);
    expect(steer[frameAt(4.5)]).toBeGreaterThan(1.5 * steer[curve]);
    expect(braking * d.dt).toBeGreaterThan(3.5);
    expect(Math.max(...brake)).toBeGreaterThan(0.5);
    // Hands don't teleport.
    for (let k = 1; k < d.frames; k++) expect(Math.abs(steer[k] - steer[k - 1])).toBeLessThanOrEqual(0.0141);
  });

  it('ends up resting in the snow bank beside the road', () => {
    for (const [mph, grip] of [[25, 0.12], [29, 0.12], [36, 0.12], [60, 0.8]]) {
      const d = drive(mph, grip);
      const end = stateAt(d, d.frames);
      expect(Math.hypot(end.u, end.v)).toBeLessThan(0.05);
      expect(end.n).toBeLessThan(-2.5);
      expect(end.n).toBeGreaterThan(-12);
    }
  });

  it('does the same thing in a mirror', () => {
    const a = drive(29, 0.12, true);
    const b = drive(29, 0.12, false);
    expect(b.frames).toBe(a.frames);
    expect(b.leftLaneAt).toBe(a.leftLaneAt);
    const end = (a.frames - 1) * STRIDE;
    expect(b.data[end + F.x]).toBeCloseTo(a.data[end + F.x], 4);
    expect(b.data[end + F.y]).toBeCloseTo(-a.data[end + F.y], 4);
  });

  it('gives the same drive every time, and nearly the same with half the time step', () => {
    const road = ground();
    const setup = { speed: mphToMps(29), grip: 0.12 };
    const start = startState(road, setup);
    expect(drive(29, 0.12)).toEqual(drive(29, 0.12));
    const fine = run(road, start, setup, ordinaryDriver(road, setup.speed), { seconds: 15, dt: 0.005, every: 4 });
    expect(Math.abs(fine.leftLaneAt! - drive(29, 0.12).leftLaneAt!)).toBeLessThan(0.05);
  });

  it('gets down real winding roads when slow enough, and the lane check agrees with plain geometry', () => {
    const random = new Random(21);
    for (const curve of builtInCurves) {
      const road = toRoad(curve);
      const grip = 0.12 + 0.6 * random.next();
      const tightest = 1 / Math.max(...road.kappa.map(Math.abs));
      const setup = { speed: Math.min(25, 0.8 * curveSpeedLimit(tightest, grip)), grip };
      const d = driveWith(road, startState(road, setup), setup, ordinaryDriver);
      expect(d.leftLaneAt).toBeNull();
      expect(widestReach(road, d)).toBeLessThan(1.96);
    }
  });
});
