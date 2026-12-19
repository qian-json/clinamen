import { describe, expect, it, vi } from 'vitest';
import { builtInCurves } from '../src/core/road/builtIn';
import { toRoad } from '../src/core/road/realCurve';
import { isHopeless } from '../src/core/sim/bound';
import { run, startState, stateAt } from '../src/core/sim/drive';
import { driveWith, ordinaryDriver } from '../src/core/sim/driver';
import { Random } from '../src/core/sim/random';
import { makeCurve } from '../src/core/sim/road';
import { findWayOut, lastChance } from '../src/core/sim/search';
import type { Drive, LastChance, Road, Setup } from '../src/core/sim/types';
import { mphToMps } from '../src/core/sim/units';
import { attempts, widestReach } from './simHelpers';

interface Case { road: Road; setup: Setup; drive: Drive; chance: LastChance }

const solve = (road: Road, setup: Setup): Case => {
  const drive = driveWith(road, startState(road, setup), setup, ordinaryDriver);
  return { road, setup, drive, chance: lastChance(road, drive, setup) };
};

const ground = (mph: number, grip: number, left = true): Case =>
  solve(makeCurve({ radius: 80, angleDeg: 90, lead: 40, left }), { speed: mphToMps(mph), grip });

// Slow is fine when the machine is busy. Wrong is not.
vi.setConfig({ testTimeout: 300_000 });

/** Lane half width plus the painted line. */
const LINE_AT = 1.95;

describe('the last chance', () => {
  it('lands where two other programs put it', () => {
    const at29 = ground(29, 0.12).chance;
    expect(at29.curveAt).toBeCloseTo(3.1, 1);
    expect(at29.t).toBeGreaterThan(1.6);
    expect(at29.t).toBeLessThan(1.85);
    expect(at29.t!).toBeLessThan(at29.curveAt - 1);
    const at25 = ground(25, 0.12).chance;
    expect(at25.t).toBeGreaterThan(3);
    expect(at25.t).toBeLessThan(3.6);
    // At 36 mph it's gone at the very start, and that's proven, not just searched.
    const at36 = ground(36, 0.12).chance;
    expect(at36.t).toBeNull();
    expect(at36.hopelessFrom).toBe(0);
    // On a dry road the same curve at 36 mph is nothing.
    const dry = ground(36, 0.8).chance;
    expect(dry.leavesAt).toBeNull();
    expect(dry.hopelessFrom).toBeNull();
  });

  it('finds the ways out on ice that need a little gas while braking', () => {
    // With the foot off the gas, engine braking alone uses up most of the front grip here.
    const { road, setup, drive } = ground(33, 0.12);
    expect(findWayOut(road, stateAt(drive, 5), setup).savable).toBe(true);
    expect(ground(25, 0.08).chance.t).toBeGreaterThan(1.2);
  });

  it('comes earlier the faster you go, with no jumps', () => {
    let before = Infinity;
    for (let mph = 22; mph <= 32; mph += 2) {
      const t = ground(mph, 0.12).chance.t!;
      expect(t).toBeLessThan(before);
      before = t;
    }
  });

  it('is about the same for left and right curves', () => {
    const left = ground(29, 0.12).chance;
    const right = ground(29, 0.12, false).chance;
    expect(Math.abs(left.t! - right.t!)).toBeLessThanOrEqual(0.101);
    expect(right.hopelessFrom).toBeCloseTo(left.hopelessFrom!, 5);
  });

  it('gives a way out that really stays in the lane when driven again from scratch', () => {
    const random = new Random(77);
    let checked = 0;
    for (let i = 0; i < 16; i++) {
      const grip = 0.08 + 0.7 * random.next() ** 2;
      const road = i % 2
        ? toRoad(builtInCurves[i % builtInCurves.length])
        : makeCurve({ radius: 25 + 150 * random.next(), angleDeg: 30 + 90 * random.next(), lead: 80, left: random.next() < 0.5 });
      const speed = Math.min(35, Math.sqrt(grip * 9.81 * road.curve.radius) * (1.05 + 0.3 * random.next()));
      const { drive, chance } = solve(road, { speed, grip });
      if (!chance.way || chance.t === null) continue;
      checked++;
      expect(chance.way.saved).toBe(true);
      expect(widestReach(road, chance.way)).toBeLessThan(LINE_AT + 0.005);
      expect(chance.hopelessFrom!).toBeGreaterThan(chance.t);
      expect(chance.hopelessFrom!).toBeLessThanOrEqual(chance.leavesAt! + drive.dt);
      // The way out begins where the drive was at that moment.
      const from = stateAt(drive, Math.round(chance.t / drive.dt));
      expect(stateAt(chance.way, 0)).toMatchObject({ x: from.x, y: from.y, u: from.u });
    }
    expect(checked).toBeGreaterThan(6);
  });

  it('gives the same answer every time', () => {
    expect(ground(29, 0.12).chance).toEqual(ground(29, 0.12).chance);
  });

  it('is not early: looking again a bit later finds nothing', () => {
    for (const [mph, grip] of [[25, 0.12], [29, 0.12], [60, 0.8]]) {
      const { road, setup, drive, chance } = ground(mph, grip);
      for (const later of [0.1, 0.2, 0.3]) {
        const state = stateAt(drive, Math.round((chance.t! + later) / drive.dt));
        expect(findWayOut(road, state, setup).savable).toBe(false);
      }
    }
  });
});

describe('the proof that it is hopeless', () => {
  it('never contradicts a drive that made it', () => {
    const random = new Random(4);
    let proofs = 0;
    for (let i = 0; i < 60; i++) {
      const grip = 0.08 + 0.8 * random.next() ** 2;
      const road = makeCurve({ radius: 20 + 180 * random.next(), angleDeg: 30 + 120 * random.next(), lead: 60, left: i % 2 === 0 });
      const speed = Math.min(40, Math.sqrt(grip * 9.81 * road.curve.radius) * (0.9 + 0.5 * random.next()));
      const setup = { speed, grip };
      const start = { ...startState(road, setup, 60 * random.next()), n: 0 };
      const hopeless = isHopeless(road, start, grip);
      if (hopeless) proofs++;
      const tries = attempts(road, start, setup, 40);
      if (hopeless) {
        expect(tries.some((d) => d.saved)).toBe(false);
        expect(findWayOut(road, start, setup).savable).toBe(false);
      }
      // Every moment of a drive that stayed in the lane is proof that the moment was not hopeless.
      for (const d of tries) {
        if (!d.saved) continue;
        for (let k = 0; k < d.frames; k += 10) expect(isHopeless(road, stateAt(d, k), grip)).toBe(false);
      }
    }
    expect(proofs).toBeGreaterThan(5);
  });

  it('holds for any drive: the car is never outside the circle the proof gives it', () => {
    const random = new Random(9);
    const road = makeCurve({ radius: 80, angleDeg: 90, lead: 100, left: true });
    for (let i = 0; i < 60; i++) {
      const setup = { speed: 5 + 25 * random.next(), grip: 0.08 + 0.8 * random.next() };
      const start = startState(road, setup);
      // Before the snow, only tyres and air act on the car.
      const d = run(road, start, setup, (_c, _chi, _time, _dt, ask) => {
        ask.steer = random.next() - 0.5;
        ask.brake = random.next();
        ask.gas = 0;
      }, { seconds: 4, every: 1 });
      for (let k = 0; k < d.frames && Math.abs(d.data[k * 13 + 10]) < 2; k += 5) {
        const t = k * d.dt;
        const push = setup.grip * 9.81 + 0.000264 * setup.speed ** 2;
        const off = Math.hypot(d.data[k * 13] - start.x - setup.speed * t, d.data[k * 13 + 1]);
        expect(off).toBeLessThanOrEqual(0.5 * push * t * t + 0.001);
      }
    }
  });
});
