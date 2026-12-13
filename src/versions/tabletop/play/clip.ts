/** Small jobs on recorded drives: reading between frames, joining two, and finding the part that's on the model. */
import { F, STRIDE, type CarState, type Drive } from '../../../core/sim';
import { onBlock, onPieces, type Block } from '../model/place';

/** The car at any moment of a drive, between frames too. */
export function poseAt(drive: Drive, frame: number): CarState {
  const at = Math.max(0, Math.min(drive.frames - 1, frame));
  const a = Math.floor(at);
  const b = Math.min(drive.frames - 1, a + 1);
  const t = at - a;
  const read = (j: number): number => drive.data[a * STRIDE + j] + (drive.data[b * STRIDE + j] - drive.data[a * STRIDE + j]) * t;
  return {
    t: at * drive.dt, x: read(F.x), y: read(F.y), psi: read(F.psi), u: read(F.u), v: read(F.v), r: read(F.r),
    steer: read(F.steer), brake: read(F.brake), gas: read(F.gas), s: read(F.s), n: read(F.n),
  };
}

/** One drive up to a frame, then another from there on. The two can have different times between frames. */
export function join(before: Drive, frame: number, after: Drive): { drive: Drive; from: number } {
  const step = Math.max(1, Math.round(after.dt / before.dt));
  const first = frame % step;
  const keep = Math.floor(frame / step);
  const data = new Float32Array((keep + after.frames) * STRIDE);
  for (let i = 0; i < keep; i++) data.set(before.data.subarray((first + i * step) * STRIDE, (first + i * step + 1) * STRIDE), i * STRIDE);
  data.set(after.data.subarray(0, after.frames * STRIDE), keep * STRIDE);
  return { drive: { ...after, frames: keep + after.frames, data }, from: keep };
}

/** First and last frames with the car on the block or on the extra road. */
export function framesOn(block: Block, pieces: number, drive: Drive, margin: number): [number, number] {
  const on = (f: number) => {
    const at = (j: number) => drive.data[f * STRIDE + j];
    return onBlock(block, at(F.x), at(F.y), margin) || onPieces(block, pieces, at(F.s), at(F.n), margin);
  };
  let first = 0;
  while (first < drive.frames - 1 && !on(first)) first++;
  let last = first;
  while (last < drive.frames - 1 && on(last + 1)) last++;
  return [first, last];
}

/** The frame whose car is nearest to a spot. */
export function nearestFrame(drive: Drive, [first, last]: [number, number], x: number, y: number): number {
  let [best, nearest] = [first, Infinity];
  for (let f = first; f <= last; f++) {
    const d = (drive.data[f * STRIDE + F.x] - x) ** 2 + (drive.data[f * STRIDE + F.y] - y) ** 2;
    if (d < nearest) [best, nearest] = [f, d];
  }
  return best;
}

/** The moment, between frames too, when the car was this far along the road. Late in the drive wins. */
export function frameAlong(drive: Drive, s: number): number {
  const at = (f: number) => drive.data[f * STRIDE + F.s];
  let f = Math.min(drive.frames - 1, Math.round((drive.leftLaneAt ?? 0) / drive.dt));
  while (f > 0 && at(f) > s) f--;
  const gap = f < drive.frames - 1 ? at(f + 1) - at(f) : 0;
  return f + (gap > 0 ? Math.min(1, Math.max(0, (s - at(f)) / gap)) : 0);
}
