/** The round lenses inside the headlamps. */
import { LAMPS, swatchIndex } from '../swatches';
import { Part } from './part';
import type { Model } from './model';
import { onNose } from './place';
import { lathe, type Ring } from './sculpt';

const head = LAMPS.indexOf('head'), chrome = swatchIndex('chrome'), dark = swatchIndex('housing');
const DOME: Ring[] = [[0.0165, 0, head, 1], [0.0135, 0.0058, head, 1], [0.0075, 0.0096, head, 1], [0, 0.011, head, 1]];
const COLLAR: Ring[] = [[0.0222, -0.022, dark, 0.4], [0.0222, 0.003, chrome, 1], [0.0202, 0.0052, chrome, 1], [0.0165, 0, chrome, 0.5]];

/** Left side only. */
export function headLenses(model: Model) {
  const lamps = new Part(), solid = new Part();
  for (const [t, height, size] of model.design.head.lenses) {
    const [x, y, z] = onNose(model, t, height);
    const place = (c: number, along: number, s: number) => [x - 0.024 + along, y - c * size, z + s * size], turn = (c: number, along: number, s: number) => [along, -c, s];
    lathe(lamps, DOME, 14, place, turn);
    lathe(solid, COLLAR, 16, place, turn);
  }
  return { lamps, solid };
}
