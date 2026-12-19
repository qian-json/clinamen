import { describe, expect, it, vi } from 'vitest';
import { STARTERS } from '../src/core/cars';
import { builtInCurves } from '../src/core/road/builtIn';
import { toRoad } from '../src/core/road/realCurve';
import { startState } from '../src/core/sim/drive';
import { carefulDriver, driveWith, ordinaryDriver, type Driver } from '../src/core/sim/driver';
import { paceFor, sensibleDriver } from '../src/core/sim/goodRun';
import { extendBack, makeCurve } from '../src/core/sim/road';
import { ignoring, roughSlowDown, slowDown } from '../src/core/sim/slowDown';
import { gripOn, SURFACES, worstGrip, type SurfaceId, type TyreId } from '../src/core/sim/surfaces';
import { F, STRIDE, type CarSpec, type Drive, type Road, type Setup, type SlowDown } from '../src/core/sim/types';
import { mphToMps, mpsToMph } from '../src/core/sim/units';
import { curveSpeedLimit, joined, tilted } from './simHelpers';

// Slow is fine when the machine is busy. Wrong is not.
vi.setConfig({ testTimeout: 300_000 });

const LEAD = 700;
const curveOf = (radius: number, angleDeg = 70): Road => makeCurve({ radius, angleDeg, lead: LEAD, left: true });
const road = curveOf(80);

interface Day { mph?: number; surface?: SurfaceId; tyres?: TyreId; car?: CarSpec }
const setupFor = ({ mph = 45, surface = 'dry', tyres = 'allSeason', car }: Day = {}): Setup => ({
  speed: mphToMps(mph), grip: gripOn(surface, tyres), surface, car,
});

type Slow = Extract<SlowDown, { kind: 'slow' }>;
function slow(answer: SlowDown): Slow {
  expect(answer.kind).toBe('slow');
  return answer as Slow;
}
/** Metres before the curve. 0 when there's nothing to slow down for. */
const before = (answer: SlowDown, lead = LEAD): number => (answer.start === null ? 0 : lead - answer.start);

/** Speed at a spot on the road. */
function speedAt(drive: Drive, s: number): number {
  for (let k = 0; k < drive.frames; k++) if (drive.data[k * STRIDE + F.s] >= s) return drive.data[k * STRIDE + F.u];
  return 0;
}

/** Holds their speed to a spot, then stamps on the brake until they're down to the sign's speed. Shares no code with the engine's own. */
const lateAndHard = (spot: number, wanted: number, grip: number): Driver => (on, speed, car) => {
  const steady = carefulDriver(grip)(on, speed, car);
  let done = false;
  return (c, chi, time, dt, ask) => {
    steady(c, chi, time, dt, ask);
    if (c[F.s] < spot) return;
    done ||= c[F.u] <= wanted;
    ask.brake = done ? 0 : 1;
    ask.gas = done ? Math.max(0, Math.min(0.12, 0.05 + 0.2 * (wanted - c[F.u]))) : 0;
  };
};

const makesIt = (on: Road, day: Setup, driver: Driver, from: number): boolean => {
  const drive = driveWith(on, startState(on, day, Math.max(0, from)), day, driver);
  if (drive.leftLaneAt === null) return true;
  return drive.data[Math.round(drive.leftLaneAt / drive.dt) * STRIDE + F.s] > on.curve.end + 5;
};

describe('where to start slowing down', () => {
  it('feels like a normal sign on a dry road: about what US curve signs allow, with room to notice', () => {
    const answer = slow(slowDown(road, setupFor()));
    // 80 m at a side push of 0.19 to 0.23 g is 27 to 30 mph, about half of what the tyres could do.
    expect(mpsToMph(answer.speed)).toBeGreaterThan(26);
    expect(mpsToMph(answer.speed)).toBeLessThan(30);
    expect(answer.speed).toBeLessThan(0.6 * curveSpeedLimit(80, 0.8));
    // 2.5 s at 45 mph is 50 m, and slowing to 28.5 mph at 10 ft/s² takes about 40 m more.
    expect(before(answer)).toBeGreaterThan(80);
    expect(before(answer)).toBeLessThan(105);
    expect(answer.tooLate).toBeGreaterThan(answer.start);
    expect(answer.tooLate).toBeLessThanOrEqual(road.curve.start);
  });

  it('says it is fine when the speed already suits the curve, and which speed that is', () => {
    const answer = slowDown(road, setupFor({ mph: 25 }));
    expect(answer).toMatchObject({ kind: 'fine', start: null, tooLate: null });
    expect(answer.speed).toBeGreaterThan(mphToMps(25));
    expect(slowDown(curveOf(400), setupFor({ mph: 35 })).kind).toBe('fine');
  });

  it('moves earlier for every worse road, and asks for less speed', () => {
    const answers = SURFACES.map(({ id }) => slow(slowDown(road, setupFor({ surface: id }))));
    for (let i = 1; i < answers.length; i++) {
      expect(before(answers[i])).toBeGreaterThan(before(answers[i - 1]));
      expect(answers[i].speed).toBeLessThanOrEqual(answers[i - 1].speed + 0.01);
    }
  });

  it('still works for someone who notices 2.5 seconds late on the worst day that road has', () => {
    for (const radius of [35, 80, 180]) {
      for (const { id } of SURFACES) {
        for (const car of [undefined, STARTERS[3].spec]) {
          const on = curveOf(radius);
          const setup = setupFor({ mph: 50, surface: id, car });
          const answer = slowDown(on, setup);
          // Nobody needs 2.5 seconds to lose a mile or two an hour, so a small change comes with less warning.
          if (answer.kind !== 'slow' || setup.speed < 1.2 * answer.speed) continue;
          const worst = { ...setup, grip: worstGrip(setup.grip, id) };
          const acts = answer.start + 2.5 * setup.speed;
          expect(makesIt(on, worst, lateAndHard(acts, answer.speed, worst.grip), acts - 30)).toBe(true);
          // And on a normal day for someone who acts at any moment up to then.
          for (const part of [0, 0.5, 1]) {
            const spot = answer.start + part * 2.5 * setup.speed;
            expect(makesIt(on, setup, lateAndHard(spot, answer.speed, setup.grip), spot - 30)).toBe(true);
          }
        }
      }
    }
  });

  it('puts "too late" where braking hard stops working', () => {
    for (const [mph, id] of [[60, 'dry'], [50, 'rain'], [50, 'gravel'], [45, 'snow'], [35, 'ice']] as const) {
      const setup = setupFor({ mph, surface: id });
      const answer = slow(slowDown(road, setup));
      const at = (spot: number): boolean => makesIt(road, setup, lateAndHard(spot, answer.speed, setup.grip), spot - 30);
      expect(at(answer.tooLate - 2)).toBe(true);
      expect(at(answer.tooLate + 4)).toBe(false);
    }
  });

  it('never turns back or jumps as a knob turns', () => {
    const steps = (answers: SlowDown[], way: 1 | -1, biggest: number, late = biggest): void => {
      for (let i = 1; i < answers.length; i++) {
        const moved = way * (before(answers[i]) - before(answers[i - 1]));
        expect(moved).toBeGreaterThan(-0.2);
        expect(moved).toBeLessThan(biggest);
        const later = way * ((answers[i - 1].tooLate ?? LEAD) - (answers[i].tooLate ?? LEAD));
        expect(later).toBeGreaterThan(-0.6);
        // The red part of the road appears all at once, at the speed where not slowing at all stops working.
        expect(later).toBeLessThan(late);
      }
    };
    const sweep = (ask: typeof slowDown, id: SurfaceId, count: number): void => {
      const { grip, least, most } = SURFACES.find((one) => one.id === id)!;
      const turn = (answerAt: (part: number) => SlowDown): SlowDown[] => Array.from({ length: count + 1 }, (_, i) => answerAt(i / count));
      const coarse = 60 / count;
      // Half a mile an hour, two metres of radius and a sixtieth of the day's range of grip, when there are 60 steps.
      steps(turn((part) => ask(road, setupFor({ mph: 25 + 30 * part, surface: id }))), 1, 11 * coarse, 25);
      steps(turn((part) => ask(curveOf(30 + 120 * part), setupFor({ surface: id }))), -1, 11 * coarse, 25);
      const far = before(ask(road, { speed: 16, grip, surface: id }));
      steps(turn((part) => ask(road, { speed: 16, grip: least + (most - least) * part, surface: id })), -1, 0.2 * coarse * far, Math.max(25, 0.2 * coarse * far));
    };
    for (const { id } of SURFACES) sweep(roughSlowDown, id, 60);
    for (const id of ['dry', 'snow'] as const) sweep(slowDown, id, 30);
    sweep(slowDown, 'ice', 12);
  });

  it('the instant answer and the full one agree, so a sign does not hop', () => {
    for (const radius of [30, 80, 200]) {
      for (const { id } of SURFACES) {
        for (const mph of [30, 45, 60]) {
          const on = curveOf(radius);
          const setup = setupFor({ mph, surface: id });
          const [full, rough] = [slowDown(on, setup), roughSlowDown(on, setup)];
          expect(rough.kind).toBe(full.kind);
          expect(Math.abs(before(full) - before(rough))).toBeLessThan(1);
          if (full.kind === 'slow' && rough.kind === 'slow') expect(Math.abs(full.tooLate - rough.tooLate)).toBeLessThan(8);
        }
      }
    }
  });

  it('works with no surface given, for callers who only know the grip', () => {
    const icy = slow(slowDown(road, { speed: 20, grip: 0.12 }));
    const dry = slow(slowDown(road, { speed: 20, grip: 0.8 }));
    expect(before(icy)).toBeGreaterThan(3 * before(dry));
  });

  it('the car matters far less than tyres, and tyres less than the road', () => {
    const at = (day: Day): number => before(slowDown(road, setupFor(day)));
    for (const { id } of SURFACES) {
      const cars = STARTERS.map(({ spec }) => at({ surface: id, car: spec }));
      expect(Math.max(...cars) - Math.min(...cars)).toBeLessThan(0.03 * Math.max(...cars) + 1);
    }
    expect(at({ surface: 'ice', tyres: 'allSeason' }) - at({ surface: 'ice', tyres: 'winter' })).toBeGreaterThan(50);
    expect(at({ surface: 'ice' })).toBeGreaterThan(3 * at({ surface: 'dry' }));
  });

  it('starts sooner downhill, never counts on a climb, and says so when a hill is too slippery', () => {
    for (const { id } of SURFACES) {
      for (const mph of [25, 35, 45]) {
        const at = (rise: number): SlowDown => slowDown(tilted(road, rise), setupFor({ mph, surface: id }));
        expect(before(at(-0.02))).toBeGreaterThanOrEqual(before(at(0)) - 0.01);
        // Not shorter than on the level, and no odd extra either.
        for (const rise of [0.02, 0.05, 0.08]) {
          expect(at(rise).kind).toBe(at(0).kind);
          expect(Math.abs(before(at(rise)) - before(at(0)))).toBeLessThan(Math.max(10, 0.06 * before(at(0))));
        }
      }
    }
    const steep = tilted(road, -0.08);
    expect(slowDown(steep, setupFor({ surface: 'ice' }))).toMatchObject({ kind: 'unsure', start: null, tooLate: null, why: 'tooSlippery' });
    expect(slowDown(steep, setupFor({ surface: 'snow' })).kind).toBe('slow');
  });

  it('gives speeds the way signs do, and still moves smoothly as the speed knob turns', () => {
    const step = mphToMps(5);
    for (const { id } of SURFACES) {
      let last = 0;
      for (let mph = 12; mph <= 60; mph += 0.5) {
        const setup = { ...setupFor({ mph, surface: id }), step };
        const answer = slowDown(road, setup);
        const exact = slowDown(road, setupFor({ mph, surface: id }));
        // A sign that rounds up makes a bit more speed fine.
        if (answer.kind === 'fine') expect(setup.speed).toBeLessThanOrEqual(answer.speed + 1e-6);
        else expect(exact.kind).toBe('slow');
        if (answer.kind === 'slow') {
          expect(mpsToMph(answer.speed) / 5).toBeCloseTo(Math.round(mpsToMph(answer.speed) / 5), 6);
          expect(answer.speed).toBeLessThanOrEqual(exact.speed + step / 2 + 1e-6);
          expect(answer.speed).toBeGreaterThan(exact.speed - step);
        }
        expect(before(answer) - last).toBeGreaterThan(-0.6);
        expect(before(answer) - last).toBeLessThan(15);
        last = before(answer);
      }
    }
    // The nearest step when it works out, so 28.6 is a 30 sign, and 9 is a 10 sign on snow.
    expect(mpsToMph(slow(slowDown(road, { ...setupFor(), step })).speed)).toBeCloseTo(30, 6);
    const hairpin = curveOf(13, 100);
    const exact = slow(slowDown(hairpin, setupFor({ mph: 30, surface: 'snow' })));
    expect(mpsToMph(exact.speed)).toBeLessThan(10);
    expect(mpsToMph(slow(slowDown(hairpin, { ...setupFor({ mph: 30, surface: 'snow' }), step })).speed)).toBeCloseTo(10, 6);
    // On the worst ice the formula says 8.9 for this hairpin road, but the car does get round at 10.
    const dragon = toRoad(builtInCurves.find(({ id }) => id === 'tail-of-the-dragon')!);
    expect(mpsToMph(slow(slowDown(dragon, { ...setupFor({ surface: 'ice' }), step })).speed)).toBeCloseTo(10, 6);
    const tight = slowDown(curveOf(12), { ...setupFor({ mph: 20, surface: 'ice' }), step });
    expect(mpsToMph(slow(tight).speed)).toBeCloseTo(5, 6);
  });

  it('on a winding road it is too late before a bend on the way throws them off, never after', () => {
    // A tight bend, then enough road for someone who was set down after it to still stop for ours.
    const winding = joined(makeCurve({ radius: 35, angleDeg: 70, lead: 500, left: false, runout: 110 }), makeCurve({ radius: 70, angleDeg: 60, lead: 0, left: true }));
    const climbing = { ...winding, z: winding.z.map((_, i) => 0.06 * i) };
    for (const on of [winding, climbing]) {
      for (const surface of ['dry', 'rain', 'snow'] as const) {
        const setup = { ...setupFor({ mph: 50, surface }), step: mphToMps(5) };
        for (const answer of [slow(roughSlowDown(on, setup)), slow(slowDown(on, setup))]) {
          const holds = driveWith(on, startState(on, setup, answer.start - 60), setup, ordinaryDriver);
          const off = holds.data[Math.round(holds.leftLaneAt! / holds.dt) * STRIDE + F.s];
          expect(off).toBeLessThan(600);
          expect(answer.tooLate).toBeLessThan(off);
          expect(answer.tooLate).toBeGreaterThanOrEqual(answer.start);
        }
        const { tooLate, start, bend } = slow(slowDown(on, setup));
        expect(makesIt(on, setup, lateAndHard(Math.max(start, tooLate - 12), bend!.speed, setup.grip), start - 60)).toBe(true);
      }
    }
  });

  it('says "fine" only when someone who holds that speed gets round, up an icy hill too', () => {
    const wide = makeCurve({ radius: 260, angleDeg: 40, lead: 500, left: true });
    const climb = tilted(wide, 0.06);
    const setup = { ...setupFor({ mph: 25, surface: 'ice' }), step: mphToMps(5) };
    for (const answer of [roughSlowDown(wide, setup), slowDown(wide, setup)]) expect(answer.kind).toBe('fine');
    // Holding 25 up the hill takes so much of the grip that the car slides wide.
    const from = climb.curve.start - 5.5 * setup.speed;
    expect(ignoring(climb, setup, from)).not.toBe('round');
    for (const answer of [roughSlowDown(climb, setup), slowDown(climb, setup)]) {
      expect(answer.kind).not.toBe('fine');
      if (answer.kind === 'slow') expect(answer.speed).toBeLessThan(setup.speed);
    }
    for (const { id } of SURFACES) {
      for (const rise of [-0.05, 0, 0.04, 0.07]) {
        const day = { ...setupFor({ mph: 30, surface: id }), step: mphToMps(5) };
        const on = tilted(wide, rise);
        for (const answer of [roughSlowDown(on, day), slowDown(on, day)]) {
          if (answer.kind === 'fine') expect(ignoring(on, day, on.curve.start - 5.5 * day.speed)).toBe('round');
        }
      }
    }
  });

  it('says it is never too late exactly when nobody needs to slow', () => {
    for (const { id } of SURFACES) {
      for (let mph = 20; mph <= 75; mph += 5) {
        const setup = setupFor({ mph, surface: id });
        const answer = slowDown(road, setup);
        if (answer.kind !== 'slow') continue;
        const never = answer.tooLate === road.curve.start;
        if (ignoring(road, setup) === 'round') expect(never).toBe(true);
        if (ignoring(road, setup) === 'crash') expect(never).toBe(false);
      }
    }
    expect(ignoring(road, setupFor({ mph: 45 }))).toBe('round');
    expect(ignoring(road, setupFor({ mph: 45, surface: 'snow' }))).toBe('crash');
    expect(ignoring(road, setupFor({ mph: 75 }))).toBe('crash');
  });

  it('on a road that is too short, gives the spot before it begins as a number below 0', () => {
    const short = makeCurve({ radius: 80, angleDeg: 70, lead: 60, left: true });
    for (const id of ['dry', 'snow', 'ice'] as const) {
      const setup = setupFor({ surface: id });
      const [whole, cut] = [slow(slowDown(road, setup)), slow(slowDown(short, setup))];
      expect(cut.start).toBeLessThan(0);
      expect(cut.start - 60).toBeCloseTo(whole.start - LEAD, 0);
      expect(Math.abs(cut.tooLate - 60 - (whole.tooLate - LEAD))).toBeLessThan(1);
      expect(Math.abs(slow(roughSlowDown(short, setup)).start - cut.start)).toBeLessThan(1);
    }
  });

  it('slows for an earlier bend first when it has to, and says which one', () => {
    // A tight bend 60 m before a gentle one.
    const tight = makeCurve({ radius: 45, angleDeg: 40, lead: 500, left: false, runout: 60 });
    const both = joined(tight, makeCurve({ radius: 150, angleDeg: 40, lead: 0, left: true }));
    for (const id of ['dry', 'rain', 'snow'] as const) {
      const setup = { ...setupFor({ mph: 40, surface: id }), step: mphToMps(5) };
      const answer = slow(slowDown(both, setup));
      expect(answer.bend).toBeDefined();
      expect(answer.bend!.left).toBe(false);
      expect(answer.start).toBeLessThan(answer.bend!.start);
      expect(answer.bend!.start).toBeGreaterThan(470);
      expect(answer.bend!.end).toBeLessThan(both.curve.start);
      expect(answer.bend!.speed).toBeLessThan(answer.speed + 0.01);
      const pace = paceFor(both, setup, answer);
      expect(pace(answer.start - 5)).toBeCloseTo(setup.speed, 6);
      expect(pace(505)).toBeLessThanOrEqual(answer.bend!.speed + 0.01);
      const run = driveWith(both, startState(both, setup, answer.start - 60), setup, sensibleDriver(setup, answer));
      expect(run.leftLaneAt).toBeNull();
    }
    expect(slow(slowDown(road, setupFor())).bend).toBeUndefined();
  });

  it('has an answer for every hairpin a car can drive, in every car, and drives it', () => {
    for (const { spec: car } of STARTERS) {
      for (const radius of [6, 8, 12]) {
        const hairpin = makeCurve({ radius, angleDeg: 175, lead: 500, left: true });
        for (const surface of ['dry', 'rain', 'snow'] as const) {
          const setup = { ...setupFor({ mph: 37, surface, car }), step: mphToMps(5) };
          const answer = slow(slowDown(hairpin, setup));
          for (const day of [setup, { ...setup, grip: worstGrip(setup.grip, surface) }]) {
            expect(makesIt(hairpin, day, sensibleDriver(setup, answer), answer.start - 50)).toBe(true);
          }
        }
      }
    }
  });

  it('says it is not sure, at once and on every road, when the lane is drawn tighter than a car can turn', () => {
    const impossible = makeCurve({ radius: 2.5, angleDeg: 170, lead: 300, left: false });
    for (const surface of ['dry', 'snow'] as const) {
      const answers = [roughSlowDown(impossible, setupFor({ surface })), slowDown(impossible, setupFor({ surface }))];
      for (const answer of answers) expect(answer).toMatchObject({ kind: 'unsure', why: 'notFound', nobody: false, usual: null, worksAt: null });
    }
  });

  it('says what the distance is for, in parts that add up to it', () => {
    const winding = joined(makeCurve({ radius: 25, angleDeg: 60, lead: 500, left: true }), makeCurve({ radius: 90, angleDeg: 70, lead: 90, left: false }));
    for (const on of [road, winding, tilted(curveOf(120, 60), -0.05)]) {
      for (const { id } of SURFACES) {
        const setup = { ...setupFor({ surface: id }), step: mphToMps(5) };
        for (const answer of [roughSlowDown(on, setup), slowDown(on, setup)]) {
          if (answer.kind !== 'slow') continue;
          const { notice, slowing, spare, after } = answer.parts;
          expect(notice + slowing + spare + after).toBeCloseTo(on.curve.start - answer.start, 6);
          for (const part of [notice, slowing, spare, after]) expect(part).toBeGreaterThanOrEqual(0);
          expect(notice).toBeLessThanOrEqual(2.5 * setup.speed + 1e-9);
          expect(after).toBeCloseTo(answer.bend ? on.curve.start - answer.bend.start : 0, 6);
        }
      }
    }
    // On dry road comfort asks for more than the worst day does. On ice it's the other way round.
    expect(slow(slowDown(road, setupFor())).parts.spare).toBeLessThan(1);
    expect(slow(slowDown(road, setupFor({ surface: 'ice' }))).parts.spare).toBeGreaterThan(20);
  });

  it('when the worst day leaves no answer, says what a usual day and a lower speed would give', () => {
    const ice = { ...setupFor({ surface: 'ice' }), step: mphToMps(5) };
    // Steeper than the worst ice can hold a car, but not than usual ice.
    const hill = tilted(curveOf(80), -0.07);
    for (const answer of [roughSlowDown(hill, ice), slowDown(hill, ice)]) {
      if (answer.kind !== 'unsure') throw new Error(answer.kind);
      expect(answer).toMatchObject({ why: 'tooSlippery', nobody: true, worksAt: null });
      expect(answer.usual!.speed).toBeGreaterThan(0);
      expect(answer.usual!.start).toBeLessThan(hill.curve.start);
    }
    // Steep enough to use up the room to spare, but someone with a perfect foot could still do it.
    const close = slowDown(tilted(curveOf(80), -0.05), ice);
    expect(close).toMatchObject({ kind: 'unsure', nobody: false });
  });

  it('on every built-in road the driver who obeys makes it all the way round, on a usual day and on the worst', () => {
    for (const curve of builtInCurves) {
      const real = extendBack(toRoad(curve), 1500);
      for (const { id } of SURFACES) {
        for (const mph of [30, 45, 60]) {
          const setup = { ...setupFor({ mph, surface: id, car: STARTERS[2].spec }), step: mphToMps(5) };
          const answer = slowDown(real, setup);
          expect(answer.kind).not.toBe('unsure');
          const from = (answer.start ?? real.curve.start) - 3 * setup.speed;
          for (const grip of [setup.grip, worstGrip(setup.grip, id)]) {
            const run = driveWith(real, startState(real, setup, from), { ...setup, grip }, sensibleDriver(setup, answer));
            const left = run.leftLaneAt === null ? Infinity : run.data[Math.round(run.leftLaneAt / run.dt) * STRIDE + F.s];
            expect(left).toBeGreaterThan(real.curve.end + 5);
          }
        }
      }
    }
  });
});

describe('a good run to show', () => {
  it('holds the speed to the sign, is down to the sign\'s speed at the curve, and makes it round', () => {
    for (const { id } of SURFACES) {
      for (const mph of [35, 45, 60]) {
        for (const car of [undefined, STARTERS[4].spec]) {
          const setup = setupFor({ mph, surface: id, car });
          const answer = slow(roughSlowDown(road, setup));
          const run = driveWith(road, startState(road, setup, answer.start - 60), setup, sensibleDriver(setup, answer));
          expect(run.leftLaneAt).toBeNull();
          expect(Math.abs(speedAt(run, answer.start - 1) - setup.speed)).toBeLessThan(0.3);
          expect(speedAt(run, answer.start + 0.5 * before(answer))).toBeLessThan(setup.speed - 0.3);
          expect(Math.abs(mpsToMph(speedAt(run, LEAD) - answer.speed))).toBeLessThan(0.7);
        }
      }
    }
  });

  it('is down to the speed on the sign at the curve on the worst day too, downhill and on worn tyres', () => {
    for (const id of ['rain', 'gravel', 'snow', 'ice'] as const) {
      for (const rise of [0, -0.03, -0.08]) {
        for (const radius of [35, 90]) {
          const on = rise ? tilted(curveOf(radius), rise) : curveOf(radius);
          const setup = { ...setupFor({ mph: 55, surface: id, tyres: 'worn', car: STARTERS[0].spec }), step: mphToMps(5) };
          const answer = slowDown(on, setup);
          if (answer.kind !== 'slow' || answer.start < 100) continue;
          const day = { ...setup, grip: worstGrip(setup.grip, id) };
          const run = driveWith(on, startState(on, day, answer.start - 60), day, sensibleDriver(setup, answer));
          expect(run.leftLaneAt).toBeNull();
          expect(speedAt(run, LEAD)).toBeLessThan(answer.speed + 1.1);
        }
      }
    }
  });

  it('spreads the slowing over what is left when the road starts past the sign', () => {
    const short = makeCurve({ radius: 80, angleDeg: 70, lead: 60, left: true });
    const setup = setupFor();
    const run = driveWith(short, startState(short, setup), setup, sensibleDriver(setup, slow(slowDown(short, setup))));
    expect(run.leftLaneAt).toBeNull();
    expect(Math.abs(mpsToMph(speedAt(run, 60)) - 28.6)).toBeLessThan(1);
  });

  it('just drives when there is nothing to slow down for', () => {
    const setup = setupFor({ mph: 25 });
    const run = driveWith(road, startState(road, setup, 600), setup, sensibleDriver(setup, slowDown(road, setup)));
    expect(run.leftLaneAt).toBeNull();
    expect(Math.abs(speedAt(run, LEAD + 20) - setup.speed)).toBeLessThan(0.3);
  });
});
