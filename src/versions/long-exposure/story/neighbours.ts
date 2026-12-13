/**
 * Photographs taken just beside the one on show, a little faster, a little slower, a little icier. With them in
 * hand, pulling a strip only melts one into the next, so it follows the finger exactly.
 */
import type { Lab } from '../exposure/lab';
import type { Scene } from '../exposure/types';
import type { Slide, Studio } from '../picture/studio';

export interface Between {
  from: Slide;
  to: Slide;
  mix: number;
}

/** The photographs along one strip. */
interface Row {
  /** Where to take them. Read each time, because a real road has no radius to pull. */
  stops: readonly number[];
  at(value: number): Scene;
}

export interface Neighbours<K extends string> {
  /** Starts taking photographs along every strip around this slide, the nearest first. */
  gather(slide: Slide, values: Record<K, number>, changed: K | null): void;
  /** The two photographs on either side of a value, or null if there's no pair yet. */
  between(key: K, value: number): Between | null;
  forget(): void;
}

/** How many stops to either side to look ahead. Each photograph takes a few megabytes. */
const REACH = 6;

export function makeNeighbours<K extends string>(lab: Lab, studio: Studio, rows: Record<K, Row>): Neighbours<K> {
  const all = (Object.keys(rows) as K[]).map((key) => ({ key, row: rows[key], slides: new Map<number, Slide>() }));
  const slidesOf = (key: K) => all.find((one) => one.key === key)!.slides;
  let turn = 0;

  /** A dropped photograph that's still on show just gets its textures back. */
  function empty(slides: Map<number, Slide>): void {
    for (const slide of slides.values()) studio.drop(slide);
    slides.clear();
  }

  return {
    gather(slide, values, changed) {
      lab.clearSpares();
      const mine = ++turn, wanted: { row: Row; slides: Map<number, Slide>; stop: number; away: number }[] = [];
      for (const { key, row, slides } of all) {
        // Along the strip that was just pulled, every photograph still holds. Along the others, none does.
        if (key !== changed) empty(slides);
        slides.set(values[key], slide);
        const here = row.stops.findIndex((stop) => stop >= values[key]);
        row.stops.forEach((stop, i) => {
          const away = Math.abs(i + 0.5 - (here < 0 ? row.stops.length : here));
          if (away < REACH && !slides.has(stop)) wanted.push({ row, slides, stop, away });
        });
      }
      for (const { row, slides, stop } of wanted.sort((a, b) => a.away - b.away)) {
        void lab.develop(row.at(stop), { rough: true, spare: true }).then((exposure) => {
          if (exposure && mine === turn) slides.set(stop, studio.slide(exposure));
        });
      }
    },
    between(key, value) {
      const slides = slidesOf(key);
      let low = -Infinity, high = Infinity;
      for (const stop of slides.keys()) {
        if (stop <= value) low = Math.max(low, stop);
        if (stop >= value) high = Math.min(high, stop);
      }
      if (low === -Infinity || high === Infinity) return null;
      return { from: slides.get(low)!, to: slides.get(high)!, mix: high > low ? (value - low) / (high - low) : 0 };
    },
    forget() {
      turn++;
      lab.clearSpares();
      for (const { slides } of all) empty(slides);
    },
  };
}
