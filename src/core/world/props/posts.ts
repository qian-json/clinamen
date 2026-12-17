import { BufferAttribute, DynamicDrawUsage, Mesh, type ShaderMaterial } from 'three';
import { makeCarSize, type CarSize } from '../carSize';
import type { Moving } from '../effects/trace';
import { slideRoom, type Path } from '../ground/path';
import { finish, overdue, type Work } from '../pieces';
import type { Beside, Free } from './roadside';
import { Solid, type Finish } from './solid';

/**
 * Slim marker posts with a reflector. A car that slides into one lays it flat. Each remembers when, so
 * going back in time stands it up again.
 */
export interface Posts {
  mesh: Mesh;
  /** The car was here. Knocks over whatever it touches. */
  add(car: Moving): void;
  /** Forget knocks after a moment. */
  cutAfter(t: number): void;
}

const DARK: Finish = { color: '#2f2b29' };
/** A little to spare around the car, in metres. */
const NEAR = 0.04;
const NEVER = 1e9;

export const makePosts = (material: ShaderMaterial, path: Path, beside: Beside, free: Free, size: CarSize = makeCarSize()): Posts =>
  finish(postsInSteps(material, path, beside, free, size));

/** The same, a piece at a time. */
export function* postsInSteps(material: ShaderMaterial, path: Path, beside: Beside, free: Free, size: CarSize = makeCarSize()): Work<Posts> {
  const solid = new Solid();
  const spots: { x: number; y: number; h: number; t: number }[] = [];
  for (let s = -180; s < path.length + 180;) {
    if (overdue()) yield;
    for (const side of [-1, 1]) {
      const p = beside(s, side, 2.5);
      if (!free(s, p.x, p.y, 7)) continue;
      solid.at(p.x, p.y, p.h, p.turn + Math.sin(s * 1.7 + side) * 0.03, p.sinks);
      solid.box(0, 0, 0.42, 0.035, 0.1, 1.04, DARK);
      solid.box(0, 0, 0.97, 0.05, 0.12, 0.07, { color: '#e9eef2' });
      solid.box(-0.02, 0, 0.8, 0.02, 0.085, 0.16, { color: side < 0 !== path.leftHand ? '#fff4dc' : '#ffb545', reflector: 1, snow: 0 });
      spots.push({ x: p.x, y: p.y, h: p.h, t: NEVER });
    }
    // Closer together in bends.
    s += slideRoom(path, s, -1) || slideRoom(path, s, 1) ? 16 : 34;
  }
  yield;
  const geometry = solid.build();
  const each = geometry.getAttribute('position').count / Math.max(1, spots.length);
  const foot = new BufferAttribute(new Float32Array(spots.length * each * 3), 3);
  const hit = new BufferAttribute(new Float32Array(spots.length * each * 3), 3).setUsage(DynamicDrawUsage);
  const fill = (to: BufferAttribute, post: number, a: number, b: number, c: number) => {
    for (let v = post * each; v < (post + 1) * each; v++) to.setXYZ(v, a, b, c);
    to.needsUpdate = true;
  };
  spots.forEach((p, i) => {
    fill(foot, i, p.x, p.h, -p.y);
    fill(hit, i, NEVER, 0, 0);
  });
  geometry.setAttribute('foot', foot);
  geometry.setAttribute('hit', hit);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;

  return {
    mesh,
    add(car) {
      const c = Math.cos(car.psi), q = Math.sin(car.psi);
      spots.forEach((p, i) => {
        const dx = p.x - car.x, dy = p.y - car.y, ahead = dx * c + dy * q, left = dy * c - dx * q;
        if (p.t < NEVER || ahead > size.nose + NEAR || ahead < size.tail - NEAR || Math.abs(left) > size.width / 2 + NEAR) return;
        // It falls the way this part of the car is going.
        const u = car.u - car.r * left, v = car.v + car.r * ahead;
        p.t = car.t;
        fill(hit, i, car.t, c * u - q * v, -(q * u + c * v) || 0.01);
      });
    },
    cutAfter(t) {
      spots.forEach((p, i) => {
        if (p.t === NEVER || p.t <= t) return;
        p.t = NEVER;
        fill(hit, i, NEVER, 0, 0);
      });
    },
  };
}
