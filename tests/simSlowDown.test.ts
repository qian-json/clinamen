import { describe, expect, it, vi } from 'vitest';
import { STARTERS } from '../src/core/cars';
import { builtInCurves } from '../src/core/road/builtIn';
import { toRoad } from '../src/core/road/realCurve';
import { startState } from '../src/core/sim/drive';
import { carefulDriver, driveWith, type Driver } from '../src/core/sim/driver';
import { curveSpeedLimit } from '../src/core/sim/formulas';
import { sensibleDriver } from '../src/core/sim/goodRun';
import { makeCurve } from '../src/core/sim/road';
import { roughSlowDown, slowDown } from '../src/core/sim/slowDown';
import { gripOn, SURFACES, worstGrip, type SurfaceId, type TyreId } from '../src/core/sim/surfaces';
import { F, STRIDE, type CarSpec, type Drive, type Road, type Setup, type SlowDown } from '../src/core/sim/types';
import { mphToMps, mpsToMph } from '../src/core/sim/units';
import { tilted } from './simHelpers';

// Slow is fine when the machine is busy. Wrong is not.
vi.setConfig({ testTimeout: 90_000 });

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
          if (answer.kind !== 'slow' || setup.speed < 1.12 * answer.speed) continue;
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
    const steps = (answers: SlowDown[], way: 1 | -1, biggest: number): void => {
      for (let i = 1; i < answers.length; i++) {
        const moved = way * (before(answers[i]) - before(answers[i - 1]));
        expect(moved).toBeGreaterThan(-0.2);
        expect(moved).toBeLessThan(biggest);
        const late = way * ((answers[i - 1].tooLate ?? LEAD) - (answers[i].tooLate ?? LEAD));
        expect(late).toBeGreaterThan(-0.6);
        expect(late).toBeLessThan(biggest);
      }
    };
    const sweep = (ask: typeof slowDown, id: SurfaceId, count: number): void => {
      const { grip, least, most } = SURFACES.find((one) => one.id === id)!;
      const turn = (answerAt: (part: number) => SlowDown): SlowDown[] => Array.from({ length: count + 1 }, (_, i) => answerAt(i / count));
      const coarse = 60 / count;
      // Half a mile an hour, two metres of radius and a sixtieth of the day's range of grip, when there are 60 steps.
      steps(turn((part) => ask(road, setupFor({ mph: 25 + 30 * part, surface: id }))), 1, 10 * coarse);
      steps(turn((part) => ask(curveOf(30 + 120 * part), setupFor({ surface: id }))), -1, 10 * coarse);
      const far = before(ask(road, { speed: 16, grip, surface: id }));
      steps(turn((part) => ask(road, { speed: 16, grip: least + (most - least) * part, surface: id })), -1, 0.2 * coarse * far);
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
          if (full.kind === 'slow' && rough.kind === 'slow') expect(Math.abs(full.tooLate - rough.tooLate)).toBeLessThan(6);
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

  it('starts sooner downhill and later uphill, and gives up honestly on a hill of wet ice', () => {
    for (const id of ['rain', 'snow', 'ice'] as const) {
      const at = (rise: number): number => before(slow(slowDown(tilted(road, rise), setupFor({ mph: 35, surface: id }))));
      expect(at(-0.02)).toBeGreaterThanOrEqual(at(0));
      expect(at(0.02)).toBeLessThanOrEqual(at(0));
    }
    const steep = tilted(road, -0.08);
    expect(slowDown(steep, setupFor({ surface: 'ice' }))).toMatchObject({ kind: 'unsure', start: null, tooLate: null });
    expect(slowDown(steep, setupFor({ surface: 'snow' })).kind).toBe('slow');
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

  it('gives a sound answer on every built-in road', () => {
    for (const curve of builtInCurves) {
      const real = toRoad(curve);
      for (const { id } of SURFACES) {
        const setup = setupFor({ mph: 40, surface: id });
        const answer = slowDown(real, setup);
        if (answer.kind !== 'slow') continue;
        expect(answer.tooLate).toBeGreaterThanOrEqual(answer.start);
        expect(answer.tooLate).toBeLessThanOrEqual(real.curve.start);
        expect(answer.speed).toBeLessThan(setup.speed);
        if (answer.start < 0) continue;
        const run = driveWith(real, startState(real, setup, answer.start - 20), setup, sensibleDriver(setup, answer));
        const left = run.leftLaneAt === null ? Infinity : run.data[Math.round(run.leftLaneAt / run.dt) * STRIDE + F.s];
        expect(left).toBeGreaterThan(real.curve.end + 5);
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
