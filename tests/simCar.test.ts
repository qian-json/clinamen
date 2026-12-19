import { describe, expect, it, vi } from 'vitest';
import { advance, CAR, DT, packState, tyreCurve } from '../src/core/sim/car';
import { cruiseGas, run, startState } from '../src/core/sim/drive';
import { planHands } from '../src/core/sim/plan';
import { Random } from '../src/core/sim/random';
import { makeCurve } from '../src/core/sim/road';
import { trackOf } from '../src/core/sim/track';
import { F, STRIDE, type CarState } from '../src/core/sim/types';
import { G } from '../src/core/sim/units';
import { brakingDistance, curveSpeedLimit } from './simHelpers';

// Slow is fine when the machine is busy. Wrong is not.
vi.setConfig({ testTimeout: 300_000 });

const rolling = (u: number): CarState => ({
  t: 0, x: 0, y: 0, psi: 0, u, v: 0, r: 0, steer: 0, brake: 0, gas: 0, s: 0, n: 0,
});

/** Energy of motion per kilogram, including spin. */
const energy = (c: Float64Array): number =>
  0.5 * (c[F.u] ** 2 + c[F.v] ** 2 + CAR.spinRadius2 * c[F.r] ** 2);

describe('tyres', () => {
  it('follow the magic formula, peak at exactly 1 and never go over', () => {
    let top = 0;
    for (let y = 0; y < 300; y += 0.01) {
      const share = tyreCurve(y);
      expect(Math.abs(share - Math.sin(1.5 * Math.atan(y)))).toBeLessThan(0.001);
      top = Math.max(top, share);
    }
    expect(top).toBeLessThanOrEqual(1);
    expect(top).toBeGreaterThan(0.99999);
    expect(tyreCurve(Math.sqrt(3))).toBeCloseTo(1, 12);
    expect(tyreCurve(-2)).toBe(-tyreCurve(2));
  });
});

describe('stopping', () => {
  for (const grip of [0.08, 0.12, 0.3, 0.8]) {
    for (const speed of [8, 13, 25]) {
      it(`from ${speed} m/s at grip ${grip} matches v² / (2 mu g)`, () => {
        const c = packState(rolling(speed));
        let steps = 0;
        while (c[F.u] > 0.01 && steps < 60_000) {
          advance(c, 0, 1, 0, grip, DT, 0, 0);
          steps++;
        }
        // The exact answer with anti-lock at 98% and air drag: ln(1 + k v² / a) / 2k. The pedal takes a
        // moment to go down, which adds a little.
        const a = CAR.abs * grip * G;
        const exact = Math.log(1 + (CAR.air * speed * speed) / a) / (2 * CAR.air);
        expect(c[F.x]).toBeGreaterThan(0.995 * exact);
        expect(c[F.x]).toBeLessThan(1.01 * exact + speed * CAR.pedalTime);
        // And the bare formula is close to that.
        expect(Math.abs(c[F.x] - brakingDistance(speed, 0, grip))).toBeLessThan(0.07 * exact + speed * CAR.pedalTime);
        expect(c[F.y]).toBe(0);
      });
    }
  }

  it('settles to a complete stop and stays there', () => {
    const c = packState(rolling(10));
    for (let k = 0; k < 2500; k++) advance(c, 0.1, 1, 0, 0.3, DT, 0, 0);
    const x = c[F.x];
    for (let k = 0; k < 500; k++) advance(c, 0.1, 1, 0, 0.3, DT, 0, 0);
    expect(Math.hypot(c[F.u], c[F.v])).toBeLessThan(1e-6);
    expect(Math.abs(c[F.x] - x)).toBeLessThan(1e-6);
  });
});

describe('cornering', () => {
  for (const [radius, grip] of [[30, 0.8], [80, 0.12], [80, 0.8], [200, 0.3]]) {
    it(`holds radius ${radius} at grip ${grip} up to sqrt(mu g R) and not beyond`, () => {
      const road = makeCurve({ radius, angleDeg: 300, lead: 30, left: true });
      const track = trackOf(road);
      const limit = curveSpeedLimit(radius, grip);
      const holds = (speed: number): boolean => {
        const start = { ...startState(road, { speed, grip }, 40) };
        const stretch = { from: 40, length: 1e6, seconds: 1e6, n: 0, firmest: CAR.abs };
        // Follow the middle of the lane at a steady speed with perfect reflexes.
        const plan = { kind: 'line' as const, numbers: Float64Array.of(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0.6, 0), stretch };
        const hold = planHands(track, plan, grip);
        const drive = run(road, start, { speed, grip }, (c, chi, time, dt, ask) => {
          hold(c, chi, time, dt, ask);
          ask.brake = 0;
          ask.gas = Math.max(0, cruiseGas(speed) + speed - c[F.u]);
        }, { seconds: 14 });
        return drive.leftLaneAt === null;
      };
      expect(holds(0.96 * limit)).toBe(true);
      expect(holds(1.05 * limit)).toBe(false);
    });
  }
});

describe('laws the car has to obey', () => {
  it('tyres never push harder than grip x weight, whatever you do', () => {
    const random = new Random(3);
    for (let i = 0; i < 4000; i++) {
      const grip = 0.05 + random.next();
      const c = packState({
        ...rolling(60 * random.next() - 15),
        psi: 6 * random.next(), v: 20 * random.next() - 10, r: 4 * random.next() - 2,
        steer: random.next() - 0.5, brake: random.next(), gas: random.next(),
      });
      const { [F.u]: u, [F.v]: v } = c;
      advance(c, random.next() - 0.5, random.next(), random.next(), grip, DT, 0, 0);
      const drag = CAR.air * Math.hypot(u, v);
      const push = Math.hypot(c[F.ax] + drag * u, c[F.ay] + drag * v);
      expect(push).toBeLessThanOrEqual(grip * G * (1 + 1e-9));
    }
  });

  it('moves exactly like a point with constant acceleration over each step', () => {
    const c = packState({ ...rolling(20), psi: 0.4, v: 1.5, r: 0.3, steer: 0.1 });
    for (let k = 0; k < 300; k++) {
      const old = c.slice();
      advance(c, 0.2, 0.3, 0, 0.5, DT, 0, 0);
      const world = (s: Float64Array): [number, number] => [
        s[F.u] * Math.cos(s[F.psi]) - s[F.v] * Math.sin(s[F.psi]),
        s[F.u] * Math.sin(s[F.psi]) + s[F.v] * Math.cos(s[F.psi]),
      ];
      const [ax, ay] = world(old);
      const [bx, by] = world(c);
      expect(c[F.x]).toBeCloseTo(old[F.x] + (DT * (ax + bx)) / 2, 10);
      expect(c[F.y]).toBeCloseTo(old[F.y] + (DT * (ay + by)) / 2, 10);
      expect(Math.hypot(bx - ax, by - ay) / DT).toBeCloseTo(Math.hypot(c[F.ax], c[F.ay]), 8);
    }
  });

  it('never gains energy without gas', () => {
    const random = new Random(5);
    for (let i = 0; i < 400; i++) {
      const grip = 0.05 + 0.9 * random.next();
      const c = packState({ ...rolling(40 * random.next()), v: 12 * random.next() - 6, r: 3 * random.next() - 1.5 });
      let before = energy(c);
      let steer = 0;
      for (let k = 0; k < 800; k++) {
        if (k % 40 === 0) steer = random.next() - 0.5;
        // Every other drive ploughs through the snow bank, each axle at its own depth.
        advance(c, steer, random.next(), 0, grip, DT, (i % 2) * random.next(), (i % 2) * random.next());
        const after = energy(c);
        expect(after).toBeLessThanOrEqual(before + 1e-9);
        before = after;
      }
    }
  });

  it('is the same car turning left and right', () => {
    const a = packState({ ...rolling(15), v: 0.5, r: 0.2 });
    const b = packState({ ...rolling(15), v: -0.5, r: -0.2 });
    for (let k = 0; k < 1000; k++) {
      const steer = 0.2 * Math.sin(k / 60);
      advance(a, steer, 0.1, 0.05, 0.25, DT, 0, 0);
      advance(b, -steer, 0.1, 0.05, 0.25, DT, 0, 0);
    }
    expect(b[F.x]).toBeCloseTo(a[F.x], 9);
    for (const i of [F.y, F.psi, F.v, F.r, F.steer]) expect(b[i]).toBeCloseTo(-a[i], 9);
  });

  it('barely changes when the time step is halved', () => {
    const at = (dt: number, grip: number): Float64Array => {
      const c = packState(rolling(13));
      for (let k = 0; k < Math.round(6 / dt); k++) {
        const t = k * dt;
        advance(c, t < 2 ? 0 : 0.06, t > 4 ? 0.05 : 0, t < 4 ? 0.1 : 0, grip, dt, 0, 0);
      }
      return c;
    };
    for (const grip of [0.12, 0.8]) {
      const normal = at(DT, grip);
      const half = at(DT / 2, grip);
      const tiny = at(DT / 32, grip);
      // About 70 m of driving with a turn and a brake: centimetres.
      expect(Math.hypot(normal[F.x] - half[F.x], normal[F.y] - half[F.y])).toBeLessThan(0.08);
      expect(Math.hypot(normal[F.x] - tiny[F.x], normal[F.y] - tiny[F.y])).toBeLessThan(0.15);
    }
  });

  it('survives thousands of wild starts without a single bad number', () => {
    const random = new Random(11);
    for (let i = 0; i < 3000; i++) {
      const grip = 0.05 + random.next();
      const c = packState({
        ...rolling(90 * random.next() - 20), v: 40 * random.next() - 20, r: 10 * random.next() - 5, psi: 10 * random.next(),
      });
      for (let k = 0; k < 120; k++) {
        advance(c, 2 * random.next() - 1, random.next(), random.next(), grip, 0.02, random.next(), random.next());
      }
      for (let j = 0; j < STRIDE; j++) expect(Number.isFinite(c[j])).toBe(true);
      expect(Math.hypot(c[F.u], c[F.v])).toBeLessThan(90);
    }
  });
});
