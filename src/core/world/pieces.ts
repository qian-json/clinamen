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

/** Until when the piece of work going on now may run, on `performance.now()`'s clock. Endless when nobody is waiting. */
let due = Infinity;

/**
 * True once the piece of work going on has had its share of this picture's time. A long loop asks it as it goes and
 * then pauses with `yield`, so its pieces stay short however slow the phone is. All at once, with `finish`, it never is.
 */
export const overdue = (): boolean => performance.now() > due;

/** True while the work going on is done piece by piece, so it may wait for something that comes later, such as a shader. */
export const takingTurns = (): boolean => due !== Infinity;

/** Set by work that has nothing to do until something else is done. Its piece ends at the next `yield`. */
let resting = false;
/** Ends this piece at the next `yield`, to go on at the next turn: for work waiting on something, so it doesn't spin. */
export const restUntilNextTurn = (): void => void (resting = true);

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
    due = until;
    resting = false;
    try {
      while (performance.now() < until && !resting) if (work.next().done) return true;
    } finally {
      due = Infinity;
      resting = false;
    }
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
