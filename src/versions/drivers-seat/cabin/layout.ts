import type { Object3D } from 'three';

/**
 * Where everything in the car sits on the screen. Sizes are in CSS pixels, and the cabin turns them into
 * metres in front of your eyes. That way the car is composed for each screen instead of cropped.
 */
export interface Spot {
  x: number;
  y: number;
  /** Radius for round things, width for the rest. */
  size: number;
  /** Metres from your eyes. */
  depth: number;
}

export interface Layout {
  kind: 'wide' | 'tall';
  /** A phone held sideways. */
  low: boolean;
  width: number;
  height: number;
  /** Pixels from the top to the horizon. */
  horizon: number;
  /** Pixels per metre, one metre away. */
  focal: number;
  /** Where the top of the dashboard meets the windshield. */
  dashTop: number;
  dial: Spot;
  knob: Spot;
  wheel: Spot;
  /** `pull` is how far it moves, `stem` how many times its own size the stalk reaches back to the column. */
  lever: Spot & { pull: number; stem: number };
  /** `natural` is the size its page elements are laid out at before they're bolted on. */
  unit: Spot & { height: number; natural: { width: number; height: number } };
  mirror: Spot & { height: number };
}

export function layoutFor(width: number, height: number): Layout {
  return width / height > 1 ? wide(width, height) : tall(width, height);
}

function wide(width: number, height: number): Layout {
  // On a phone held sideways the dial moves left, to leave the right hand side for the screen and the brake.
  const small = height < 520;
  const k = small ? height / 560 : Math.min(height / 900, width / 1440);
  const bottom = height, middle = small ? Math.max(width * 0.33, 200) : width / 2;
  const dashTop = bottom - 268 * k;
  // The trip screen starts where the wheel ends. In a small window it grows into the room that's left, so it can be read and tapped.
  // It leans towards you, so on the picture it comes out an eighth wider.
  const left = middle + (k > 0.95 ? 335 : 322) * k, size = k > 0.95 ? 334 * k : Math.min(318, (width - left - 14) / 1.13), high = (size * 250) / 344;
  return {
    kind: 'wide', low: small, width, height,
    horizon: Math.min(height * 0.42, dashTop - 190 * k),
    focal: height * 0.94,
    dashTop,
    dial: { x: middle, y: bottom - 132 * k, size: (small ? 92 : 100) * k, depth: 0.76 },
    knob: { x: middle - (small ? 292 : 405) * k, y: bottom - 122 * k, size: 46 * k, depth: 0.74 },
    wheel: { x: middle, y: bottom + (small ? 24 : 46) * k, size: (small ? 236 : 314) * k, depth: 0.6 },
    lever: { x: middle + (small ? 178 : 294) * k, y: bottom - (small ? 226 : 212) * k, size: 17 * k, depth: 0.63, pull: 124 * k, stem: small ? 3.4 : 9.2 },
    unit: small
      ? { x: width - 302, y: bottom - 110, size: 284, height: 180, depth: 0.74, natural: { width: 344, height: 218 } }
      : { x: left + size / 2, y: bottom - 37 * k - high / 2, size, height: high, depth: 0.74, natural: { width: 344, height: 250 } },
    mirror: small ? { x: width - 130, y: 30, size: 170, height: 46, depth: 0.52 } : { x: middle + 246 * k, y: 72 * k, size: 300 * k, height: 88 * k, depth: 0.52 },
  };
}

function tall(width: number, height: number): Layout {
  const k = Math.min(width / 390, height / 760), middle = width / 2;
  const dashTop = height - 452 * k;
  return {
    kind: 'tall', low: false, width, height,
    horizon: dashTop * 0.56,
    focal: Math.max(width * 1.05, height * 0.5),
    dashTop,
    dial: { x: middle, y: height - 166 * k, size: 60 * k, depth: 0.76 },
    knob: { x: middle - 138 * k, y: height - 178 * k, size: 27 * k, depth: 0.74 },
    wheel: { x: middle, y: height + 108 * k, size: 158 * k, depth: 0.6 },
    lever: { x: middle + 140 * k, y: height - 212 * k, size: 15 * k, depth: 0.6, pull: 84 * k, stem: 4.5 },
    unit: { x: middle, y: height - 350 * k, size: 356 * k, height: 204 * k, depth: 0.72, natural: { width: 356, height: 204 } },
    mirror: { x: middle + 62 * k, y: 58 * k, size: 214 * k, height: 62 * k, depth: 0.52 },
  };
}

/**
 * Turns a part towards your eyes. All the way would stretch things near the edge of a wide picture, so
 * it only goes part of the way, and less on tall screens, where the dash is far below the middle.
 */
export function faceDriver(layout: Layout, object: Object3D): void {
  const { x, y, z } = object.position, share = layout.kind === 'wide' ? 0.45 : 0.1;
  object.rotation.set(Math.atan2(y, -z) * share, Math.atan2(-x, -z) * share, 0);
}

/** A point on the screen, as metres right, up and back from your eyes. */
export function inCar(layout: Layout, x: number, y: number, depth: number): [number, number, number] {
  return [((x - layout.width / 2) / layout.focal) * depth, ((layout.horizon - y) / layout.focal) * depth, -depth];
}
