/**
 * Long work done a piece at a time, so the page can go on in between. The work is a generator that pauses with `yield`
 * every few milliseconds, and what it makes is what it returns.
 */
export type Work<T = void> = Generator<void, T>;

/** All of it at once, for when nobody is watching. */
export function finish<T>(work: Work<T>): T {
  for (;;) {
    const { done, value } = work.next();
    if (done) return value as T;
  }
}

/** Longest the page is held up at a time, in ms. */
const PIECE = 7;

/** Lets the page have a turn. */
export const breath = () => new Promise<void>((next) => setTimeout(next));

/** Piece by piece, for as long as `wanted` is true. Says whether it got to the end. */
export async function inPieces(work: Work, wanted: () => boolean): Promise<boolean> {
  for (;;) {
    await breath();
    if (!wanted()) return false;
    for (const until = performance.now() + PIECE; performance.now() < until;) if (work.next().done) return true;
  }
}
