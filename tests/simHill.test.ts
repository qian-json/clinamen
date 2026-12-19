import { describe, expect, it, vi } from 'vitest';
import { STARTERS } from '../src/core/cars';
import { isHopeless } from '../src/core/sim/bound';
import { advance, CAR, DT, packState } from '../src/core/sim/car';
import { run, startState, stateAt } from '../src/core/sim/drive';
import { driveWith, ordinaryDriver } from '../src/core/sim/driver';
import { USUAL } from '../src/core/sim/machine';
import { takeWheel } from '../src/core/sim/player';
import { Random } from '../src/core/sim/random';
import { extendBack, makeCurve } from '../src/core/sim/road';
import { findWayOut, lastChance } from '../src/core/sim/search';
import { gradeAt, slowingRoom, trackOf } from '../src/core/sim/track';
import { F, STRIDE, type Road } from '../src/core/sim/types';
import { attempts, tilted, widestReach } from './simHelpers';

// Slow is fine when the machine is busy. Wrong is not.
vi.setConfig({ testTimeout: 300_000 });

const straight = makeCurve({ radius: 2000, angleDeg: 1, lead: 500, left: true, runout: 400 });
const curve = makeCurve({ radius: 80, angleDeg: 90, lead: 60, left: true });

/** Metres to stop from a speed with the pedal down, or null when the car never does. */
function stop(road: Road, speed: number, grip: number): number | null {
  const setup = { speed, grip };
  const drive = run(road, startState(road, setup), setup, (_c, _chi, _t, _dt, ask) => Object.assign(ask, { steer: 0, brake: 1, gas: 0 }), { seconds: 120 });
  const end = stateAt(drive, drive.frames);
  return end.u === 0 ? end.s : null;
}

describe('hills', () => {
  it('are read from the heights, smoothed and never steeper than a road gets', () => {
    expect(trackOf(straight).hilly).toBe(false);
    expect(gradeAt(trackOf(straight), 100)).toBe(0);
    expect(gradeAt(trackOf(tilted(straight, -0.06)), 100)).toBeCloseTo(-0.06, 9);
    expect(gradeAt(trackOf(tilted(straight, 0.4)), 100)).toBe(0.1);
    // A one-metre bump in the map data is not a 100% slope.
    const bumpy = { ...straight, z: straight.z.map((_, i) => (i === 200 ? 1 : 0)) };
    for (let s = 0; s < 500; s++) expect(Math.abs(gradeAt(trackOf(bumpy), s))).toBeLessThan(0.03);
  });

  for (const [speed, grip, rise] of [[13, 0.12, -0.05], [13, 0.12, 0.05], [20, 0.28, -0.08], [25, 0.8, -0.1], [25, 0.8, 0.1]]) {
    it(`stopping from ${speed} m/s at grip ${grip} on ${rise * 100}% matches v² / (2 g (mu + slope))`, () => {
      const slope = rise / Math.sqrt(1 + rise * rise);
      const a = (CAR.abs * grip + slope) * 9.81;
      const exact = Math.log(1 + (CAR.air * speed * speed) / a) / (2 * CAR.air);
      const metres = stop(tilted(straight, rise), speed, grip)!;
      expect(metres).toBeGreaterThan(0.985 * exact);
      expect(metres).toBeLessThan(1.015 * exact + speed * CAR.pedalTime);
      expect(slowingRoom(trackOf(tilted(straight, rise)), 0, speed * speed, 0, CAR.abs * grip * 9.81)).toBeCloseTo((speed * speed) / (2 * a), 0);
    });
  }

  it('on wet ice a steep hill wins, and the car never counts as stopped', () => {
    expect(stop(tilted(straight, -0.1), 8, 0.06)).toBeNull();
    expect(stop(tilted(straight, -0.03), 8, 0.06)).not.toBeNull();
  });

  it('gravity neither makes nor loses energy', () => {
    const c = packState({ ...startState(straight, { speed: 10, grip: 0.8 }), psi: 0.3, gas: 0, steer: 0 });
    const before = c.slice();
    const free = { ...USUAL, air: 0 };
    for (let k = 0; k < 400; k++) advance(c, 0, 0, 0, 1e-6, DT, 0, 0, free, 0.3, -0.5);
    const gained = 0.5 * (c[F.u] ** 2 + c[F.v] ** 2 - before[F.u] ** 2 - before[F.v] ** 2);
    expect(gained).toBeCloseTo(0.3 * (c[F.x] - before[F.x]) - 0.5 * (c[F.y] - before[F.y]), 3);
  });

  it('the ordinary driver holds their speed up and down, as long as the tyres can', () => {
    for (const rise of [-0.1, -0.04, 0.04, 0.1]) {
      const road = tilted(straight, rise);
      const setup = { speed: 18, grip: 0.8 };
      const drive = driveWith(road, startState(road, setup), setup, ordinaryDriver);
      expect(drive.leftLaneAt).toBeNull();
      for (let k = 0; k < drive.frames; k++) expect(Math.abs(drive.data[k * STRIDE + F.u] - 18)).toBeLessThan(1.2);
    }
  });

  it('downhill the last chance comes sooner, uphill later, and the way out is real', () => {
    const at = (rise: number) => {
      const road = rise === 0 ? curve : tilted(curve, rise);
      const setup = { speed: 12.5, grip: 0.14 };
      const drive = driveWith(road, startState(road, setup), setup, ordinaryDriver);
      const chance = lastChance(road, drive, setup);
      if (chance.way) {
        expect(chance.way.saved).toBe(true);
        expect(widestReach(road, chance.way)).toBeLessThan(1.955);
        expect(chance.hopelessFrom!).toBeGreaterThan(chance.t!);
      }
      return chance.t ?? -1;
    };
    const [down, flat, up] = [at(-0.04), at(0), at(0.03)];
    expect(down).toBeLessThan(flat);
    expect(up).toBeGreaterThanOrEqual(flat);
  });

  it('the proof never contradicts a car that made it, on any hill, in any car', () => {
    const random = new Random(31);
    let [proofs, made] = [0, 0];
    for (let i = 0; i < 60; i++) {
      const grip = 0.06 + 0.7 * random.next() ** 2;
      const flat = makeCurve({ radius: 25 + 150 * random.next(), angleDeg: 40 + 90 * random.next(), lead: 60, left: i % 2 === 0 });
      const [rise, swell, long] = [0.2 * random.next() - 0.1, 3 * random.next(), 20 + 60 * random.next()];
      const road = { ...flat, z: flat.z.map((_, k) => rise * k + swell * Math.sin(k / long)) };
      const car = STARTERS[i % STARTERS.length].spec;
      const setup = { speed: Math.min(35, Math.sqrt(grip * 9.81 * road.curve.radius) * (0.9 + 0.8 * random.next())), grip, car };
      const start = startState(road, setup, 30 + 28 * random.next());
      const hopeless = isHopeless(road, start, grip, car);
      if (hopeless) proofs++;
      for (const drive of attempts(road, start, setup, 16)) {
        if (!drive.saved) continue;
        made++;
        expect(hopeless).toBe(false);
        for (let k = 0; k < drive.frames; k += 25) expect(isHopeless(road, stateAt(drive, k), grip, car)).toBe(false);
      }
    }
    expect(proofs).toBeGreaterThan(3);
    expect(made).toBeGreaterThan(30);
  });

  it('someone at the wheel feels the hill too', () => {
    const coast = (rise: number): number => {
      const road = rise === 0 ? straight : tilted(straight, rise);
      const player = takeWheel(road, startState(road, { speed: 12, grip: 0.5 }), { speed: 12, grip: 0.5 });
      for (let i = 0; i < 240; i++) player.drive({ steer: 0, brake: 0, gas: 0 }, 1 / 60);
      return player.state.u;
    };
    expect(coast(-0.08)).toBeGreaterThan(12.5);
    expect(coast(0)).toBeLessThan(12);
    expect(coast(0.08)).toBeLessThan(coast(0) - 2);
  });

  it('off the road the field\'s own slope pulls, and on the road it does not', () => {
    // Creeping straight across the road to the left, with a bank there that climbs 150% the same way.
    const facing = (n: number) => {
      const at = startState(straight, { speed: 0, grip: 0.8 }, 200);
      const player = takeWheel(straight, { ...at, y: at.y + n, n, psi: at.psi + Math.PI / 2, u: 1, gas: 0 }, { speed: 0, grip: 0.8 });
      const left = { x: -Math.sin(at.psi) * 1.5, y: Math.cos(at.psi) * 1.5 };
      for (let i = 0; i < 60; i++) {
        player.field = left;
        player.drive({ steer: 0, brake: 0, gas: 0 }, 1 / 60);
      }
      return player.state;
    };
    // Deep in the field it rolls back down, nose still up the bank.
    expect(facing(12).u).toBeLessThan(-3);
    expect(facing(12).n).toBeLessThan(11);
    // On the paving the road decides, and the road is flat: it carries on a little and stops.
    expect(facing(0).u).toBeGreaterThanOrEqual(0);
    expect(facing(0).n).toBeGreaterThan(0);
  });

  it('a car that stops on a hill stays stopped and is saved', () => {
    const road = tilted(curve, -0.06);
    const chance = findWayOut(road, startState(road, { speed: 9, grip: 0.2 }), { speed: 9, grip: 0.2 });
    expect(chance.savable).toBe(true);
    const player = takeWheel(road, startState(road, { speed: 6, grip: 0.3 }), { speed: 6, grip: 0.3 });
    for (let i = 0; i < 900 && !player.over; i++) player.drive({ steer: 0, brake: 1, gas: 0 }, 1 / 60);
    expect(player.ending).toBe('stopped');
  });

  it('a longer run-up carries on up the same hill', () => {
    const longer = extendBack(tilted(curve, -0.05), 100);
    expect(longer.z[0]).toBeCloseTo(5, 6);
    expect(gradeAt(trackOf(longer), 60)).toBeCloseTo(-0.05, 6);
  });
});
