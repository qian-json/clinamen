/**
 * A short timeline: things that happen at set moments, and things that slide from 0 to 1 over a while. The picture
 * rests when nothing moves, so every new entry calls `wake`.
 */
export function makeCues(wake: () => void) {
  let clock = 0;
  let list: { at: number; over: number; run(t: number): void }[] = [];
  const add = (at: number, over: number, run: (t: number) => void) => {
    list.push({ at, over, run });
    wake();
  };
  return {
    clear() {
      clock = 0;
      list = [];
    },
    at(when: number, run: () => void) { add(when, 0, run); },
    /** The same, counted from now instead of from the start. */
    after(wait: number, run: () => void) { add(clock + wait, 0, run); },
    slide(when: number, over: number, run: (t: number) => void) { add(when, over, run); },
    /** The same, counted from now. */
    slideAfter(wait: number, over: number, run: (t: number) => void) { add(clock + wait, over, run); },
    /** Seconds since it was cleared. */
    get now() { return clock; },
    /** True while anything is left to come. */
    step(dt: number): boolean {
      clock += dt;
      const due = list.filter((cue) => cue.at <= clock);
      list = list.filter((cue) => cue.at + cue.over > clock);
      for (const { at, over, run } of due) run(over ? Math.min(1, (clock - at) / over) : 1);
      return list.length > 0;
    },
  };
}
export type Cues = ReturnType<typeof makeCues>;
