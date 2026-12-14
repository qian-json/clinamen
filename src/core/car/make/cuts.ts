/** What each region of the body is made of, how deep it sits, and in which order regions are cut. */
import { LAMPS, swatchIndex, type Swatch } from '../swatches';
import type { Lamp } from '../types';
import { gradient, type Field } from './mesh';
import type { Line } from './design';
import type { Model } from './model';

export interface Look {
  home: 'paint' | 'solid' | 'lamps';
  kind: number;
  /** How far below the body surface it sits, in metres. */
  depth: number;
  /** What the step down to it is made of. */
  wall: Swatch;
  /** Share of the light that gets there. */
  light: number;
}
const depthLight = (depth: number) => (depth > 0.03 ? 0.4 : depth > 0.008 ? 0.75 : 1);
const solid = (s: Swatch, depth = 0, wall: Swatch = s): Look => ({ home: 'solid', kind: swatchIndex(s), depth, wall, light: depthLight(depth) });
const lamp = (l: Lamp, depth = 0, wall: Swatch = 'housing'): Look => ({ home: 'lamps', kind: LAMPS.indexOf(l), depth, wall, light: 1 });
export const PAINT: Look = { home: 'paint', kind: 0, depth: 0, wall: 'gap', light: 1 };
/** Gaps between panels are paint that light hardly reaches, so they suit any colour. */
const GAP: Look = { ...PAINT, light: 0.13 };

export interface Cut {
  g: Field;
  look: Look | 'open' | 'glass';
  /** Place in the list of the larger region this detail belongs to. */
  inside?: number;
  /** Only a thin line along the curve, this far to each side. */
  half?: number;
  on?: Line['on'];
}

/** Make a distance true along the surface, however steeply it falls away from the view the curve was drawn in. */
function along(body: Field, g: Field): Field {
  const a = [0, 0, 0], b = [0, 0, 0];
  return (x, y, z) => {
    const d = g(x, y, z);
    if (Math.abs(d) > 0.08) return d;
    const slope = gradient(g, x, y, z, a, 0.001);
    gradient(body, x, y, z, b, 0.002);
    const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    return d / Math.max(0.15, slope * Math.sqrt(Math.max(0, 1 - dot * dot)));
  };
}

/** Earlier regions win where two overlap. */
export function cutList({ regions: R, body, design }: Model, fine: boolean): Cut[] {
  const frame = solid('trim', fine ? 0.003 : 0, 'trim');
  const windows: Cut[] = [
    { g: R.arch, look: 'open' },
    ...R.panes.map((g): Cut => ({ g, look: 'glass' })),
    ...[R.sideGlassFrame, R.windscreenFrame, R.rearWindowFrame].map((g): Cut => ({ g, look: frame })),
  ];
  const maybe = (g: Field | undefined, look: Look): Cut[] => (g ? [{ g, look }] : []);
  const patches = R.patches.filter((p) => fine || p.far).map((p): Cut => ({ g: p.g, look: solid(p.kind, fine ? p.depth : 0) }));
  if (!fine) {
    return [
      ...windows,
      { g: R.daylamp, look: lamp('day') }, { g: R.headlamp, look: lamp('head') },
      { g: R.brakeLamp, look: lamp('brake') }, { g: R.tailGlow, look: lamp('tail') }, { g: R.taillamp, look: solid('red') },
      ...maybe(R.roofGlass, solid('gloss')), ...maybe(R.grille, solid('plastic')), ...maybe(R.intake, solid('plastic')),
      ...maybe(design.vent?.dark ? R.vent : undefined, solid('gap')), ...patches,
      { g: R.underside, look: solid('under') }, { g: R.cladding, look: solid('plastic') },
    ];
  }
  const list: Cut[] = [...windows, ...maybe(R.roofGlass, solid('gloss', 0.002))];
  const nest = (g: Field, look: Look, details: [Field, Look][]) => {
    const outer = list.length + details.length;
    list.push(...details.map(([d, l]): Cut => ({ g: d, look: l, inside: outer })), { g, look });
  };
  nest(R.headlamp, solid('housing', 0.045), [[R.daylamp, lamp('day', 0.011)], [R.indicatorFront, lamp('left', 0.011)]]);
  nest(R.taillamp, solid('red', 0.028), [
    [R.brakeLamp, lamp('brake', 0.014, 'red')], [R.reverseLamp, lamp('reverse', 0.016, 'red')],
    [R.indicatorRear, lamp('left', 0.016, 'red')], [R.tailStrip, lamp('tail', 0.008, 'red')],
  ]);
  if (R.grille) {
    nest(R.grille, solid('gap', 0.05, 'plastic'), [[R.grilleEdge!, solid(design.grille!.edge, 0.001, 'plastic')], [R.grilleBars!, solid(design.grille!.bar, 0.014, 'plastic')]]);
  }
  if (R.intake) nest(R.intake, solid('gap', 0.06, 'plastic'), [[R.intakeBars!, solid('plastic', 0.02, 'plastic')]]);
  list.push(
    ...maybe(design.vent?.dark ? R.vent : undefined, solid('plastic', 0.002)), { g: R.highLamp, look: lamp('brake', 0, 'gloss') }, ...patches,
    { g: R.underside, look: solid('under') }, { g: R.cladding, look: solid('plastic', -0.005) },
  );
  const L = R.lines, lines: [Line, number][] = [
    [L.bonnet, 0.0023], [L.doors, 0.0022], [L.doorSplit, 0.0022], [L.frontBumper, 0.0017], [L.rearBumper, 0.0017], [L.gate, 0.0022], [L.fuelDoor, 0.0014],
    ...(design.lines ?? []).map((l): [Line, number] => [l, l.half ?? 0.0022]),
  ];
  return [...list, ...lines.map(([l, half]): Cut => ({ g: along(body, l.g), look: GAP, half, on: l.on }))];
}
