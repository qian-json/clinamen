import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { aim, type View } from './eye';
import { fit, type Corner, type Frame } from './fit';

const SIZE = { width: 1600, height: 1000 };
const frame = (wordsLeft: boolean): Frame => ({
  room: { left: 48, right: 1500, top: 90, bottom: 860 },
  blocks: [wordsLeft ? { left: 0, right: 560, top: 0, bottom: 400 } : { left: 1040, right: 1600, top: 0, bottom: 400 }],
});
const corners: Corner[] = [
  { x: -80, y: 0, high: 0 }, { x: 70, y: 0, high: 0 }, { x: 110, y: 25, high: 0 },
  { x: 50, y: 0, high: 40, free: 250 }, { x: 110, y: 20, high: 40 }, { x: 90, y: -4, high: 62 },
];
const standing = (turn: number): View => ({ at: new Vector3(40, 25, 0), turn, tilt: 0.27, far: 160, wide: 34, aside: 0, above: 0 });

/** Where a corner ends up with the real camera, in pixels. */
function seen(view: View, { x, y, high }: Corner): { x: number; y: number } {
  const camera = new PerspectiveCamera();
  aim(camera, view, SIZE.width, SIZE.height);
  const p = new Vector3(x, high, -y).project(camera);
  return { x: (p.x * 0.5 + 0.5) * SIZE.width, y: (0.5 - p.y * 0.5) * SIZE.height };
}

describe('standing back far enough', () => {
  for (const turn of [1.1, 0.6, 2.4, -1, -2.2, 3]) {
    for (const wordsLeft of [true, false]) {
      it(`keeps the sculpture in the picture and off the words on the ${wordsLeft ? 'left' : 'right'}, turned to ${turn}`, () => {
        const view = standing(turn), { room, blocks: [block] } = frame(wordsLeft), slack = 16;
        fit(view, corners, SIZE, frame(wordsLeft), wordsLeft);
        for (const corner of corners) {
          const { x, y } = seen(view, corner), free = corner.free ?? 0, from = wordsLeft ? x - free : x, to = wordsLeft ? x : x + free;
          expect(from).toBeGreaterThan(room.left - slack);
          expect(to).toBeLessThan(room.right + slack);
          expect(y).toBeGreaterThan(room.top - slack);
          expect(y).toBeLessThan(room.bottom + slack);
          expect(from < block.right - slack && to > block.left + slack && y < block.bottom - slack).toBe(false);
        }
      });
    }
  }
});
