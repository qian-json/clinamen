/**
 * Finds a place for every label in the picture: next to the spot it names, off the page's own words and buttons,
 * and off the other labels. Works the same on the page and on paper.
 */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Want {
  name: string;
  /** The spot it names. */
  x: number;
  y: number;
  /** Width of each way to say it, the best one first. */
  wide: readonly number[];
  /** Where it would rather be. */
  left: boolean;
  /** How far it stays from its spot, when that isn't the same as for the others. */
  away?: number;
  /** True when it makes no sense on the other side. */
  oneSided?: boolean;
  /** Better left out than out of order: above a label whose spot is higher, or the other way round. */
  optional?: boolean;
}

export interface Put {
  left: boolean;
  /** Which of the ways to say it fits here. */
  wording: number;
  /** How far up or down it had to move from its spot. */
  drop: number;
  box: Box;
}

export interface Sheet {
  /** The part of the page labels may use. */
  page: Box;
  /** Where nothing may go. */
  taken: readonly Box[];
  /** Bright spots that are better left free. */
  bright: readonly { x: number; y: number }[];
  /** Height of a label, and how far it stays from its spot. */
  high: number;
  away: number;
  /** Where the labels were last time, so they don't flicker between two places that are as good. */
  was?: ReadonlyMap<string, Put>;
}

export const touch = (a: Box, b: Box, gap = 0): boolean => a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;
/** Is a spot in this box, or right beside it? */
const holds = ({ left, top, right, bottom }: Box, { x, y }: { x: number; y: number }): boolean => x > left - BY && x < right + BY && y > top && y < bottom;
const BY = 9;

/** What each compromise costs, against moving a label up or down by one of its own heights. */
const OTHER_SIDE = 3.5, OTHER_WORDS = 1.6, CHANGED = 1.4, SHIFTED = 2, ON_LIGHT = 0.9, MOST_LIGHT = 5, MIXED_UP = 1.5;
const STEP = 0.5, STEPS = 14;

/** The first ones choose first. One that fits nowhere is left out. */
export function arrange(wants: readonly Want[], { page, taken, bright, high, away, was }: Sheet): Map<string, Put> {
  const out = new Map<string, Put>(), used = [...taken], lights = [...bright, ...wants];
  for (const { name, x, y, wide, left: wanted, away: apart = away, oneSided, optional } of wants) {
    const before = was?.get(name);
    let best: Put | null = null, least = Infinity;
    for (const left of oneSided ? [wanted] : [wanted, !wanted]) {
      wide.forEach((width, wording) => {
        const ideal = left ? x - apart - width : x + apart, at = Math.max(page.left, Math.min(page.right - width, ideal));
        if (at < page.left) return;
        const fixed = (left === wanted ? 0 : OTHER_SIDE) + wording * OTHER_WORDS + (Math.abs(at - ideal) / high) * SHIFTED
          + (before && (before.left !== left || before.wording !== wording) ? CHANGED : 0);
        for (let i = 0; i <= STEPS * 2; i++) {
          const drop = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * STEP * high, cost = fixed + Math.abs(drop) / high + (before ? (Math.abs(drop - before.drop) / high) * 0.3 : 0);
          if (cost >= least) continue;
          const box: Box = { left: at, top: y + drop - high / 2, right: at + width, bottom: y + drop + high / 2 };
          if (box.top < page.top || box.bottom > page.bottom || used.some((one) => touch(box, one, high * 0.22))) continue;
          const mixedUp = wants.some((one) => {
            const put = out.get(one.name);
            return put && Math.abs(one.y - y) > 3 && (one.y - y) * ((put.box.top + put.box.bottom) / 2 - (y + drop)) < 0;
          });
          if (mixedUp && optional) continue;
          const total = cost + (mixedUp ? MIXED_UP : 0) + Math.min(MOST_LIGHT, lights.filter((spot) => holds(box, spot)).length * ON_LIGHT);
          if (total < least) [least, best] = [total, { left, wording, drop, box }];
        }
      });
    }
    if (!best) continue;
    out.set(name, best);
    used.push((best as Put).box);
  }
  return out;
}
