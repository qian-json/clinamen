/**
 * How fast time runs on the way to a curve. On ice the sign can stand 20 seconds before it, and nobody wants to look at a
 * straight road that long. So far from the curve time runs faster, and it's back to normal well before anything happens.
 */

/** Longest the way from the sign to the curve should feel, in seconds. A shorter one is left alone. */
const LONGEST = 6;
/** The last seconds before the curve are always real, even if that makes the longest ways a little longer. */
const SHORTEST = 1.6;
const FASTEST = 6;
/** A crawling car may go by faster, as long as it looks like no more than this, in m/s. */
const LOOKS = 60, CRAWLING = 12;

/** How long the way takes when time runs `left / calm` times as fast, with `left` seconds still to go. */
export function felt(way: number, calm: number): number {
  if (way <= calm) return way;
  const fast = Math.max(0, way / FASTEST - calm), slowing = Math.min(way, FASTEST * calm);
  return fast + calm * (1 + Math.log(slowing / calm));
}

/** From how many seconds before the curve everything runs at its real speed, for a way this long. */
export function calmFor(way: number): number {
  if (way <= LONGEST) return LONGEST;
  let [low, high] = [SHORTEST, LONGEST];
  for (let i = 0; i < 24; i++) {
    const middle = (low + high) / 2;
    if (felt(way, middle) > LONGEST) high = middle;
    else low = middle;
  }
  return low;
}

export const rateAt = (left: number, calm: number, speed: number): number =>
  Math.max(1, Math.min(Math.max(FASTEST, Math.min(CRAWLING, LOOKS / Math.max(1, speed))), left / calm));

/** Nothing can go wrong any more on the way there, so it may look this fast, in m/s, and only the last of it is real. */
const ROLLING = { looks: 95, fastest: 14, real: 1.1 } as const;

/** How fast time runs for a car that has slowed down enough and only has to get to the curve, `left` seconds away. */
export const crawlAt = (left: number, speed: number): number =>
  Math.max(1, Math.min(ROLLING.fastest, ROLLING.looks / Math.max(1, speed), left / ROLLING.real));
