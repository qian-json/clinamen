import { describe, expect, it, vi } from 'vitest';
import { isHopeless } from '../src/core/sim/bound';
import { brakeBy } from '../src/core/sim/brakeBy';
import { run, startState, stateAt } from '../src/core/sim/drive';
import { driveWith, ordinaryDriver, splice } from '../src/core/sim/driver';
import { futures } from '../src/core/sim/futures';
import { replayPlan } from '../src/core/sim/plan';
import { Random } from '../src/core/sim/random';
import { makeCurve, roadFromPoints } from '../src/core/sim/road';
import { findWayOut, lastChance } from '../src/core/sim/search';
import type { Drive, LastChance, Road, Setup } from '../src/core/sim/types';
import { mphToMps } from '../src/core/sim/units';
import { widestReach, windingPoints } from './simHelpers';

interface Case { road: Road; setup: Setup; drive: Drive; chance: LastChance }

const solve = (road: Road, setup: Setup): Case => {
  const drive = driveWith(road, startState(road, setup), setup, ordinaryDriver);
  return { road, setup, drive, chance: lastChance(road, drive, setup) };
};

const ground = (mph: number, grip: number, left = true): Case =>
  solve(makeCurve({ radius: 80, angleDeg: 90, lead: 40, left }), { speed: mphToMps(mph), grip });

// Slow is fine when the machine is busy. Wrong is not.
vi.setConfig({ testTimeout: 60_000 });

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
        ? roadFromPoints(windingPoints(() => random.next()))
        : makeCurve({ radius: 25 + 150 * random.next(), angleDeg: 30 + 90 * random.next(), lead: 80, left: random.next() < 0.5 });
      const speed = Math.min(35, Math.sqrt(grip * 9.81 * road.curve.radius) * (1.05 + 0.3 * random.next()));
      const { drive, chance, setup } = solve(road, { speed, grip });
      if (!chance.way || chance.t === null) continue;
      checked++;
      expect(chance.way.saved).toBe(true);
      expect(widestReach(road, chance.way)).toBeLessThan(LINE_AT + 0.005);
      expect(chance.hopelessFrom!).toBeGreaterThan(chance.t);
      expect(chance.hopelessFrom!).toBeLessThanOrEqual(chance.leavesAt! + drive.dt);
      const last = chance.ways[chance.ways.length - 1];
      expect(last.t).toBe(chance.t);
      const frame = Math.round(last.t / drive.dt);
      const again = replayPlan(road, stateAt(drive, frame), setup, last.plan);
      expect(again.data).toEqual(chance.way.data);
      expect(splice(drive, frame, again).saved).toBe(true);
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
      const tries = futures(road, start, setup, 40);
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

describe('futures', () => {
  it('shows some that make it until the last chance, fewer and fewer, then none', () => {
    const { road, setup, drive, chance } = ground(29, 0.12);
    const saved = (t: number): number =>
      futures(road, stateAt(drive, Math.round(t / drive.dt)), setup, 120, chance.ways).filter((d) => d.saved).length;
    expect(saved(0)).toBeGreaterThan(20);
    expect(saved(0)).toBeLessThan(100);
    expect(saved(chance.t!)).toBeGreaterThan(0);
    expect(saved(chance.t!)).toBeLessThan(saved(0));
    expect(saved(chance.hopelessFrom!)).toBe(0);
  });

  it('sees slow stops on ice through to the end, and always shows the last way out', () => {
    const { road, setup, drive, chance } = solve(makeCurve({ radius: 150, angleDeg: 90, lead: 600, left: true }), { speed: mphToMps(60), grip: 0.08 });
    for (const part of [0, 0.5, 1]) {
      const fan = futures(road, stateAt(drive, Math.round((part * chance.t!) / drive.dt)), setup, 60, chance.ways);
      expect(fan[0].saved).toBe(true);
      for (const d of fan) expect(d.saved).toBe(d.leftLaneAt === null);
    }
  });

  it('spreads out to both sides and marks each one honestly', () => {
    const { road, setup, drive, chance } = ground(29, 0.12);
    const fan = futures(road, stateAt(drive, 25), setup, 150, chance.ways);
    expect(fan).toHaveLength(150);
    const ends = fan.map((d) => d.data[(d.frames - 1) * 13 + 10]);
    expect(Math.min(...ends)).toBeLessThan(-3);
    expect(Math.max(...ends)).toBeGreaterThan(2);
    for (const d of fan) {
      expect(d.data.every(Number.isFinite)).toBe(true);
      if (d.saved) expect(widestReach(road, d)).toBeLessThan(LINE_AT + 0.005);
      else if (d.leftLaneAt !== null) expect(widestReach(road, d)).toBeGreaterThan(LINE_AT - 0.06);
    }
  });
});

describe('where to brake', () => {
  const road = makeCurve({ radius: 80, angleDeg: 90, lead: 40, left: true });

  it('needs no braking under the limit, and more the faster you go', () => {
    expect(brakeBy(road, mphToMps(18), 0.12)).toMatchObject({ formula: 0, searched: 0 });
    let formula = 0;
    let searched = 0;
    for (const mph of [26, 32, 38, 45]) {
      const answer = brakeBy(road, mphToMps(mph), 0.12);
      expect(answer.formula).toBeGreaterThan(formula);
      expect(answer.searched!).toBeGreaterThan(searched);
      formula = answer.formula;
      searched = answer.searched!;
      // Perfect hands using the whole lane need less road than the formula, but not wildly less.
      expect(searched).toBeLessThan(formula);
      expect(searched).toBeGreaterThan(0.5 * formula);
    }
  });

  it('finds an answer even when braking takes over a minute', () => {
    for (const [mph, grip] of [[60, 0.12], [50, 0.1], [40, 0.08]]) {
      const answer = brakeBy(road, mphToMps(mph), grip);
      expect(answer.searched).toBeGreaterThan(0.5 * answer.formula);
      expect(answer.searched).toBeLessThan(answer.formula);
    }
  });

  it('matches the hand formula worked out by hand', () => {
    // 45 mph is 20.12 m/s. Limit is sqrt(0.12 x 9.81 x 80) = 9.70 m/s.
    // (20.12² - 9.70²) / (2 x 0.6 x 0.12 x 9.81) = 219.8 m, plus one second at 20.12 m/s.
    expect(brakeBy(road, 20.1168, 0.12, { firmness: 0.6, reaction: 1 }).formula).toBeCloseTo(239.9, 0);
  });
});
