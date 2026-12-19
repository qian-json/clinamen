import { describe, expect, it, vi } from 'vitest';
import { hopeless, hopelessFrame, isHopeless } from '../src/core/sim/bound';
import { startState, stateAt } from '../src/core/sim/drive';
import { driveWith, ordinaryDriver, type Driver } from '../src/core/sim/driver';
import { improve } from '../src/core/sim/improve';
import { Random } from '../src/core/sim/random';
import { makeCurve, roadLength } from '../src/core/sim/road';
import { findWayOut } from '../src/core/sim/search';
import { machineFor } from '../src/core/sim/machine';
import { centreRoom, laneAt, project, trackOf } from '../src/core/sim/track';
import { F, STRIDE, type CarSpec, type CarState, type Drive, type Road, type Setup } from '../src/core/sim/types';
import { STARTERS } from '../src/core/cars';
import { tilted } from './simHelpers';

// Slow is fine when the machine is busy. Wrong is not.
vi.setConfig({ testTimeout: 300_000 });

/**
 * The proof is about an ideal car: a point that can push with full grip in any direction at once. Our own
 * car never gets close to what that one can do, so it makes a weak opponent. Here the ideal car itself
 * tries to beat the proof.
 */
const DT = 0.01;
const PIECES = 12;

/** One ideal drive. The numbers say where to be across the lane, piece by piece, and all spare grip brakes. */
function idealDrive(road: Road, start: CarState, grip: number, p: Float64Array, body?: CarSpec): { worst: number; path: CarState[] } {
  const full = grip * 9.81;
  const machine = machineFor(body);
  const { pullX, pullY } = trackOf(road);
  const end = Math.min(road.curve.end + 10, roadLength(road) - 5);
  const path: CarState[] = [];
  const car = { ...start };
  let worst = -Infinity;
  for (let k = 0; k < 3000; k++) {
    if (k % 10 === 0) path.push({ ...car });
    worst = Math.max(worst, Math.abs(car.n) - centreRoom(laneAt(road, car.s), machine));
    const done = (car.s - start.s) / (end - start.s);
    if (worst > 2) return { worst: worst + 2 - done, path };
    if (done >= 1 || car.u < 0.3) return { worst, path };

    const piece = Math.min(PIECES - 1, Math.floor(done * PIECES));
    const f = done * PIECES - piece;
    const line = p[piece] + (p[piece + 1] - p[piece]) * f;
    const ahead = Math.round(car.s + p[PIECES + 1] * car.u);
    const i = Math.max(0, Math.min(road.n - 1, ahead));
    const here = Math.max(0, Math.min(road.n - 1, Math.round(car.s)));
    const along = road.psi[here] + road.kappa[here] * (car.s - here);
    const soon = 0.2 + Math.abs(p[PIECES + 2]);
    const wish = road.kappa[i] * car.u ** 2 + (line - car.n) / soon ** 2 - (2 * car.u * Math.sin(car.psi - along)) / soon;
    const turn = Math.max(-full, Math.min(full, wish));
    const slow = Math.sqrt(full * full - turn * turn);

    const cos = Math.cos(car.psi);
    const sin = Math.sin(car.psi);
    const ax = -slow * cos - turn * sin + pullX[here];
    const ay = -slow * sin + turn * cos + pullY[here];
    const vx = car.u * cos + DT * ax;
    const vy = car.u * sin + DT * ay;
    car.x += DT * (car.u * cos + 0.5 * DT * ax);
    car.y += DT * (car.u * sin + 0.5 * DT * ay);
    car.u = Math.hypot(vx, vy);
    car.psi = Math.atan2(vy, vx);
    Object.assign(car, project(road, car.x, car.y, car.s));
  }
  return { worst: Math.max(worst, 0.01), path };
}

/** The best ideal drive found from here, or null when none stays in the lane. */
function idealWayOut(road: Road, start: CarState, grip: number, body?: CarSpec): CarState[] | null {
  let found: CarState[] | null = null;
  const spread = new Float64Array(PIECES + 3).fill(0.35);
  for (let seed = 1; seed <= 2 && !found; seed++) {
    const guess = new Float64Array(PIECES + 3);
    guess[PIECES + 2] = 0.3 * seed;
    improve((p) => {
      const { worst, path } = idealDrive(road, start, grip, p, body);
      if (worst <= 0) found = path;
      return worst;
    }, guess, spread, 2000, new Random(seed));
  }
  return found;
}

/**
 * The closest to the curve that something still works, in metres before it: for the proof, for the ideal car, and for
 * our own. Plus the ideal drive that only just worked, so every moment along it is a hard one for the proof.
 */
function duel(road: Road, speed: number, grip: number, car?: CarSpec, close = 0.25) {
  const lead = road.curve.start;
  const at = (before: number): CarState => startState(road, { speed, grip, car }, 0.25 * Math.round(4 * (lead - before)));
  const moved = (before: number): CarState => {
    const start = at(before);
    const back = lead - before - start.s;
    return { ...start, x: start.x + back, s: start.s + back };
  };
  const latest = (works: (before: number) => boolean): number => {
    let no = 0;
    let yes = lead - 1;
    while (yes - no > close) {
      const middle = (no + yes) / 2;
      if (works(middle)) yes = middle;
      else no = middle;
    }
    return yes;
  };
  let path: CarState[] = [];
  const ideal = latest((before) => {
    const found = idealWayOut(road, moved(before), grip, car);
    if (found) path = found;
    return found !== null;
  });
  const proof = latest((before) => !isHopeless(road, moved(before), grip, car));
  return { proof, ideal, path, ours: () => latest((before) => findWayOut(road, moved(before), { speed, grip, car }).savable) };
}

describe('the proof against an ideal car', () => {
  for (const [mph, grip, radius, angleDeg] of [
    [25, 0.12, 80, 90], [29, 0.12, 80, 90], [60, 0.8, 80, 90], [26, 0.43, 22, 86], [24, 0.14, 38, 86], [53, 0.21, 168, 63],
  ]) {
    it(`is never beaten, and is close: ${mph} mph, grip ${grip}, radius ${radius} m`, () => {
      const road = makeCurve({ radius, angleDeg, lead: 120, left: radius !== 38 });
      const speed = mph * 0.44704;
      const { proof, ideal, ours, path } = duel(road, speed, grip);
      // The order has to be: our car gives up first, then the ideal car, and only then does the proof speak.
      expect(ours()).toBeGreaterThan(ideal);
      expect(ideal).toBeGreaterThanOrEqual(proof - 0.25);
      expect((ideal - proof) / speed).toBeLessThan(0.5);
      expect(path.length).toBeGreaterThan(5);
      for (const moment of path) expect(isHopeless(road, moment, grip)).toBe(false);
    });
  }

  // Grip under the slope, as in the last one, means the car can't even stand still.
  for (const [mph, grip, radius, rise] of [
    [29, 0.12, 80, -0.05], [29, 0.12, 80, 0.06], [45, 0.28, 80, -0.1], [60, 0.8, 60, -0.1], [30, 0.06, 100, -0.08],
  ]) {
    it(`is never beaten on a hill: ${mph} mph, grip ${grip}, radius ${radius} m, ${rise * 100}%`, () => {
      const road = tilted(makeCurve({ radius, angleDeg: 80, lead: 160, left: true }), rise);
      const speed = mph * 0.44704;
      const { proof, ideal, path } = duel(road, speed, grip, undefined, 0.5);
      expect(ideal).toBeGreaterThanOrEqual(proof - 0.5);
      // A hill makes it vaguer, so it speaks up later, but still before the curve.
      expect(proof).toBeGreaterThan(0.5);
      for (const moment of path) expect(isHopeless(road, moment, grip)).toBe(false);
    });
  }

  it('is never beaten where the hill changes on the way', () => {
    const road = makeCurve({ radius: 70, angleDeg: 100, lead: 140, left: false });
    road.z.forEach((_, i) => (road.z[i] = 5 * Math.sin(i / 45)));
    const { proof, ideal, path } = duel(road, 12.5, 0.16, undefined, 0.5);
    expect(ideal).toBeGreaterThanOrEqual(proof - 0.5);
    for (const moment of path) expect(isHopeless(road, moment, 0.16)).toBe(false);
  });

  it('is never beaten in a hairpin, where the lane is wider', () => {
    for (const [mph, grip, radius] of [[25, 0.43, 8], [16, 0.2, 6], [35, 0.8, 12]]) {
      const road = makeCurve({ radius, angleDeg: 170, lead: 120, left: radius !== 6 });
      const { proof, ideal, path } = duel(road, mph * 0.44704, grip, undefined, 0.5);
      expect(ideal).toBeGreaterThanOrEqual(proof - 0.5);
      for (const moment of path) expect(isHopeless(road, moment, grip)).toBe(false);
    }
  });

  it('holds for a narrow car and a wide truck, each in its own room', () => {
    const road = makeCurve({ radius: 80, angleDeg: 90, lead: 120, left: true });
    const found = [STARTERS[0].spec, STARTERS[3].spec].map((car) => {
      const { proof, ideal, ours } = duel(road, 12.5, 0.12, car);
      expect(ours()).toBeGreaterThan(ideal);
      expect(ideal).toBeGreaterThanOrEqual(proof - 0.25);
      return proof;
    });
    expect(found[1]).toBeGreaterThan(found[0]);
  });
});

describe('the moment it became hopeless', () => {
  const road = makeCurve({ radius: 80, angleDeg: 90, lead: 260, left: true });

  /** The ordinary driver, with a tug at the wheel for a second when they get to a spot. */
  const tugged = (push: number): Driver => (on, speed, car) => {
    const steady = ordinaryDriver(on, speed, car);
    let since = 0;
    return (c, chi, time, dt, ask) => {
      steady(c, chi, time, dt, ask);
      if (c[F.s] < 25 || since > 1) return;
      since += dt;
      ask.steer += push;
    };
  };

  const placeOf = (drive: Drive, frame: number): number => drive.data[frame * STRIDE + F.s];
  const isOut = (drive: Drive, frame: number): boolean => Math.abs(stateAt(drive, frame).n) > 1.15;

  /** The smallest tug to one side that puts a wheel well over the line long before the curve, from where they recover. */
  function swerve(setup: Setup, side: number): { drive: Drive; back: number } {
    for (let push = 0.002; push < 0.08; push += 0.001) {
      const drive = driveWith(road, startState(road, setup), setup, tugged(side * push));
      const before = Array.from({ length: drive.frames }, (_, k) => k).filter((k) => placeOf(drive, k) < 220);
      const over = before.filter((k) => isOut(drive, k));
      if (over.length > 5 && !isOut(drive, before[before.length - 1])) return { drive, back: over[over.length - 1] };
    }
    throw new Error('No tug did it.');
  }

  for (const [grip, speed, side] of [[0.28, 19, 1], [0.28, 19, -1], [0.55, 26, 1], [0.8, 30, -1], [0.2, 16, 1]]) {
    it(`counts only from after the car last came back: grip ${grip}, tugged ${side > 0 ? 'left' : 'right'}`, () => {
      const setup = { speed, grip };
      const { drive, back } = swerve(setup, side);
      // The old way of halving the gap would land anywhere before this. Now it has to be on the last stretch.
      const frame = hopelessFrame(road, drive, grip)!;
      expect(frame).toBeGreaterThan(back);
      const plain = driveWith(road, startState(road, setup), setup, ordinaryDriver);
      expect(Math.abs(placeOf(drive, frame) - placeOf(plain, hopelessFrame(road, plain, grip)!))).toBeLessThan(25);

      // Proven at every moment from there until it's out for good, and not yet just before.
      let exit = frame;
      while (!isOut(drive, exit)) exit++;
      for (let k = frame; k < exit; k += 2) expect(isHopeless(road, stateAt(drive, k), grip)).toBe(true);
      expect(isHopeless(road, stateAt(drive, frame - 1), grip)).toBe(false);
      expect(hopeless(road, drive, setup)).toEqual({ t: frame * drive.dt, s: placeOf(drive, frame) });
      // It makes no difference whether a drive remembers the first time it was out or the last.
      expect(hopelessFrame(road, { ...drive, leftLaneAt: exit * drive.dt }, grip)).toBe(frame);
    });
  }

  it('says nothing about a drive that swerved and made it', () => {
    const setup = { speed: 20, grip: 0.8 };
    const { drive } = swerve(setup, 1);
    expect(drive.leftLaneAt).not.toBeNull();
    expect(hopeless(road, drive, setup)).toEqual({ t: null, s: null });
  });
});
