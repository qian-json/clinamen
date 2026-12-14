import type { Finish, Solid } from './solid';

const WALL: Finish = { color: '#4b2a24', snow: 0.5 };
const TRIM: Finish = { color: '#b9b4aa', snow: 0.7 };
/** The blanket on the roof. Once it melts, what's left is slate. */
const SNOW: Finish = { color: '#dfe6ee', bare: '#4f565c' };
const CAP: Finish = { color: '#dfe6ee', bare: '#3b2f2b' };
const BRICK: Finish = { color: '#4a3a35' };
const LIT: Finish = { color: '#ff9a3d', glow: 1, snow: 0 };
const DIM: Finish = { color: '#b05f22', glow: 0.45, snow: 0 };

/** A small farmhouse with the lights on. The front faces its own forward direction. */
export function addHouse(solid: Solid, at: { x: number; y: number; h: number; turn: number }) {
  solid.at(at.x, at.y, at.h, at.turn);
  block(solid, 0, 0, 6.6, 9.4, 3.1, 2.5);
  block(solid, 0.4, 7, 4.6, 5, 2.4, 1.5);
  solid.box(-0.9, -2.4, 6, 0.75, 0.75, 2, BRICK).box(-0.9, -2.4, 7.06, 0.9, 0.9, 0.16, CAP);
  for (const y of [-3.1, 0.2, 2.9]) window_(solid, 3.31, y, 1.65, 1.15, 1.25, y === 2.9 ? DIM : LIT);
  window_(solid, 2.71, 7.1, 1.45, 1.3, 0.9, LIT);
  solid.box(3.33, -1.45, 1.1, 0.06, 0.95, 2.1, { color: '#2b1d1a' });
  // Porch: a small roof over the door, and its lamp.
  solid.box(4.05, -1.45, 2.5, 1.6, 2.2, 0.1, TRIM).box(4.05, -1.45, 2.64, 1.7, 2.3, 0.2, SNOW);
  solid.post(4.7, -2.4, 0, 2.5, 0.06, 0.06, 6, TRIM).post(4.7, -0.5, 0, 2.5, 0.06, 0.06, 6, TRIM);
  solid.box(3.42, -0.75, 2.05, 0.12, 0.12, 0.2, LIT);
}

/** Walls under a steep roof, with a thick blanket of snow in winter. */
function block(solid: Solid, x: number, y: number, deep: number, wide: number, wall: number, rise: number) {
  const a = x - deep / 2, b = x + deep / 2, c = y - wide / 2, d = y + wide / 2, top = wall + rise;
  solid.face([[b, c, -0.6], [b, d, -0.6], [b, d, wall], [b, c, wall]], WALL);
  solid.face([[a, d, -0.6], [a, c, -0.6], [a, c, wall], [a, d, wall]], WALL);
  solid.face([[a, c, -0.6], [b, c, -0.6], [b, c, wall], [x, c, top], [a, c, wall]], WALL);
  solid.face([[b, d, -0.6], [a, d, -0.6], [a, d, wall], [x, d, top], [b, d, wall]], WALL);
  const over = 0.45, e = wall - (over * rise) / (deep / 2), thick = 0.34, melts = 0.22, c1 = c - over, d1 = d + over;
  for (const side of [-1, 1]) {
    const edge = x + side * (deep / 2 + over);
    const low = [[edge, c1, e], [edge, d1, e], [x, d1, top], [x, c1, top]];
    const high = [[edge, c1, e + thick * 0.75, melts * 0.75], [edge, d1, e + thick * 0.75, melts * 0.75], [x, d1, top + thick, melts], [x, c1, top + thick, melts]];
    solid.face(side > 0 ? low.slice().reverse() : low, TRIM);
    solid.face(side > 0 ? high : high.slice().reverse(), SNOW);
    solid.face([low[0], low[1], high[1], high[0]], SNOW);
    solid.face([low[0], high[0], high[3], low[3]], SNOW);
    solid.face([low[1], low[2], high[2], high[1]], SNOW);
  }
}

function window_(solid: Solid, x: number, y: number, h: number, wide: number, tall: number, f: Finish) {
  solid.box(x, y, h, 0.06, wide + 0.2, tall + 0.2, TRIM);
  for (const sy of [-1, 1]) for (const sh of [-1, 1]) {
    solid.box(x + 0.03, y + (sy * (wide + 0.05)) / 4, h + (sh * (tall + 0.05)) / 4, 0.03, wide / 2 - 0.05, tall / 2 - 0.05, f);
  }
  solid.box(x + 0.06, y, h - tall / 2 - 0.12, 0.2, wide + 0.26, 0.07, { color: '#dfe6ee', bare: TRIM.color });
}
