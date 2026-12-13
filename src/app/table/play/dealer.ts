/**
 * Sets up the next curve to guess on. The first few change one thing at a time, so you can see what that
 * one thing does. The knob, the glass or the road then moves there by itself.
 */
export interface Table {
  mph: number;
  degrees: number;
  /** Null for a real road, which keeps its shape. */
  radius: number | null;
}

/** One change each, from however the table is set now. */
interface Turn {
  says: string;
  change(now: Table): Partial<Table>;
  /** Only for a curve that can be bent. */
  bends?: true;
}
const TURNS: Turn[] = [
  { says: 'Faster this time', change: ({ mph }) => ({ mph: mph > 36 ? mph - 8 : mph + 6 }) },
  { says: 'The ice is melting this time', change: ({ mph }) => ({ degrees: 31, mph: Math.max(18, mph - 6) }) },
  { says: 'Colder ice this time', change: () => ({ degrees: 6 }) },
  { says: 'A tighter curve this time', change: ({ radius }) => ({ radius: Math.max(30, radius! - 14) }), bends: true },
  { says: 'A wider curve, and faster', change: ({ radius, mph }) => ({ radius: Math.min(76, radius! + 34), mph: mph + 7 }), bends: true },
];
/** How the table is set at the start, and again when there's no crash left to guess on. */
export const START = { mph: 24, degrees: 13, radius: 45 };
const MOVES = 0.9;

export interface Dealer {
  /** What the latest one changed, or null. */
  readonly changed: string | null;
  /** `crashes` says whether there's anything to guess on as it's set now. */
  deal(now: Table, crashes: boolean): void;
  forget(): void;
  /** Where the controls should be now, while they're moving. */
  step(seconds: number): { mph: number; degrees: number; radius: number; done: boolean } | null;
}

export function makeDealer(): Dealer {
  let turn = 0;
  let changed: string | null = null;
  let [from, to]: [Table, Table] = [{ mph: 0, degrees: 0, radius: 0 }, { mph: 0, degrees: 0, radius: 0 }];
  let t = 1;

  return {
    get changed() {
      return changed;
    },
    deal(now, crashes) {
      const fits = TURNS.filter(({ bends }) => !bends || now.radius !== null);
      const { says, change } = crashes ? fits[turn++ % fits.length] : { says: 'Back on the ice', change: () => START };
      changed = says;
      from = now;
      to = { ...now, ...change(now) };
      t = 0;
    },
    forget() {
      changed = null;
      t = 1;
    },
    step(seconds) {
      if (t >= 1) return null;
      t = Math.min(1, t + seconds / MOVES);
      const k = t * t * (3 - 2 * t);
      const between = (a: number, b: number) => a + (b - a) * k;
      return { mph: between(from.mph, to.mph), degrees: between(from.degrees, to.degrees), radius: Math.round(between(from.radius ?? 0, to.radius ?? 0) * 4) / 4, done: t >= 1 };
    },
  };
}
