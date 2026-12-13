/** The drives somebody made themselves on the curve that's on the table, and what they say about that person. */
import type { Run } from './types';
import { tooFast } from './why';

/** Older ones make room for new ones. */
export const MOST = 6;
/** Once a drive that got round and one that didn't began slowing this close together, in metres, that's their own last chance. */
const CLOSE = 16;

export interface Runs {
  readonly list: readonly Run[];
  /** The latest slowing that got round, and the latest before that which was still too late. Metres before the curve. */
  readonly kept: number | null;
  readonly lost: number | null;
  /** Whether those two are close enough to say where their own last chance is. */
  readonly sure: boolean;
  add(run: Omit<Run, 'number'>): Run;
  clear(): void;
}

export function makeRuns(): Runs {
  let list: Run[] = [];
  let count = 0;
  const spots = (pick: (run: Run) => boolean) => list.flatMap((run) => (run.braked !== null && pick(run) ? [run.braked] : []));
  const runs: Runs = {
    get list() {
      return list;
    },
    get kept() {
      const all = spots(({ cause }) => cause === 'kept');
      return all.length ? Math.min(...all) : null;
    },
    get lost() {
      const { kept } = runs;
      const all = spots(({ cause, braked }) => tooFast(cause) && (kept === null || braked! < kept));
      return all.length ? Math.max(...all) : null;
    },
    get sure() {
      const { kept, lost } = runs;
      return kept !== null && lost !== null && kept - lost <= CLOSE;
    },
    add(run) {
      const numbered = { ...run, number: ++count };
      list = [...list, numbered].slice(-MOST);
      return numbered;
    },
    clear() {
      list = [];
      count = 0;
    },
  };
  return runs;
}
