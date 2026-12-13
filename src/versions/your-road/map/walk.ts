/** Gliding along a whole road at a bird's height, quick on the straights and slower where there's a sign to read. */
import { toUnits, type LatLon, type Point } from '../../../core/road/geo';
import type { Meeting } from '../route/wholeRoad';
import type { WinterMap } from './winterMap';

/** How the bird flies: metres up the line of sight, degrees of tilt, and how far ahead it looks, in metres. */
const HIGH = 3300;
const TILT = 61;
const [NEAR, FAR] = [350, 1500];
/** Metres a second beside a sign, and on an empty road. */
const [SLOW, FAST] = [130, 420];

export interface WalkOptions {
  /** The road in driving order, evenly spaced, and its length in metres. */
  line: readonly LatLon[];
  length: number;
  /** The curves that don't hold, as they are right now: the speed slider still works on the way. */
  traps(): readonly Meeting[];
  /** The next curve with a sign changed. */
  onReach(next: Meeting | null): void;
  onEnd(): void;
}

/** Returns what to hand to `map.steer`. */
export function walkAlong(map: WinterMap, { line, length, traps, onReach, onEnd }: WalkOptions): (dt: number) => boolean {
  const spots: Point[] = line.map(toUnits);
  const step = length / (spots.length - 1);
  const spot = (s: number) => spots[Math.max(0, Math.min(spots.length - 1, Math.round(s / step)))];
  let { bearing } = map.eye.pose;
  let reached: Meeting | null = null;
  let at = 0;
  let pace = 0;

  return (dt) => {
    const toSign = reached ? Math.max(0, reached.curve.start - at) : Infinity;
    pace += (Math.min(FAST, SLOW + toSign * 0.45) - pace) * (1 - Math.exp(-dt * 1.6));
    at = Math.min(length, at + pace * dt);

    const [here, ahead] = [spot(at + NEAR), spot(at + FAR)];
    const { pose, unit } = map.eye;
    const soft = 1 - Math.exp(-dt * 0.7);
    const near = 1 - Math.exp(-dt * 2.2);
    const want = (Math.atan2(ahead.x - here.x, here.y - ahead.y) * 180) / Math.PI;
    if (at < length) bearing += ((((want - bearing) % 360) + 540) % 360 - 180) * soft;
    // The list covers part of the page, so look a little past it to keep the road in the open part.
    const turned = (bearing * Math.PI) / 180;
    const [aside, back] = innerWidth < 760 ? [0, 0.34] : [0.1, 0.05];
    const dx = (Math.cos(turned) * aside - Math.sin(turned) * back) * pose.distance;
    const dy = (Math.sin(turned) * aside + Math.cos(turned) * back) * pose.distance;
    map.eye.pose = {
      ...pose, bearing,
      x: pose.x + (here.x + dx / unit - pose.x) * near,
      y: pose.y + (here.y + dy / unit - pose.y) * near,
      tilt: pose.tilt + (TILT - pose.tilt) * soft,
      distance: pose.distance * (HIGH / pose.distance) ** soft,
    };

    const next = traps().find((trap) => trap.curve.end > at) ?? null;
    if (next?.curve !== reached?.curve) onReach(next);
    reached = next;
    if (at < length) return true;
    onEnd();
    return false;
  };
}
