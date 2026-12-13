import { DataTexture } from 'three';
import { describe, expect, it } from 'vitest';
import { driveWith, F, makeCurve, mphToMps, ordinaryDriver, startState, STRIDE, type Drive, type Road } from '../src/core/sim';
import { replay } from '../src/core/world/effects/trace';
import { makeTrails } from '../src/core/world/effects/trails';
import { makeGround } from '../src/core/world/ground/heights';
import { besideCar, makePath, pointAt, slideRoom } from '../src/core/world/ground/path';
import { makePosts } from '../src/core/world/props/posts';
import { makeResolution } from '../src/core/world/resolution';
import { makeShade } from '../src/core/world/shade';

const curve = (radius: number, left = true) => makeCurve({ radius, angleDeg: 80, lead: 40, left, runout: 120 });
const crash = (road: Road, mph: number, grip: number) => {
  const setup = { speed: mphToMps(mph), grip };
  return driveWith(road, startState(road, setup), setup, ordinaryDriver);
};
const blank = new DataTexture(new Uint8Array(4), 1, 1);
const shade = makeShade({ noise: blank, bumps: blank, dispose() {} }, blank, false);

describe('the roadside', () => {
  it('keeps the rail clear of every part of a sliding car up to 60 mph', () => {
    for (const radius of [30, 50, 80, 120, 200]) for (const left of [true, false]) {
      const road = curve(radius, left), path = makePath(road);
      for (const grip of [0.08, 0.12, 0.3, 0.8]) for (const mph of [25, 36, 45, 60]) {
        replay(crash(road, mph, grip), (car) => {
          for (const ahead of [-2.35, 2.35]) for (const aside of [-0.95, 0.95]) {
            const { s, n } = besideCar(path, car, ahead, aside, { s: 0, n: 0 }), side = Math.sign(n);
            const past = side < 0 ? path.right - n : n - path.left;
            if (past > 0 && slideRoom(path, s, side)) expect(past, `${radius} m, ${mph} mph, grip ${grip}`).toBeLessThan(slideRoom(path, s, side));
          }
        });
      }
    }
  });

  it('knocks a post over when the car gets there, and stands it up again before that', () => {
    const road = curve(80), path = makePath(road), ground = makeGround(path, 7), spot = { x: 0, y: 0, psi: 0 };
    const beside = (s: number, side: number, past: number) => {
      const n = side < 0 ? path.right - past : path.left + past;
      pointAt(path, s, n, spot);
      return { x: spot.x, y: spot.y, turn: spot.psi, h: ground.on(s, n, spot.x, spot.y) };
    };
    const posts = makePosts(shade, path, beside, () => true), hits = posts.mesh.geometry.getAttribute('hit');
    const fallen = () => new Set(Array.from({ length: hits.count }, (_, i) => hits.getX(i)).filter((t) => t < 1e8));
    const drive = crash(road, 29, 0.12);
    replay(drive, posts.add);
    expect(fallen().size).toBeGreaterThan(0);
    for (const t of fallen()) expect(t).toBeGreaterThan(drive.leftLaneAt!);
    posts.cutAfter(drive.leftLaneAt!);
    expect(fallen().size).toBe(0);
  });
});

describe('the ground', () => {
  it('has no cliff between two stretches of road at different heights', () => {
    const road = makeCurve({ radius: 18, angleDeg: 180, lead: 120, left: true, runout: 160 });
    for (let i = 0; i < road.n; i++) road.z[i] = i * road.ds * 0.06;
    const ground = makeGround(makePath(road), 7);
    let steepest = 0;
    for (let x = 20; x < 110; x += 2) for (let y = 4; y < 32; y += 0.5) steepest = Math.max(steepest, Math.abs(ground.at(x, y + 0.25) - ground.at(x, y)) / 0.25);
    expect(steepest).toBeLessThan(1.2);
  });
});

describe('light trails', () => {
  it('break exactly where the car leaves the lane', () => {
    const road = curve(80), ground = makeGround(makePath(road), 7), trails = makeTrails(shade);
    const drives: Drive[] = [25, 29, 36, 45].map((mph) => crash(road, mph, 0.12));
    trails.set(drives, ground);
    const paths = (trails.mesh.material as unknown as { uniforms: { uPaths: { value: DataTexture } } }).uniforms.uPaths.value.image.data as unknown as Float32Array;
    drives.forEach((drive, row) => {
      const f = Math.round(drive.leftLaneAt! / drive.dt) * STRIDE, o = (row * 64 + 45) * 4;
      expect(Math.hypot(paths[o] - drive.data[f + F.x], -paths[o + 2] - drive.data[f + F.y])).toBeLessThan(0.5);
    });
  });
});

describe('resolution', () => {
  /** Runs pictures that come `gap` ms apart and take the chip `chip` ms. */
  const run = (r: ReturnType<typeof makeResolution>, count: number, gap: number) => {
    for (let i = 0; i < count; i++) {
      r.measure(gap);
      r.settle(false);
      r.drawn();
    }
  };
  it('ignores a hitch', () => {
    const r = makeResolution(2, 0.8, (done) => done(12));
    for (let k = 0; k < 20; k++) {
      run(r, 50, 16.7);
      run(r, 2, 120);
    }
    expect(r.scale).toBe(2);
  });
  it('leaves a browser that only draws 30 a second alone', () => {
    const r = makeResolution(2, 0.8, (done) => done(16));
    run(r, 600, 33.3);
    expect(r.scale).toBe(2);
  });
  it('goes straight to a size the chip can manage, then back up once there is room, at a quiet moment', () => {
    let heavy = 12.5;
    const chip = () => heavy * r.scale ** 2;
    const r = makeResolution(2, 0.8, (done) => done(chip()));
    const sizes = new Set<number>();
    for (let i = 0; i < 300; i++) {
      run(r, 1, Math.max(16.7, chip()));
      sizes.add(r.scale);
    }
    expect(sizes.size).toBe(2);
    expect(r.scale).toBeCloseTo(0.98, 1);
    heavy = 2;
    run(r, 4000, 16.7);
    const before = r.scale;
    expect(r.settle(true)).toBe(true);
    expect(r.scale).toBeGreaterThan(before);
  });
});
