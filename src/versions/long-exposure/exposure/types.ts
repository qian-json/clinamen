import type { Drive, LastChance, Road, Setup } from '../../../core/sim';

/** How much light to gather: how many moments along the drive, how many tries from each, and how many points draw one line. */
export interface Grid {
  moments: number;
  tries: number;
  points: number;
}

export const FULL_GRID: Grid = { moments: 52, tries: 40, points: 72 };
export const SMALL_GRID: Grid = { moments: 36, tries: 32, points: 60 };

/** How many of the tries from a moment are ordinary drivers. They come first, then the perfect hands. */
export const ordinaryOf = (tries: number): number => Math.round(tries * 0.6);

/** The question: this road, from here, at this speed on this grip. */
export interface Scene {
  road: Road;
  /** Metres along the road where the drive starts. */
  from: number;
  setup: Setup;
}

/** What happened without anyone stepping in, and the last moment that could still have changed it. */
export interface Story {
  drive: Drive;
  chance: LastChance;
}

/** When each fan of tries starts, and how long the shutter stays open. Seconds from the start of the drive. */
export interface Timing {
  moments: Float32Array;
  /** The fan that starts at the last chance. Fans after it have no line that stays on the road. */
  edge: number;
  /** A person has to go for the brake here. At 0 the photo starts too late to show it, and at `end` nobody has to. */
  person: number;
  /** The car leaves its lane here, or for a drive that never does, it's through the curve. */
  end: number;
  shutter: number;
}

/** The lines of a stretch of moments, and how many of them stay in the lane: of the ordinary drivers, and of the perfect hands. */
export interface Fans {
  lines: Float32Array;
  ordinary: Uint8Array;
  perfect: Uint8Array;
}

/**
 * One finished photograph. `lines` holds a row per try: its points as x, y, time and how far out of the
 * lane it is (0 in the lane, 1 gone), then one more point with the line's brightness, whether it's lost,
 * the moment it starts, and which share of its own sort of driver stays in the lane from there.
 *
 * Row and point always mean the same try at the same share of its way, whatever the road or the sliders,
 * so one photograph can melt into another point by point.
 */
export interface Exposure extends Scene, Story, Fans {
  grid: Grid;
  timing: Timing;
  /** True while only a quick search stands behind it. */
  rough: boolean;
}
