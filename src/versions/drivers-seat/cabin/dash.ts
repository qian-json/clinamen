import { Group, Mesh } from 'three';
import { inCar, type Layout } from './layout';
import { plate, sheet, through, tinted } from './shapes';
import type { Stuff } from './stuff';

/** The dashboard itself: padded top, rolled edge, the face below it, walnut, a cowl over the dial, air vents and the pillar. */
export function makeDash(layout: Layout, stuff: Stuff): Group {
  const { horizon, focal, dashTop, height, dial } = layout;
  const group = new Group();
  const lip = ((horizon - dashTop) / focal) * 0.9, foot = ((horizon - height) / focal) * 0.8 - 0.06;
  const drop = lip - foot;
  // Distance ahead and height, from the foot of the windshield back towards you and down.
  const side = through([
    [1.34, lip - 0.06], [1.27, lip - 0.034], [1.17, lip - 0.012], [1.04, lip], [0.94, lip + 0.003], [0.885, lip - 0.009], [0.862, lip - 0.034],
    [0.868, lip - 0.052], [0.892, lip - 0.062], [0.888, lip - 0.072], [0.872, lip - 0.09], [0.85, lip - drop * 0.6], [0.82, foot], [0.74, foot - 0.16],
  ]);
  const half = Math.max(1.5, (layout.width / 2 / focal) * 1.9);
  const at = (u: number, v: number): [number, number, number] => {
    const x = (u * 2 - 1) * half, [ahead, up] = side(v);
    // It wraps around you a little towards the doors.
    const around = 0.1 * x * x * Math.exp(-0.2 * x * x);
    return [x, up - 0.012 * x * x, -(ahead - around)];
  };
  // Daylight or not, the top of a dash is brightest under the glass and fades towards your knees.
  const body = tinted(sheet(60, 120, at), (_u, v) => (v < 0.42 ? 1.5 - 1.15 * (v / 0.42) ** 0.6 : 1.3));
  group.add(new Mesh(body, stuff.top));
  // A strip of walnut along the face, with polished trim above and below it.
  const strip = (from: number, to: number, out: number): ((u: number, v: number) => [number, number, number]) => (u, v) => {
    const [x, y, z] = at(u, from + (to - from) * v);
    return [x, y, z + out * Math.sin(v * Math.PI)];
  };
  group.add(new Mesh(sheet(60, 14, strip(0.742, 0.868, 0.003)), stuff.wood));
  for (const v of [0.735, 0.868]) group.add(new Mesh(sheet(40, 6, strip(v, v + 0.009, 0.005)), stuff.trim));
  group.add(new Mesh(slot(half, at), stuff.plastic));

  group.add(cowl(layout, stuff));
  if (layout.kind === 'wide') {
    for (const x of [dial.x - 620 * (dial.size / 100), dial.x + 900 * (dial.size / 100)]) {
      const vent = makeVent(stuff, 0.17, 0.075);
      vent.position.set(...inCar(layout, x, layout.knob.y - 8, 0.8));
      vent.lookAt(0, 0.1, 0);
      group.add(vent);
    }
  }
  group.add(pillar(layout, stuff));
  return group;
}

/** The slot that blows warm air up the glass, a dark line near the foot of it. */
const slot = (half: number, at: (u: number, v: number) => [number, number, number]) => sheet(40, 2, (u, v) => {
  const [x, y, z] = at(0.5 + ((u - 0.5) * 1.5) / half, 0.085 + 0.022 * v);
  return [x, y + 0.0015, z];
});

/** The brow over the dial: a soft arch that sinks into the dash on both sides. */
function cowl(layout: Layout, stuff: Stuff): Mesh {
  const { dial, focal, horizon } = layout;
  // The more steeply you look down at the dial, the less brow it takes to cover it.
  const steep = (dial.y - horizon) / focal, reach = Math.max(0.2, Math.min(1, 1 - (steep - 0.465) * 14));
  const r = (dial.size / focal) * dial.depth, [cx, cy] = inCar(layout, dial.x, dial.y, dial.depth);
  // Around the rim of the arch: up the inside, over the front edge, back along the outside.
  const rim = through([[1.12, 0.03], [1.14, -0.02], [1.17, -0.05], [1.22, -0.06], [1.28, -0.054], [1.33, -0.02], [1.4, 0.06], [1.55, 0.16]]);
  const arch = sheet(96, 24, (u, v) => {
    const a = Math.PI * (0.98 - 0.96 * u), [wide, back] = rim(v);
    const full = Math.min(1, u * 7, (1 - u) * 7), soft = full * full * (3 - 2 * full);
    const out = 1.1 + (wide - 1.1) * soft * (0.04 + 0.96 * Math.max(0, Math.sin(a)) ** 1.5), deep = back < 0 ? back * reach * soft : back + 0.05 * (1 - soft);
    return [cx + Math.cos(a) * r * out, cy + Math.sin(a) * r * out * 0.96, -(dial.depth + deep)];
  });
  return new Mesh(arch, stuff.pad);
}

function makeVent(stuff: Stuff, width: number, height: number): Group {
  const group = new Group();
  group.add(new Mesh(plate(width, height, 0.014, 0.012), stuff.plastic));
  for (let i = 0; i < 5; i++) {
    const slat = new Mesh(plate(width - 0.022, 0.0055, 0.002, 0.012), stuff.plastic);
    slat.position.set(0, (i - 2) * 0.0125, 0.01);
    slat.rotation.x = 0.5;
    group.add(slat);
  }
  return group;
}

/** The post between the windshield and your door. */
function pillar(layout: Layout, stuff: Stuff): Mesh {
  const { dashTop } = layout;
  const line = sheet(6, 12, (u, v) => {
    const y = -layout.height * 0.35 + v * (dashTop + 40 + layout.height * 0.35);
    const lean = ((dashTop - y) / layout.height) * 0.13 * layout.focal;
    const wide = 46 + 10 * v, x = -60 - lean + u * wide * 1.5 + (layout.kind === 'wide' ? 34 : -20);
    return inCar(layout, x, y, 0.8 - 0.05 * Math.sin(u * Math.PI));
  });
  return new Mesh(line, stuff.pad);
}
