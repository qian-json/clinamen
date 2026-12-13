/** A numbered flag for each drive of your own, planted where that car really began to slow. Blue got round, dark didn't. */
import type { Group } from 'three';
import { COBALT, INK, THREAD } from '../palette';
import { makeFlag, type Flag } from './flag';

export interface Try {
  number: number;
  kept: boolean;
  x: number;
  y: number;
  height: number;
}

export interface Tries {
  /** Plant these, and take the others away. `left` hangs the paper on the left of the sticks. */
  plant(list: readonly Try[], left: boolean): void;
  /** The flag with this number, if it's standing. */
  find(number: number): Flag | null;
  readonly all: readonly Flag[];
}

export function makeTries(parent: Group, most: number): Tries {
  const flags = Array.from({ length: most }, () => makeFlag(THREAD, INK));
  for (const { object } of flags) parent.add(object);
  let numbers: number[] = [];
  return {
    all: flags,
    plant(list, left) {
      numbers = list.map(({ number }) => number);
      flags.forEach((flag, i) => {
        const one = list[i];
        if (one) flag.dye(one.kept ? COBALT : THREAD, String(one.number), left);
        flag.plant(one ?? null);
      });
    },
    find: (number) => flags[numbers.indexOf(number)] ?? null,
  };
}
