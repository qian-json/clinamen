/** Things that pop up when there's room for them and shrink away when there isn't. Never left half-grown. */
const [UP, AWAY] = [0.4, 0.22];

export interface Growing {
  /** How far up it is, 0 to 1. */
  up: number;
  wanted: boolean;
}

/** Moves all of them on. True while any is still on its way. */
export function grow(things: readonly Growing[], seconds: number): boolean {
  let busy = false;
  for (const thing of things) {
    const goal = thing.wanted ? 1 : 0;
    if (thing.up === goal) continue;
    thing.up = thing.wanted ? Math.min(1, thing.up + seconds / UP) : Math.max(0, thing.up - seconds / AWAY);
    busy = true;
  }
  return busy;
}

/** Its size for how far up it is: quick, with a small overshoot. */
export const sizeAt = (up: number): number => (1 - (1 - up) ** 3) * (1 + 0.14 * Math.sin(up * Math.PI));
