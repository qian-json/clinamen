import { BufferAttribute, BufferGeometry, Mesh } from 'three';
import { F, STRIDE, type Drive } from '../../../core/sim';
import { inkIndex, type Ink } from './inks';
import { dice } from './line';
import type { Shade } from './shade';
import { makeStakes, type Stake } from './stakes';

interface Strip {
  drive: Drive; lit: Ink; width: number; lift: number; sides: number[]; from?: number; to?: number;
  /** Counts time from 0 to 1 over the whole strip, from `start` on, instead of going by the drive's own clock. */
  shot?: { start: number; takes: number };
}
/** Flat ribbons along drives. Every corner knows its moment, so they can grow and shrink without being rebuilt. */
function ribbons(strips: Strip[]): BufferGeometry {
  const at: number[] = [], when: number[] = [], ink: number[] = [], index: number[] = [];
  for (const { drive, lit, width, lift, sides, from = 0, to = drive.frames, shot } of strips) {
    const { data, dt } = drive, every = Math.max(1, Math.round(0.06 / dt));
    for (const side of sides) {
      let started = false;
      for (let f = from; f < to; f += every) {
        const k = f * STRIDE, psi = data[k + F.psi];
        // Across the way the car is moving, from the place of one wheel, or the middle of the car.
        const u = data[k + F.u], v = data[k + F.v], go = psi + (Math.hypot(u, v) > 0.5 ? Math.atan2(v, u) : 0);
        const back = side ? -1.5 : 0;
        const x = data[k + F.x] + Math.cos(psi) * back - Math.sin(psi) * side, y = data[k + F.y] + Math.sin(psi) * back + Math.cos(psi) * side;
        const nx = (-Math.sin(go) * width) / 2, ny = (Math.cos(go) * width) / 2, i = at.length / 3, t = shot ? shot.start + (shot.takes * (f - from)) / (to - from) : f * dt;
        at.push(x + nx, lift, -(y + ny), x - nx, lift, -(y - ny));
        when.push(t, t);
        ink.push(inkIndex(lit), inkIndex(lit));
        if (started) index.push(i - 2, i - 1, i, i, i - 1, i + 1);
        started = true;
      }
    }
  }
  return new BufferGeometry()
    .setAttribute('position', new BufferAttribute(new Float32Array(at), 3))
    .setAttribute('aWhen', new BufferAttribute(new Float32Array(when), 1))
    .setAttribute('aInk', new BufferAttribute(new Float32Array(ink), 1))
    .setIndex(index);
}

function makeRibbons(shade: Shade, order: number) {
  const own = { uSince: { value: 0 }, uUntil: { value: 1e6 } };
  const material = shade.material({
    own,
    options: { side: 2, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 },
    vertex: /* glsl */ `
      attribute float aWhen, aInk;
      varying vec3 vAt;
      varying float vWhen;
      flat varying int vInk;
      void main() { vAt = position; vWhen = aWhen; vInk = int(aInk + 0.5); gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragment: /* glsl */ `
      varying vec3 vAt;
      varying float vWhen;
      flat varying int vInk;
      uniform float uSince, uUntil;
      void main() {
        if (vWhen < uSince || vWhen > uUntil) discard;
        gl_FragColor = vec4(printed(vInk, vInk, 1.0, vAt), 1.0);
      }`,
  });
  const mesh = new Mesh(new BufferGeometry(), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  mesh.visible = false;
  return {
    mesh,
    show(strips: Strip[]) {
      mesh.geometry.dispose();
      mesh.visible = strips.length > 0;
      if (mesh.visible) mesh.geometry = ribbons(strips);
    },
    /** Shows the part between two moments. */
    until(t: number, since = 0) {
      own.uUntil.value = t;
      own.uSince.value = since;
    },
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}

/** Tyre marks behind the car, for the moment on show. */
export function makeTracks(shade: Shade) {
  const strips = makeRibbons(shade, 1);
  return {
    ...strips,
    set(drive: Drive | null, ink: Ink) {
      strips.show(drive ? [{ drive, lit: ink, width: 0.2, lift: 0.03, sides: [-0.79, 0.79] }] : []);
    },
  };
}

/** At most this many failed tries are drawn. */
const LINES = 56;
/** Lines begin in front of the bumper, this far ahead of the middle of the car, and cross the edge of the lane here. */
const BUMPER = 3, EDGE = 1.75;
/** Seconds each line runs on after that, into the snow. */
const BEYOND = 2.4;

/**
 * What could still have happened, shot out from the car one try after another: a thin line for each one that failed,
 * with a stake where it left the lane, and a thick one for each way out.
 */
export function makeFan(shade: Shade) {
  const lines = makeRibbons(shade, 3), stakes = makeStakes(shade);
  return {
    meshes: [lines.mesh, stakes.mesh],
    set(drives: Drive[]) {
      const roll = dice(9), lost = drives.filter((d) => !d.saved).slice(0, LINES).map((d) => ({ d, at: roll() })).sort((a, b) => a.at - b.at), saved = drives.filter((d) => d.saved);
      const strips: Strip[] = [], feet: Stake[] = [];
      lost.forEach(({ d }, k) => {
        const from = framePast(d, BUMPER), edge = exitFrame(d), end = Math.min(d.frames, edge + Math.round(BEYOND / d.dt)), start = (k / lost.length) * 0.8, crosses = start + (0.2 * (edge - from)) / (end - from);
        if (edge - from < 4) return;
        const line = { drive: d, width: 0.12, lift: 0.06, sides: [0] };
        strips.push({ ...line, lit: 'tries', from, to: edge, shot: { start, takes: crosses - start } }, { ...line, lit: 'dark', from: edge - 1, to: end, shot: { start: crosses, takes: start + 0.2 - crosses } });
        const c = (edge - 1) * STRIDE;
feet.push({ x: d.data[c + F.x], y: d.data[c + F.y], psi: d.data[c + F.psi], when: crosses });
      });
      for (const drive of saved) {
        const part = { drive, sides: [0], from: framePast(drive, BUMPER), to: Math.min(drive.frames, Math.round(9 / drive.dt)), shot: { start: 0.45, takes: 0.55 } };
        strips.push({ ...part, lit: 'dark', width: 0.62, lift: 0.12 }, { ...part, lit: 'hands', width: 0.4, lift: 0.14 });
      }
      lines.show(strips);
      stakes.set(feet);
      this.shot(0);
    },
    /** How far the shooting has come, 0 to 1. */
    shot(k: number) {
      lines.until(k);
      stakes.until(k);
    },
    /** Takes the lines away again in the same order, 0 to 1. The stakes stay. */
    fade(k: number) { lines.until(1, k * 1.01); },
    clear() {
      lines.show([]);
      stakes.set([]);
    },
    dispose() {
      lines.dispose();
      stakes.dispose();
    },
  };
}

/** The first frame in which a drive has gone this far. */
function framePast({ data, frames }: Drive, metres: number): number {
  for (let f = 0; f < frames; f++) if (Math.hypot(data[f * STRIDE + F.x] - data[F.x], data[f * STRIDE + F.y] - data[F.y]) > metres) return f;
  return frames - 1;
}
/** One past the frame in which the middle of the car crosses the edge of its lane, or a little after a corner did. */
function exitFrame({ data, frames, dt, leftLaneAt }: Drive): number {
  const first = Math.round((leftLaneAt ?? 0) / dt), most = Math.min(frames, first + Math.round(1.2 / dt));
  for (let f = first; f < most; f++) if (Math.abs(data[f * STRIDE + F.n]) > EDGE) return f + 1;
  return most;
}
