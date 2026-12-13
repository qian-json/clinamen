import { describe, expect, it } from 'vitest';
import { cruiseGas, driveWith, lastChance, ordinaryDriver, startState, takeWheel } from '../../../core/sim';
import { curveAt, FIVE, setOf } from './curves';
import { filmFor } from './film';
import { habits } from './habits';
import { handsLine, headline, lesson } from './lessons';
import { alongLane, brakeByHand, brakesAt, handsFor, REACTS, slowEnough, steadyFoot } from './person';
import { judge, placeAt, target, timeAt, type Round, type Truth } from './round';
import { readDare, writeDare } from './share';

const rounds = Array.from({ length: FIVE * setOf() }, (_, i) => {
  const curve = curveAt(i), drive = driveWith(curve.road, startState(curve.road, curve.setup, curve.from), curve.setup, ordinaryDriver);
  const truth: Truth = { ...lastChance(curve.road, drive, curve.setup), hands: handsFor(curve, drive) };
  return { round: { curve, drive, leaves: drive.leftLaneAt, truth, told: false, answer: Promise.resolve(truth) } satisfies Round, truth };
});
const each = rounds.map((r) => [r.round.curve.id, r] as const);
/** Metres before the bend where the last way out is. */
const ahead = (i: number): number => rounds[i].round.curve.road.curve.start - placeAt(rounds[i].round.drive, rounds[i].truth.t!);

describe('the curves', () => {
  it.each(each)('%s leaves time to look, and has a last chance before the bend', (_, { round, truth }) => {
    expect(round.leaves).not.toBeNull();
    expect(target(round, truth).from).toBeGreaterThan(2.5);
    expect(placeAt(round.drive, truth.t!)).toBeLessThan(round.curve.road.curve.start);
    expect(truth.hopelessFrom! - truth.t!).toBeLessThan(1.2);
    expect(round.leaves!).toBeGreaterThan(truth.hopelessFrom!);
  });

  it('teach by contrast: tighter is sooner, snow is later, speed is sooner again', () => {
    expect(ahead(1)).toBeGreaterThan(ahead(0) + 10);
    expect(ahead(2)).toBeLessThan(ahead(0) - 10);
    expect(ahead(3)).toBeGreaterThan(ahead(1) + 30);
    expect(ahead(4)).toBeLessThan(ahead(0) - 10);
  });

  it('can’t be beaten by one distance or one count', () => {
    for (const set of [rounds.slice(0, FIVE), rounds.slice(FIVE)]) {
      for (const { miss } of habits(set, { distance: String, seconds: String })) expect(miss).toBeGreaterThan(0.9);
    }
  });
});

describe('real hands', () => {
  it.each(each)('%s: start sooner than the last chance, hold the lane in time, and lose it when late', (_, { round: { curve, drive }, truth }) => {
    const { from, until } = truth.hands;
    expect(from).toBeLessThan(truth.t! - 1);
    expect(brakesAt(curve, drive, from + REACTS.slow).saved).toBe(true);
    expect(brakesAt(curve, drive, until - 1 + REACTS.quick).saved).toBe(true);
    expect(brakesAt(curve, drive, until + 0.4 + REACTS.quick).saved).toBe(false);
  });

  it.each(each)('%s: the mark is never later than the hand formula puts it', (_, { round: { curve }, truth }) => {
    expect(truth.hands.from).toBeLessThanOrEqual(brakeByHand(curve) - REACTS.slow + 1e-6);
    expect(truth.hands.until).toBeGreaterThan(truth.hands.from);
  });

  describe('at the wheel', () => {
    /** Holds the brake from `seconds` after the bar until the car does `until`, or for good. `hand` turns the front wheels on top. */
    function drive({ round: { curve, drive: was }, truth }: (typeof rounds)[number], seconds: number, hand = 0, until = 0) {
      const { road, setup } = curve, bar = placeAt(was, truth.hands.from), foot = steadyFoot(road, setup.grip), dt = 1 / 60;
      const player = takeWheel(road, startState(road, setup, Math.max(0, bar - 2.4 * setup.speed)), setup), { state } = player;
      let slowAt = Infinity, inBendAt = Infinity;
      for (let t = 0; t < 80 && player.outcome === 'driving'; t += dt) {
        const here = Math.min(road.n - 1, Math.round(state.s / road.ds)), lean = state.psi - road.psi[here], pedals = foot(state.u, state.s), braking = state.s >= bar + seconds * setup.speed && state.u > until;
        player.drive({ steer: alongLane(road, state.s, state.n, Math.max(1, state.u), state.v, state.r, Math.atan2(Math.sin(lean), Math.cos(lean))) + hand, brake: braking ? pedals.brake : 0, gas: braking ? pedals.gas : cruiseGas(state.u) }, dt);
        if (pedals.enough) slowAt = Math.min(slowAt, t);
        if (state.s > road.curve.start) inBendAt = Math.min(inBendAt, t);
      }
      return { outcome: player.outcome, waits: inBendAt - slowAt };
    }
    it.each(each)('%s: braking at the bar and holding on always holds, with no long wait', (_, round) => {
      for (const late of [-0.5, 0, 0.5, 1, 1.5]) expect(drive(round, late).outcome).toBe('saved');
      expect(drive(round, 0).waits).toBeLessThan(3);
    });
    it.each(each)('%s: letting go as soon as the sky says “Slow enough” holds too', (_, round) => {
      const { road, setup } = round.round.curve;
      expect(drive(round, 0, 0, slowEnough(road, setup.grip)).outcome).toBe('saved');
    });
    it.each(each)('%s: braking much too late, or not at all, doesn’t', (_, round) => {
      const { curve, drive: was } = round.round, tooLate = (placeAt(was, round.truth.hopelessFrom!) - placeAt(was, round.truth.hands.from)) / curve.setup.speed;
      expect(drive(round, tooLate).outcome).toBe('lost');
      expect(drive(round, 99).outcome).toBe('lost');
    });
    it.each(each)('%s: steering and never letting go takes the car out of its lane', (_, round) => {
      expect(drive(round, 99, 0.05).outcome).toBe('lost');
    });
  });
});

describe('judging a press', () => {
  const { round, truth } = rounds[0];
  it('counts anything inside the unsure range as right', () => {
    expect(judge(round, truth, (truth.t! + truth.hopelessFrom!) / 2)).toMatchObject({ kind: 'on', miss: 0, made: false });
  });
  it('measures early and late from the two ends of the range', () => {
    expect(judge(round, truth, truth.t! - 1).miss).toBeCloseTo(-1);
    expect(judge(round, truth, truth.hopelessFrom! + 1).miss).toBeCloseTo(1);
  });
  it('never counts more than the moment the car left its lane', () => {
    expect(judge(round, truth, 99).press).toBe(round.leaves);
  });
  it('finds times and places that agree, also before the drive began', () => {
    expect(placeAt(round.drive, timeAt(round.drive, 350))).toBeCloseTo(350, 0);
    expect(placeAt(round.drive, -1)).toBeCloseTo(placeAt(round.drive, 0) - round.curve.setup.speed, 0);
  });
  it('asks for real hands in the second five', () => {
    const second = rounds[FIVE];
    expect(judge(second.round, second.truth, second.truth.hands.from + 0.1).kind).toBe('on');
  });
});

describe('what plays after a press', () => {
  const none = { wayOut: async () => null } as never;
  it.each(each)('%s: “right on it” is always a save, and late is always a crash', async (_, { round, truth }) => {
    const { from, until } = target(round, truth);
    for (const press of [from, (from + until) / 2, until]) expect((await filmFor(round, truth, judge(round, truth, press), none)).saved).toBe(true);
    expect((await filmFor(round, truth, judge(round, truth, until + 0.5), none)).saved).toBe(false);
  });
});

describe('what it says at the end', () => {
  const results = (...misses: number[]) => misses.map((miss, i) => ({ id: curveAt(i).id, name: curveAt(i).name.replace('|', ' '), miss, made: miss < -2.5 }));
  it('says what was counted and names the latest one', () => {
    expect(headline(results(2, 1.6, -3.4, 1.8, 0))).toBe('First two curves: 1.8 seconds off. Last\u00a0two:\u00a00.9. Loveland Pass fooled you most, 2.0 late.');
    expect(headline(results(0.1, 0, 0.2, 0.1, -0.3))).toBe('All five within 0.3 seconds.');
  });
  it('never tells anybody off for a press that came soon enough for real hands', () => {
    const one = results(1.2, 0, 0.2, 0, -2.8);
    expect(lesson(one, 'last').wrong).toContain('waited');
    expect(headline(one)).not.toContain('Appalachian');
    expect(handsLine(one)).toBe('Appalachian Gap was your only press a real driver could have used.');
    expect(lesson(results(-3, -3, -3, -3, -3), 'last').wrong).toContain('never left it too late');
    expect(headline(results(-3, -3, -3, -3, -3))).not.toContain('fooled');
  });
  it('names the curve that fooled them', () => {
    expect(lesson(results(0.2, 0.1, -2, 0, 0.2), 'last').wrong).toContain('holds better than you thought');
    expect(lesson(results(0.2, 0.1, 0, 0, 0.2), 'last').wrong).toContain('Nothing fooled you');
  });
  it('counts both sets with the same yardstick', () => {
    expect(handsLine(results(1, 1))).toContain('none of your 2');
    expect(handsLine(results(-3, 1), [{ miss: 0, made: false }, { miss: 0, made: false }])).toBe('1 of these 2 presses came soon enough for real hands. On the first 2 it was none.');
  });
});

describe('the link', () => {
  it('brings back the same five', () => {
    const dare = { from: 'Zoë', misses: [2.1, -0.7, 0, 1.4, -3.3], set: 1 };
    expect(readDare(`#${writeDare(dare)}`, FIVE)).toEqual(dare);
  });
  it.each(['', '#beat=', '#beat=0_1_2', '#beat=0_1_2_3_4_x', '#beat=0_1_2_3_4_9999', '#nothing'])('turns away %s', (hash) => {
    expect(readDare(hash, FIVE)).toBeNull();
  });
});
