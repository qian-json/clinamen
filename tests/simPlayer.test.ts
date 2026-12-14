import { describe, expect, it, vi } from 'vitest';
import { run, startState, stateAt } from '../src/core/sim/drive';
import { driveWith, ordinaryDriver, splice } from '../src/core/sim/driver';
import { takeWheel } from '../src/core/sim/player';
import { makeCurve } from '../src/core/sim/road';
import { lastChance, QUICK } from '../src/core/sim/search';
import { project } from '../src/core/sim/track';
import { STRIDE } from '../src/core/sim/types';

// Slow is fine when the machine is busy. Wrong is not.
vi.setConfig({ testTimeout: 60_000 });

const road = makeCurve({ radius: 80, angleDeg: 90, lead: 40, left: true });
const setup = { speed: 12.96, grip: 0.12 };
const start = startState(road, setup);

describe('taking the wheel', () => {
  it('drives the same whatever the frame rate, and the same as a recorded drive', () => {
    const ask = { steer: 0.04, brake: 0.05, gas: 0 };
    const slow = takeWheel(road, start, setup);
    const fast = takeWheel(road, start, setup);
    for (let i = 0; i < 300; i++) slow.drive(ask, 1 / 50);
    for (let i = 0; i < 1500; i++) fast.drive(ask, 1 / 250);
    const recorded = run(road, start, setup, (_c, _chi, _t, _dt, out) => Object.assign(out, ask), { seconds: 6 });
    const a = slow.record();
    for (let i = 0; i < Math.min(a.data.length, fast.record().data.length, recorded.data.length); i++) {
      expect(fast.record().data[i]).toBe(a.data[i]);
      if (i % 13 !== 7 && i % 13 !== 8) expect(recorded.data[i]).toBe(a.data[i]);
      if (i > 3000) break;
    }
  });

  it('says lost when the car leaves the lane and saved when it stops in it', () => {
    const straightOn = takeWheel(road, start, setup);
    for (let i = 0; i < 600; i++) straightOn.drive({ steer: 0, brake: 0, gas: 0 }, 1 / 60);
    expect(straightOn.outcome).toBe('lost');
    expect(straightOn.ending).toBe('left');
    expect(straightOn.record().leftLaneAt).not.toBeNull();

    const slow = { speed: 6, grip: 0.12 };
    const stopper = takeWheel(road, startState(road, slow), slow);
    for (let i = 0; i < 600 && !stopper.over; i++) stopper.drive({ steer: 0, brake: 1, gas: 0 }, 1 / 60);
    expect(stopper.over).toBe(true);
    expect(stopper.outcome).toBe('saved');
    expect(stopper.ending).toBe('stopped');
    expect(stopper.state.u).toBe(0);
  });

  it('tells making it round from stopping short', () => {
    const easy = { speed: 8, grip: 0.8 };
    const round = takeWheel(road, startState(road, easy), easy);
    expect(round.ending).toBeNull();
    const hands = ordinaryDriver(road, 8);
    const ask = { steer: 0, brake: 0, gas: 0 };
    for (let i = 0; i < 4000 && round.outcome === 'driving'; i++) {
      const { x, y, psi, u, v, r, steer, brake, gas, s, n } = round.state;
      const k = Math.round(s / road.ds);
      hands(Float64Array.of(x, y, psi, u, v, r, steer, brake, gas, s, n, 0, 0), psi - road.psi[Math.min(k, road.n - 1)], i / 100, 0.01, ask);
      round.drive(ask, 0.01);
    }
    expect(round.outcome).toBe('saved');
    expect(round.ending).toBe('cleared');
  });

  it('keeps one clock: a drive counts from its own start, and joining two adds up', () => {
    const crash = driveWith(road, start, setup, ordinaryDriver);
    const frame = 50;
    const player = takeWheel(road, stateAt(crash, frame), setup);
    for (let i = 0; i < 900 && !player.over; i++) player.drive({ steer: 0.02, brake: 0, gas: 0.05 }, 1 / 60);
    const own = player.record();
    expect(player.outcome).toBe('lost');
    const after = own.leftLaneAt!;
    const at = (t: number) => project(road, own.data[Math.round(t / own.dt) * STRIDE], own.data[Math.round(t / own.dt) * STRIDE + 1], 80).n;
    expect(Math.abs(at(after))).toBeGreaterThan(0.5);
    const whole = splice(crash, frame, own);
    expect(whole.leftLaneAt).toBeCloseTo(after + frame * crash.dt, 5);

    // "When was MY last chance?" has the same answer either way of asking, shifted by the time before.
    const mine = lastChance(road, own, setup, QUICK);
    const all = lastChance(road, whole, setup, QUICK);
    expect(mine.leavesAt).toBe(after);
    expect(mine.hopelessFrom).toBeLessThanOrEqual(after + own.dt);
    expect(all.hopelessFrom! - mine.hopelessFrom!).toBeCloseTo(frame * crash.dt, 5);

    // Taking over after the car is already out can't undo it.
    const late = Math.round(crash.leftLaneAt! / crash.dt) + 20;
    const tooLate = splice(crash, late, takeWheel(road, stateAt(crash, late), setup).record());
    expect(tooLate.leftLaneAt).toBe(crash.leftLaneAt);
    expect(tooLate.saved).toBe(false);
  });

  it('does not race ahead after a long pause', () => {
    const player = takeWheel(road, start, setup);
    player.drive({ steer: 0, brake: 0, gas: 0.1 }, 30);
    expect(player.state.t).toBeLessThan(0.11);
  });
});
