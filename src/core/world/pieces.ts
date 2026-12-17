/**
 * Long work done a piece at a time, so the page can go on in between. The work is a generator that pauses with `yield`
 * every few milliseconds, and what it makes is what it returns.
 */
import { handsBusy, handsOff, turn } from '../pace';

export type Work<T = void> = Generator<void, T>;

/** All of it at once, for when nobody is watching. */
export function finish<T>(work: Work<T>): T {
  for (;;) {
    const { done, value } = work.next();
    if (done) return value as T;
  }
}

/** Lets the page have a turn. */
export const breath = () => new Promise<void>((next) => setTimeout(next));

/**
 * Piece by piece, for as long as `wanted` is true. Says whether it got to the end. With `behind`, the work is getting
 * something ready that nobody sees yet, and it waits while someone is dragging, scrolling or typing.
 */
export async function inPieces(work: Work, wanted: () => boolean, behind?: () => boolean): Promise<boolean> {
  for (;;) {
    // Pieces of all the work going on share each picture's time, and the picture comes first.
    let until = await turn();
    if (behind?.() && handsBusy()) {
      await handsOff();
      until = await turn();
    }
    if (!wanted()) return false;
    while (performance.now() < until) if (work.next().done) return true;
  }
}

/** The same for work that makes something, done to the end however long it takes. Resolves with what it made. */
export async function madeInPieces<T>(work: Work<T>): Promise<T> {
  let made: T | undefined;
  await inPieces((function* () {
    made = yield* work;
  })(), () => true);
  return made as T;
}
