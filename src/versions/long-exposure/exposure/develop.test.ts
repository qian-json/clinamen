import { describe, expect, it } from 'vitest';
import { curveSpeedLimit, F, lastChance, makeCurve, mphToMps, stateAt, STRIDE } from '../../../core/sim';
import { drawFans, rowSize, timingFor } from './develop';
import { driveOf } from './facts';
import { tryAll } from './tries';
import { ordinaryOf, SMALL_GRID, type Scene } from './types';

const road = makeCurve({ radius: 80, angleDeg: 90, lead: 90, left: true, runout: 90 });
const take = (mph: number, grip: number) => {
  const scene: Scene = { road, from: 0, setup: { speed: mphToMps(mph), grip } }, drive = driveOf(scene);
  const chance = lastChance(road, drive, scene.setup), timing = timingFor(scene, { drive, chance }, SMALL_GRID);
  return { scene, drive, chance, timing, ...drawFans(scene, { drive, chance }, timing, SMALL_GRID, 0, SMALL_GRID.moments) };
};
const { moments, tries, points } = SMALL_GRID, size = rowSize(SMALL_GRID), people = ordinaryOf(tries);

describe('one photograph', () => {
  const photo = take(29, 0.12), { ordinary, perfect, timing: { edge } } = photo;

  it('has a white line from every moment up to the last chance, and none after it', () => {
    expect(photo.timing.moments[edge]).toBeCloseTo(photo.chance.t!, 1);
    expect(Math.min(...perfect.slice(0, edge + 1))).toBeGreaterThan(0);
    expect(Math.max(...perfect.slice(edge + 1), ...ordinary.slice(edge + 1))).toBe(0);
  });

  it('runs out of ordinary drivers first, and thins out to the last chance', () => {
    const quickest = ordinary.findLastIndex((n) => n > 0);
    expect(quickest).toBeLessThan(edge - 3);
    expect(ordinary[0]).toBeGreaterThan(people * 0.6);
    expect(perfect[edge]).toBeLessThan(perfect[0] / 3);
  });

  it('marks as many rows white as it counts', () => {
    for (let k = 0; k < moments; k++) {
      const white = Array.from({ length: tries }, (_, i) => photo.lines[(k * tries + i) * size + points * 4 + 1] === 0);
      expect(white.slice(0, people).filter(Boolean).length).toBe(ordinary[k]);
      expect(white.slice(people).filter(Boolean).length).toBe(perfect[k]);
    }
  });

  it('keeps time running forward along every line', () => {
    for (let row = 0; row < moments * tries; row++) {
      for (let i = 1; i < points; i++) expect(photo.lines[row * size + i * 4 + 2]).toBeGreaterThanOrEqual(photo.lines[row * size + (i - 1) * 4 + 2]);
    }
  });

  it('counts only drivers who act at that very moment', () => {
    const { scene, drive, chance, timing } = photo, idle = driveOf(scene);
    for (const k of [0, 6, 12, edge]) {
      const t = timing.moments[k], fan = tryAll(road, stateAt(drive, t / drive.dt), scene.setup, tries, chance.ways, true);
      fan.forEach((way, i) => {
        // An ordinary driver's foot needs a moment to get there, at most a second and a half.
        const after = i < people ? 1.9 : 0.5, at = Math.min(way.frames - 1, Math.round(after / way.dt)), nobody = stateAt(idle, (t + after) / idle.dt);
        const speed = way.data[at * STRIDE + F.u], steer = way.data[at * STRIDE + F.steer];
        expect(Math.abs(speed - nobody.u) + 20 * Math.abs(steer - nobody.steer), `try ${i} at ${t.toFixed(1)} s`).toBeGreaterThan(0.02);
      });
    }
  });
});

describe('photographs without an edge', () => {
  it('has no white lines when it is too late from the start', () => {
    const { timing, ordinary, perfect } = take(45, 0.1);
    expect(timing.edge).toBe(-1);
    expect(Math.max(...ordinary, ...perfect)).toBe(0);
  });

  it('has white lines from every moment when nothing goes wrong', () => {
    const { scene, chance, ordinary, perfect } = take(29, 0.8);
    expect(scene.setup.speed).toBeLessThan(curveSpeedLimit(80, 0.8));
    expect(chance.leavesAt).toBeNull();
    expect(Math.min(...ordinary, ...perfect)).toBeGreaterThan(0);
  });
});
