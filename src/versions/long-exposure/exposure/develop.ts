/** Turns drives into lines of light. Runs in the worker. */
import { driveSeconds, F, STRIDE, stateAt, type Drive } from '../../../core/sim';
import { passed, personBrakes } from './facts';
import { tryAll } from './tries';
import { ordinaryOf, type Fans, type Grid, type Scene, type Story, type Timing } from './types';

/** Share of the moments that come before the last chance. The thinning is the story, so most of the light goes there. */
const BEFORE = 0.64;
/** The shutter stays open this long after the car has left the road, so the lines that make it get round the curve. */
const LINGER = 7.5;
const LONGEST = 34;

export function timingFor(scene: Scene, { drive, chance }: Story, { moments: count }: Grid): Timing {
  const end = chance.leavesAt ?? Math.min(driveSeconds(drive), chance.curveAt + 4);
  // With no crash there's no edge, so the moments are spread evenly and every one has a way through.
  const split = chance.leavesAt === null ? count - 1 : Math.round(BEFORE * (count - 1));
  const pivot = chance.leavesAt === null ? end : (chance.t ?? 0);
  const moments = new Float32Array(count);
  for (let k = 0; k < count; k++) {
    const at = k <= split ? (pivot * k) / split : pivot + ((end - pivot) * (k - split)) / (count - 1 - split);
    moments[k] = Math.round(at / drive.dt) * drive.dt;
  }
  const person = chance.leavesAt === null ? end : passed(drive, scene.road.curve.start - personBrakes(scene));
  return { moments, person, edge: chance.leavesAt !== null && chance.t === null ? -1 : split, end, shutter: Math.min(LONGEST, end + LINGER) };
}

/** Numbers per row of the picture. */
export const rowSize = ({ points }: Grid): number => (points + 1) * 4;

/** Every try from moments `first` to `last`, as rows of points. */
export function drawFans(scene: Scene, { drive, chance }: Story, timing: Timing, grid: Grid, first: number, last: number): Fans {
  const { road, setup } = scene, { tries, points, moments } = grid, size = rowSize(grid), people = ordinaryOf(tries), edge = chance.leavesAt === null ? moments : timing.edge;
  const lines = new Float32Array((last - first) * tries * size), ordinary = new Uint8Array(last - first), perfect = new Uint8Array(last - first);
  for (let k = first; k < last; k++) {
    const began = timing.moments[k];
    const fan = tryAll(road, stateAt(drive, began / drive.dt), setup, tries, chance.ways, k <= edge);
    // Crowded moments get less light each, so the picture is as bright where they're packed as where they aren't.
    const gap = ((timing.moments[Math.min(k + 1, moments - 1)] - timing.moments[Math.max(k - 1, 0)]) / 2) * (moments / timing.end);
    ordinary[k - first] = fan.slice(0, people).filter((way) => way.saved).length;
    perfect[k - first] = fan.slice(people).filter((way) => way.saved).length;
    const open = (k + 1 < moments ? timing.moments[k + 1] : timing.end) - began;
    fan.forEach((way, i) => {
      // Opened up like a fan of cards: each try is drawn from a little later on its way than the one before. So every
      // line has a height of its own, and the sheet is as dense as there are ways. The last fan stays shut, because
      // its one line marks the edge.
      const late = k === timing.edge ? 0 : open * ((i * 0.618034) % 1);
      trace(way, began, late, timing.shutter, points, lines, ((k - first) * tries + i) * size);
      const share = i < people ? ordinary[k - first] / people : perfect[k - first] / (tries - people);
      lines.set([Math.min(2.5, gap), way.saved ? 0 : 1, began + late, share], ((k - first) * tries + i) * size + points * 4);
    });
  }
  return { lines, ordinary, perfect };
}

function trace(way: Drive, began: number, late: number, shutter: number, points: number, out: Float32Array, at: number): void {
  const { data, dt, frames } = way;
  const seconds = Math.min(driveSeconds(way), shutter - began);
  const left = way.leftLaneAt ?? Infinity;
  for (let i = 0; i < points; i++) {
    const t = late + ((seconds - late) * i) / (points - 1), f = Math.min(t / dt, frames - 1), a = Math.floor(f), b = Math.min(a + 1, frames - 1), mix = f - a;
    for (const [n, field] of [F.x, F.y].entries()) {
      const from = data[a * STRIDE + field];
      out[at + i * 4 + n] = from + (data[b * STRIDE + field] - from) * mix;
    }
    out[at + i * 4 + 2] = began + t;
    out[at + i * 4 + 3] = Math.min(1, Math.max(0, t - left) / 0.5);
  }
}
