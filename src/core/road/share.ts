/**
 * Share links: a curve and how it's driven, packed into a short piece of text.
 *
 * A link holds the shape of the road and its hills, its name, where it is, a speed and a grip, so whoever opens it gets the
 * same answer. Put it after a # in the address: browsers keep that part to themselves, so no server ever sees it.
 */
import type { Point } from './geo';
import { GRAIN, HEIGHT_GRAIN, lengthOf, type RealCurve } from './realCurve';
import { turn } from './smooth';

export interface Shared {
  /** The id of a built-in curve, or a whole curve someone picked. */
  road: string | RealCurve;
  /** m/s. */
  speed: number;
  grip: number;
}

const VERSION = 1;
const HAS_ID = 1;
const HAS_HEIGHTS = 8;
const CURVES_LEFT = 16;
const LEFT_HAND = 32;
const HAS_PLACE = 64;
/** Hills are so even that most steps are nothing. Then a zero is followed by how many more there are, which saves a third of a link. */
const COUNTS_ZEROS = 128;
const KNOWN = HAS_ID | HAS_HEIGHTS | CURVES_LEFT | LEFT_HAND | HAS_PLACE | COUNTS_ZEROS;
/** Places are stored in millionths of a degree, about 10 cm. */
const DEGREE = 1e6;

const LONGEST_NAME = 48;
const MOST_POINTS = 400;
const LONGEST_CODE = 4000;
/**
 * What a real picked road can look like, with room to spare: metres, and metres between points. On the inside of a hairpin
 * the points come close together and the road turns a long way at each, up to so many radians. Past `SHARP` it never turns
 * sharply back at the next one.
 */
const LONGEST_ROAD = 2500;
const [CLOSEST_GAP, WIDEST_GAP] = [0.3, 12];
const SMALLEST_RADIUS = 0.5;
const [SHARP, SHARPEST] = [1, 2.2];

/** Keeps names short and plain: no line breaks, hidden characters or text that runs backwards. */
export function tidyName(text: string, longest = LONGEST_NAME): string {
  const clean = text.normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(clean).slice(0, longest).join('').trim();
}

class Writer {
  private readonly bytes: number[] = [];
  whole(n: number): void {
    let rest = Math.max(0, Math.round(n));
    while (rest > 127) {
      this.bytes.push((rest % 128) + 128);
      rest = Math.floor(rest / 128);
    }
    this.bytes.push(rest);
  }
  signed(n: number): void {
    const r = Math.round(n);
    this.whole(r < 0 ? -2 * r - 1 : 2 * r);
  }
  text(value: string): void {
    const utf8 = new TextEncoder().encode(value);
    this.whole(utf8.length);
    this.bytes.push(...utf8);
  }
  /** Adds two check bytes and turns it all into letters that are safe in a link. */
  finish(): string {
    const check = checksum(this.bytes);
    const all = [...this.bytes, check >> 8, check & 255];
    return btoa(String.fromCharCode(...all)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
}

/** Thrown inside this file only. People get `null` for a bad link. */
class BadLink extends Error {}

class Reader {
  private at = 0;
  constructor(private readonly bytes: Uint8Array) {}
  whole(most = 1e9): number {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      if (this.at >= this.bytes.length || scale > 2 ** 35) throw new BadLink();
      const byte = this.bytes[this.at++];
      value += (byte & 127) * scale;
      if (byte < 128) break;
    }
    if (value > most) throw new BadLink();
    return value;
  }
  signed(most = 1e9): number {
    const n = this.whole(most * 2);
    return n % 2 ? -(n + 1) / 2 : n / 2;
  }
  text(longest: number): string {
    const size = this.whole(longest * 4);
    if (this.at + size > this.bytes.length) throw new BadLink();
    const utf8 = this.bytes.subarray(this.at, (this.at += size));
    return tidyName(new TextDecoder('utf-8', { fatal: true }).decode(utf8), longest);
  }
  done(): boolean {
    return this.at === this.bytes.length;
  }
}

/** Catches links that lost a piece or got a letter changed on the way. */
function checksum(bytes: ArrayLike<number>): number {
  let [a, b] = [1, 0];
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]) % 251;
    b = (b + a) % 251;
  }
  return b * 256 + a;
}

/** Straight roads change direction slowly, so storing the change of the change keeps numbers tiny. */
function writeSteps(out: Writer, values: readonly number[], grain: number, counted = false): void {
  let [last, step] = [0, 0];
  const changes = values.map((value) => {
    const now = Math.round(value / grain);
    const change = now - last - step;
    [last, step] = [now, now - last];
    return change;
  });
  for (let i = 0; i < changes.length; i++) {
    out.signed(changes[i]);
    if (!counted || changes[i]) continue;
    const first = i;
    while (changes[i + 1] === 0) i++;
    out.whole(i - first);
  }
}

function readSteps(from: Reader, count: number, grain: number, counted = false): number[] {
  let [last, step, zeros] = [0, 0, 0];
  return Array.from({ length: count }, () => {
    if (zeros) zeros--;
    else {
      const change = from.signed(5000);
      if (counted && !change) zeros = from.whole(count);
      step += change;
    }
    last += step;
    return last * grain;
  });
}

function writeCurve(out: Writer, curve: RealCurve, name: string, counted = false): void {
  out.text(tidyName(name));
  for (const value of [curve.start * 10, curve.end * 10, curve.radius * 10, curve.angle, (curve.speedLimit ?? 0) * 100]) out.whole(value);
  out.whole(curve.points.length);
  writeSteps(out, curve.points.slice(1).map((p) => p.x), GRAIN);
  writeSteps(out, curve.points.slice(1).map((p) => p.y), GRAIN);
  if (curve.heights) writeSteps(out, curve.heights.slice(1), HEIGHT_GRAIN, counted);
  if (curve.at) {
    out.signed(curve.at.lat * DEGREE);
    out.signed(curve.at.lon * DEGREE);
  }
}

/** True when the points really hold the curve the numbers describe. A link is easy to make up. */
function isHonest({ points, start, end, radius, angle, left }: RealCurve): boolean {
  if (radius < SMALLEST_RADIUS || start >= end || end > lengthOf(points) + 1 || lengthOf(points) > LONGEST_ROAD) return false;
  let along = 0;
  let turned = 0;
  let heading: Point | null = null;
  let before = 0;
  for (let i = 1; i < points.length; i++) {
    const step = { x: points[i].x - points[i - 1].x, y: points[i].y - points[i - 1].y };
    const gap = Math.hypot(step.x, step.y);
    if (gap < CLOSEST_GAP || gap > WIDEST_GAP) return false;
    const bend = heading ? turn(heading.x, heading.y, step.x, step.y) : 0;
    if (Math.abs(bend) > SHARPEST || (bend * before < 0 && Math.min(Math.abs(bend), Math.abs(before)) > SHARP / 2 && Math.max(Math.abs(bend), Math.abs(before)) > SHARP)) return false;
    before = bend;
    // The bend at a point belongs to half the gap on either side, so allow that much at the ends.
    if (along >= start - gap / 2 && along <= end + gap / 2) turned += bend;
    heading = step;
    along += gap;
  }
  const stated = (angle * Math.PI) / 180;
  const actual = left ? turned : -turned;
  const even = (end - start) / stated;
  return Math.abs(actual - stated) < 0.2 + 0.25 * stated && radius > even * 0.15 && radius < even * 1.5 + 5;
}

function readCurve(from: Reader, flags: number): RealCurve {
  const name = from.text(LONGEST_NAME) || 'Unnamed road';
  const [start, end, radius] = [from.whole(50000) / 10, from.whole(50000) / 10, from.whole(30000) / 10];
  const angle = from.whole(720);
  const speedLimit = from.whole(6000) / 100;
  const count = from.whole(MOST_POINTS);
  if (count < 5) throw new BadLink();
  const xs = [0, ...readSteps(from, count - 1, GRAIN)];
  const ys = [0, ...readSteps(from, count - 1, GRAIN)];
  const points = xs.map((x, i) => ({ x, y: ys[i] }));
  const curve: RealCurve = { name, place: '', points, start, end, radius, angle, left: !!(flags & CURVES_LEFT) };
  if (!isHonest(curve)) throw new BadLink();
  if (speedLimit) curve.speedLimit = speedLimit;
  if (flags & LEFT_HAND) curve.leftHand = true;
  if (flags & HAS_HEIGHTS) {
    curve.heights = [0, ...readSteps(from, count - 1, HEIGHT_GRAIN, !!(flags & COUNTS_ZEROS))];
    if (curve.heights.some((z) => Math.abs(z) > 2000)) throw new BadLink();
  }
  if (flags & HAS_PLACE) curve.at = { lat: from.signed(85 * DEGREE) / DEGREE, lon: from.signed(180 * DEGREE) / DEGREE };
  return curve;
}

/** Packs a curve alone, without its place. This is how the built-in curves are stored. */
export function packCurve({ at: _, ...curve }: RealCurve): string {
  const out = new Writer();
  out.whole(VERSION);
  out.whole(flagsFor(curve));
  writeCurve(out, curve, curve.name);
  return out.finish();
}

const flagsFor = (curve: RealCurve) => (curve.heights ? HAS_HEIGHTS : 0) | (curve.left ? CURVES_LEFT : 0) | (curve.leftHand ? LEFT_HAND : 0) | (curve.at ? HAS_PLACE : 0);

function open(code: string): Reader {
  const clean = code.trim();
  if (!clean || clean.length > LONGEST_CODE || !/^[\w-]+$/.test(clean)) throw new BadLink();
  const bytes = Uint8Array.from(atob(clean.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const body = bytes.subarray(0, -2);
  if (bytes.length < 4 || checksum(body) !== bytes[bytes.length - 2] * 256 + bytes[bytes.length - 1]) throw new BadLink();
  const reader = new Reader(body);
  if (reader.whole() !== VERSION) throw new BadLink();
  return reader;
}

/** Anything wrong with the text means `null`, never an exception and never half a road. */
function orNull<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

export const unpackCurve = (code: string): RealCurve | null =>
  orNull(() => {
    const from = open(code);
    const curve = readCurve(from, from.whole(255));
    return from.done() ? curve : null;
  });

/** Packs it all into letters, numbers, - and _. About 250 to 400 characters for a picked road. */
export function encodeShare({ road, speed, grip }: Shared): string {
  const out = new Writer();
  out.whole(VERSION);
  out.whole(typeof road === 'string' ? HAS_ID : flagsFor(road) | COUNTS_ZEROS);
  out.whole(speed * 100);
  out.whole(grip * 1000);
  if (typeof road === 'string') out.text(road);
  else writeCurve(out, road, road.name, true);
  return out.finish();
}

/** Reads it back. Returns null when the link is damaged, made up, or from another version. */
export const decodeShare = (code: string): Shared | null =>
  orNull(() => {
    const from = open(code);
    const flags = from.whole(255);
    if (flags & ~KNOWN) return null;
    const speed = from.whole(7000) / 100;
    const grip = from.whole(1500) / 1000;
    if (speed < 1 || grip < 0.02) return null;
    const road = flags & HAS_ID ? from.text(LONGEST_NAME) : readCurve(from, flags);
    if (!road || !from.done()) return null;
    return { road, speed, grip };
  });
