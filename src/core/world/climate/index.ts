/** What grows where: a rough guess for any spot on Earth, without asking the network. */
import { mix, smoothstep } from '../random';
import { GRID, NORTH, TALL, WIDE } from './grid';

/** `pines`, `dry` and `trees` as the scenery options know them. `trees` is how many there are, as a share of the usual. */
export interface Climate { pines: number; dry: number; trees: number }

/** The world's climates, boiled down to what a road looks like there. Their order is their letter in the grid. */
export const KINDS = {
  jungle: { pines: 0, dry: 0, trees: 1 },
  savannah: { pines: 0, dry: 0.3, trees: 0.6 },
  hotDesert: { pines: 0, dry: 1, trees: 0.15 },
  coldDesert: { pines: 0.2, dry: 1, trees: 0.2 },
  hotSteppe: { pines: 0.05, dry: 0.75, trees: 0.4 },
  coldSteppe: { pines: 0.3, dry: 0.6, trees: 0.4 },
  /** Dry hot summers, like around the Mediterranean. */
  olive: { pines: 0.25, dry: 0.5, trees: 0.6 },
  /** Dry mild summers, like Oregon. */
  westCoast: { pines: 0.6, dry: 0.2, trees: 1 },
  /** Humid and warm, like Texas's coast, Georgia or Tokyo. */
  warm: { pines: 0, dry: 0, trees: 1 },
  /** Never very hot or cold, like England. */
  mild: { pines: 0.12, dry: 0, trees: 0.8 },
  /** Hot summers and cold winters, like Iowa. */
  plains: { pines: 0.12, dry: 0.05, trees: 0.8 },
  /** Like New England or Moscow. */
  mixed: { pines: 0.55, dry: 0, trees: 1 },
  dryForest: { pines: 0.85, dry: 0.3, trees: 0.9 },
  boreal: { pines: 0.92, dry: 0, trees: 1 },
  /** Tundra and ice. */
  bare: { pines: 0.6, dry: 0.15, trees: 0.12 },
} satisfies Record<string, Climate>;
export type Kind = keyof typeof KINDS;

/** Has to be shown wherever the climate is used. */
export const CLIMATE_CREDIT = {
  text: 'Climate: simplified from the Köppen-Geiger maps of Beck et al. (2023), CC BY 4.0',
  url: 'https://doi.org/10.1038/s41597-023-02549-6',
} as const;

const kinds = Object.values(KINDS);
let cells: Uint8Array | null = null;

function unpack(): Uint8Array {
  const all = new Uint8Array(WIDE * TALL);
  let at = 0;
  for (const [, count, letter] of GRID.matchAll(/(\d*)([a-z])/g)) at += all.subarray(at, at + (Number(count) || 1)).fill(letter.charCodeAt(0) - 97).length;
  return all;
}

/**
 * The climate at a spot, smoothed over about a hundred kilometres. With `altitude`, in metres above the sea, a mountain
 * road in dry country gets its pines, and one above the last trees loses them.
 */
export function climateAt(lat: number, lon: number, altitude = 0): Climate {
  cells ??= unpack();
  const x = (((lon + 179.5) % 360) + 360) % 360, y = Math.min(TALL - 1.001, Math.max(0, NORTH - 0.5 - lat));
  const [i, j] = [Math.floor(x), Math.floor(y)], [fx, fy] = [x - i, y - j], out: Climate = { pines: 0, dry: 0, trees: 0 };
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const here = kinds[cells[(j + dy) * WIDE + ((i + dx) % WIDE)]], share = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy);
    for (const key of ['pines', 'dry', 'trees'] as const) out[key] += here[key] * share;
  }
  // The farther from the equator, the lower down the pines begin.
  const poleward = Math.max(0, Math.abs(lat) - 35), from = Math.max(500, 1950 - poleward * 60), last = Math.max(900, 3650 - poleward * 95);
  const up = smoothstep(from, from + 600, altitude), over = smoothstep(last - 150, last + 250, altitude);
  return { pines: mix(out.pines, 0.95, up), dry: mix(out.dry, out.dry * 0.2, up), trees: mix(mix(out.trees, 0.9, up), 0.12, over) };
}
