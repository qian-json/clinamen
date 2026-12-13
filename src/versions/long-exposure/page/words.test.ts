import { describe, expect, it } from 'vitest';
import { makeCurve, mphToMps, startState, takeWheel, type Ask, type CarState } from '../../../core/sim';
import type { Facts } from '../exposure/facts';
import { answer, cut, drove, settled } from './words';

const road = makeCurve({ radius: 80, angleDeg: 90, lead: 120, left: true, runout: 90 }), setup = { speed: mphToMps(29), grip: 0.12 };

/** Someone who brakes on the straight down to some speed, then turns the wheel by a fixed angle from the start of the curve. */
function drive(slowTo: number, steer: number, brakeInCurve = 0): ReturnType<typeof drove> {
  const player = takeWheel(road, startState(road, setup), setup), ask: Ask = { steer: 0, brake: 0, gas: 0 };
  const hands = ({ s, u }: CarState): void => {
    const inCurve = s > road.curve.start - 2;
    ask.steer = inCurve ? steer : 0;
    ask.brake = inCurve ? brakeInCurve : u > slowTo ? 0.1 : 0;
    ask.gas = ask.brake > 0 ? 0 : 0.06;
  };
  for (let i = 0; i < 2400 && player.outcome === 'driving' && !player.over; i++) {
    hands(player.state);
    player.drive(ask, 1 / 60);
  }
  return drove({ road, setup }, player.record(), player.outcome !== 'lost', false);
}

describe('what went wrong at the wheel', () => {
  it('says to turn more when that was it', () => {
    expect(drive(mphToMps(17), 0.012).small).toContain('didn’t turn enough');
  });
  it('says to ease the wheel back when the front tyres were past their best', () => {
    expect(drive(mphToMps(20.5), 0.3).small).toMatch(/past what the ice could hold|harder than the curve/);
  });
  it('blames the speed when it was the speed', () => {
    expect(drive(mphToMps(29), 0.08).small).toContain('holds about 22');
  });
});

const facts: Facts = { road, setup, crashes: true, person: 65, quick: 52, last: 18, late: 14, hopeless: false, room: 80, tried: 3000, settled: true };

describe('the answer', () => {
  it('matches what the counted drivers did from that spot', () => {
    expect(answer(facts, 55, null).small).toContain('quick driver');
    expect(answer(facts, 40, null).small).toContain('perfect hands');
    expect(answer(facts, 16, null).small).toContain('nothing we tried');
    expect(answer(facts, 10, null).small).toContain('no car could be saved');
  });
  it('gives the distance at once and leaves the last line out until it is found', () => {
    const early = settled({ ...facts, settled: false, last: null }, 40);
    expect(early.big).toContain('210');
    expect(early.small).not.toContain('last line');
  });
  it('counts ordinary drivers and perfect hands apart', () => {
    const standing = { t: 3, ordinary: 0, ordinaries: 24, perfect: 3, perfects: 16 };
    expect(cut(facts, standing, 40)).toMatchObject({ big: 'No ordinary driver makes it from here.' });
    expect(cut(facts, { ...standing, ordinary: 5 }, 60).big).toBe('5 of 24 ordinary drivers make it from here.');
    expect(cut(facts, standing, 16).big).toBe('None of them stay in the lane.');
  });
});
