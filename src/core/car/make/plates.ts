/** Number plates with made-up letters, drawn as flat strokes. */
import { swatchIndex } from '../swatches';
import { Part } from './part';

type Stroke = [x0: number, y0: number, x1: number, y1: number];
/** Letters in a box from -1 to 1. */
const STROKES: Record<string, Stroke[]> = {
  P: [[-1, -1, -1, 1], [-1, 1, 1, 1], [1, 0, 1, 1], [-1, 0, 1, 0]],
  E: [[-1, -1, -1, 1], [-1, 1, 1, 1], [-1, 0, 0.6, 0], [-1, -1, 1, -1]],
  L: [[-1, -1, -1, 1], [-1, -1, 1, -1]],
  4: [[-1, 0, -1, 1], [-1, 0, 1, 0], [1, -1, 1, 1]],
  0: [[-1, -1, -1, 1], [1, -1, 1, 1], [-1, 1, 1, 1], [-1, -1, 1, -1]],
  7: [[-1, 1, 1, 1], [1, -1, 1, 1]],
};
const TEXT = 'PEL407', WIDE = 0.1525, TALL = 0.076;

/** `facing` is 1 for a plate that looks forward, -1 for one that looks back. `x` is where its face is at height z. */
export function plate(facing: 1 | -1, middle: number, x: (z: number) => number, letters: boolean) {
  const part = new Part();
  // u runs left to right as you read it.
  const card = (u0: number, u1: number, v0: number, v1: number, out: number, kind: number) => {
    const at = (u: number, v: number) => [x(middle + v) + facing * out, u * facing, middle + v];
    part.quad([at(u0, v0), at(u1, v0), at(u0, v1), at(u1, v1)], [facing, 0, 0], kind, [1, 1, 1, 1]);
  };
  const white = swatchIndex('plate'), ink = swatchIndex('ink'), black = swatchIndex('trim');
  card(-WIDE - 0.007, WIDE + 0.007, -TALL - 0.007, TALL + 0.007, 0, black);
  card(-WIDE, WIDE, -TALL, TALL, 0.004, white);
  if (!letters) {
    // From far away writing is just a grey band.
    card(-0.12, 0.12, -0.012, 0.012, 0.0055, ink);
    return part;
  }
  for (const v of [-1, 1]) card(-WIDE + 0.008, WIDE - 0.008, v * (TALL - 0.0095) - 0.001, v * (TALL - 0.0095) + 0.001, 0.0048, ink);
  [...TEXT].forEach((letter, i) => {
    const left = (i - 2.5) * 0.0425 + (i > 2 ? 0.008 : -0.008), w = 0.0038;
    for (const [x0, y0, x1, y1] of STROKES[letter]) {
      card(left + Math.min(x0, x1) * 0.0125 - w, left + Math.max(x0, x1) * 0.0125 + w, Math.min(y0, y1) * 0.034 - w, Math.max(y0, y1) * 0.034 + w, 0.0055, ink);
    }
  });
  return part;
}
