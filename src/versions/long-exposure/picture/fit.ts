/** Finds where the camera has to stand so all of the sculpture is in the picture and none of it is behind the words. */
import type { View } from './eye';

/** A spot that has to be seen. */
export interface Corner {
  x: number;
  y: number;
  high: number;
  /** Pixels that stay free beside it on the side of the words, for its name. */
  free?: number;
}

interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** In pixels: the part of the picture that may be used, and what has to stay empty in it. */
export interface Frame {
  room: Area;
  blocks: readonly Area[];
}

export interface Size {
  width: number;
  height: number;
}

interface Seen {
  x: number;
  y: number;
  free: number;
}

/** Where corners land around the middle of the picture, in pixels, with y going down, before it's shifted. */
function see(view: View, corners: readonly Corner[], { width, height }: Size): Seen[] {
  const c = Math.cos(view.turn), s = Math.sin(view.turn), ct = Math.cos(view.tilt), st = Math.sin(view.tilt), scale = height / (2 * Math.tan((view.wide * Math.PI) / 360));
  return corners.map(({ x, y, high, free = 0 }) => {
    const dx = x - view.at.x, dy = y + view.at.z, dz = high - view.at.y, on = dx * c + dy * s;
    const deep = Math.max(8, view.far + on * ct - dz * st);
    return { x: ((dx * s - dy * c) * scale) / deep + width / 2, y: (-(on * st + dz * ct) * scale) / deep + height / 2, free };
  });
}

/** Places to try between the middle and the bottom of the room there is. The words are at the top. */
const DOWN = 6;

/** Where this has to be shifted to fit at some scale: as far from the words as it goes. Null when it doesn't fit. */
function shift(seen: readonly Seen[], scale: number, { room, blocks }: Frame, { width, height }: Size, wordsLeft: boolean): { x: number; y: number } | null {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  const spots = seen.map(({ x, y, free }) => ({ x: (x - width / 2) * scale + width / 2, y: (y - height / 2) * scale + height / 2, free }));
  for (const { x, y, free } of spots) {
    left = Math.min(left, wordsLeft ? x - free : x);
    right = Math.max(right, wordsLeft ? x : x + free);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  if (right - left > room.right - room.left || bottom - top > room.bottom - room.top) return null;
  const x = wordsLeft ? room.right - right : room.left - left, lowest = room.bottom - bottom, middle = (lowest + room.top - top) / 2;
  for (let i = 0; i <= DOWN; i++) {
    const y = middle + ((lowest - middle) * i) / DOWN;
    const hits = spots.some((spot) => blocks.some((block) => {
      const high = spot.y + y, from = spot.x + x - (wordsLeft ? spot.free : 0), to = spot.x + x + (wordsLeft ? 0 : spot.free);
      return high > block.top && high < block.bottom && from < block.right && to > block.left;
    }));
    if (!hits) return { x, y };
  }
  return null;
}

/** From farther away than this, in metres, the sculpture is too small to enjoy. */
const FARTHEST = 900;

/** Sets how far away the camera is and how the picture is shifted. `wordsLeft` says which side the words are on. */
export function fit(view: View, corners: readonly Corner[], size: Size, frame: Frame, wordsLeft: boolean): View {
  const begun = view.far;
  let seen = see(view, corners, size);
  // Closer things grow faster than the rest, so it takes a few rounds to settle.
  for (let round = 0; round < 5; round++) {
    let fits = 0.05, not = 12;
    for (let i = 0; i < 14; i++) {
      const middle = Math.sqrt(fits * not);
      if (shift(seen, middle, frame, size, wordsLeft)) fits = middle;
      else not = middle;
    }
    view.far = Math.max(30, Math.min(1800, view.far / fits));
    seen = see(view, corners, size);
  }
  // A very long one on a narrow page. The names can go on top of it instead of beside it.
  if (view.far > FARTHEST && corners.some(({ free }) => free)) {
    view.far = begun;
    return fit(view, corners.map((corner) => ({ ...corner, free: 0 })), size, frame, wordsLeft);
  }
  let moved = shift(seen, 1, frame, size, wordsLeft);
  // The rounds may stop just short of fitting. A few steps back always do.
  for (let step = 0; step < 12 && !moved; step++) {
    view.far *= 1.05;
    seen = see(view, corners, size);
    moved = shift(seen, 1, frame, size, wordsLeft);
  }
  moved ??= { x: 0, y: 0 };
  view.aside = moved.x / size.width;
  view.above = -moved.y / size.height;
  return view;
}
