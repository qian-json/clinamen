/**
 * Which of the five roads is on the block. A turn of the dial sends the new one across the land like weather:
 * a soft edge runs from where you drive in to the far corner, and everything it passes changes.
 */
import { Vector2, Vector3, type IUniform } from 'three';
import type { SurfaceId } from '../../../core/sim';
import { order } from '../paint';
import type { Block } from './view';

/** Seconds to cross the block, and how many units wide the soft edge is on either side. */
const SECONDS = 0.95;
const SOFT = 5;
const RIPPLE = 2.4;

export interface Season {
  uniforms: Record<string, IUniform>;
  /** What's on most of the block, and what's coming, as places on the dial. */
  readonly from: number;
  readonly to: number;
  /** How far the change has come, 0 to 1. */
  readonly part: number;
  fit(block: Block, left: boolean): void;
  set(id: SurfaceId, jump: boolean): void;
  /** True while something is still changing. */
  step(seconds: number): boolean;
  /** Share of the new road at a spot on the block, 0 to 1. */
  at(x: number, y: number): number;
  /** Is there snow on the ground there? From 0 to 1. */
  snowy(x: number, y: number): number;
}

export function makeSeason(): Season {
  const uChange = { value: new Vector3(0, 0, 1e3) };
  const uWay = { value: new Vector2(1, 0) };
  let reach = 70;
  let part = 1;
  let next: number | null = null;
  const change = uChange.value;

  const place = () => void (change.z = part >= 1 ? 1e3 : -reach - SOFT - RIPPLE + part * 2 * (reach + SOFT + RIPPLE));
  function start(to: number): void {
    change.x = change.y;
    change.y = to;
    part = 0;
    next = null;
    place();
  }

  const season: Season = {
    uniforms: { uChange, uWay },
    get from() {
      return change.x;
    },
    get to() {
      return change.y;
    },
    get part() {
      return part;
    },
    fit({ shape, width, depth }, left) {
      const side = left ? 1 : -1;
      uWay.value.set(shape === 'tall' ? side * -0.44 : side * 0.9, shape === 'tall' ? 0.9 : 0.44);
      reach = (Math.abs(uWay.value.x) * width + uWay.value.y * depth) / 2;
      place();
    },
    set(id, jump) {
      const to = order(id);
      if (jump) {
        change.set(to, to, 1e3);
        [part, next] = [1, null];
      } else if (part >= 1) {
        if (to !== change.y) start(to);
      } else next = to === change.y ? null : to;
    },
    step(seconds) {
      if (part >= 1) return false;
      // With another one waiting, this one hurries off the block.
      part = Math.min(1, part + (seconds / SECONDS) * (next === null ? 1 : 3));
      place();
      if (part >= 1 && next !== null) start(next);
      return true;
    },
    at(x, y) {
      const along = x * uWay.value.x + y * uWay.value.y + RIPPLE * Math.sin(x * 0.21 - y * 0.34);
      const t = Math.min(1, Math.max(0, (change.z - along + SOFT) / (2 * SOFT)));
      return t * t * (3 - 2 * t);
    },
    snowy(x, y) {
      const [a, b] = [change.x >= 3 ? 1 : 0, change.y >= 3 ? 1 : 0];
      return a === b ? a : a + (b - a) * season.at(x, y);
    },
  };
  return season;
}

export const SEASON_GLSL = /* glsl */ `
uniform vec3 uChange;
uniform vec2 uWay;
/** Share of the new road at a spot on the block. 'rough' pushes the edge about, so it isn't a ruler line. */
float changeAt(vec2 p, float rough) {
  float along = dot(p, uWay) + ${RIPPLE} * sin(p.x * 0.21 - p.y * 0.34) + rough;
  return smoothstep(-${SOFT.toFixed(1)}, ${SOFT.toFixed(1)}, uChange.z - along);
}
/** One number out of five, picked by what's on the block at that spot. */
float isSnowy(float id) { return step(2.5, id); }
float snowyAt(vec2 p) { return mix(isSnowy(uChange.x), isSnowy(uChange.y), changeAt(p, 0.0)); }`;
