/**
 * The link that sends a friend the same five curves. It holds five small numbers and a first name, nothing
 * else, and sits after the # so no server ever sees it.
 */
import { tidyName } from '../../../core/road';

export interface Dare { from: string; misses: number[]; set: number }

const NAME = 20, MOST = 9.9;

export function writeDare({ from, misses, set }: Dare): string {
  const numbers = misses.map((m) => Math.round(Math.max(-MOST, Math.min(MOST, m)) * 10)).join('_');
  return `beat=${set}_${numbers}${from ? `~${encodeURIComponent(tidyName(from, NAME))}` : ''}`;
}

/** Null when the link is missing or damaged. The name comes from a stranger, so only ever show it as text. */
export function readDare(hash: string, count: number): Dare | null {
  const found = /^#?beat=([\d_-]+)(?:~(.*))?$/.exec(hash);
  if (!found) return null;
  const [set, ...numbers] = found[1].split('_').map(Number);
  if (numbers.length !== count || !Number.isInteger(set) || numbers.some((n) => !Number.isFinite(n) || Math.abs(n) > MOST * 10)) return null;
  let from = '';
  try {
    from = tidyName(decodeURIComponent(found[2] ?? ''), NAME);
  } catch { /* A damaged name is no name. */ }
  return { from, misses: numbers.map((n) => n / 10), set };
}
