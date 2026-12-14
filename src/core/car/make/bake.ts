/**
 * Models the cars and writes the shape files the page loads, two for each shape. After changing
 * anything in this folder run, from the project root: npx vite-node src/core/car/make/bake.ts
 * Name one or more shapes to bake only those. Takes about a minute each.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { BodyShape } from '../../cars';
import type { Measures } from '../types';
import { buildBody } from './bodywork';
import { cabin } from './cabin';
import type { Design } from './design';
import { hatch } from './designs/hatch';
import { pickup } from './designs/pickup';
import { sedan } from './designs/sedan';
import { suv } from './designs/suv';
import { van } from './designs/van';
import { fittings } from './fittings';
import { headLenses } from './lamps';
import { modelOf } from './model';
import { measure } from './measure';
import { pack, type Item } from './pack';
import { inOrder } from './part';
import { caliper, wheel } from './wheel';

const designs: Record<BodyShape, Design> = { hatch, sedan, suv, pickup, van };
/** Sizes the page needs before a shape has loaded. */
const sizesFile = new URL('../shapes/sizes.json', import.meta.url);
const sizes: Partial<Record<BodyShape, Measures>> = existsSync(sizesFile) ? JSON.parse(readFileSync(sizesFile, 'utf8')) : {};
const wanted = process.argv.slice(2).filter((name) => name in designs) as BodyShape[];

for (const name of wanted.length ? wanted : (Object.keys(designs) as BodyShape[])) {
  const design = designs[name], model = modelOf(design);
  sizes[name] = measure(model);
  writeFileSync(sizesFile, JSON.stringify(sizes));
  for (const level of ['low', 'high'] as const) {
    const fine = level === 'high', body = await buildBody(model, fine), extra = await fittings(model, fine), room = await cabin(model, fine);
    body.paint.add(extra.half.paint);
    body.solid.add(extra.half.solid).add(room.half);
    if (fine) {
      const lenses = headLenses(model);
      body.lamps.add(lenses.lamps);
      body.solid.add(lenses.solid);
    }
    const items: Item[] = [
      ...Object.entries(body).map(([part, half]) => ({ name: part, half: true, part: half })),
      { name: 'solid', half: false, part: extra.whole.solid.add(room.whole) },
      { name: 'wheel', half: false, part: await wheel(design, fine) },
    ];
    if (fine) items.push({ name: 'caliper', half: false, part: await caliper(design) });
    const full = items.filter(({ part }) => part.tri.length > 0);
    for (const { part } of full) await inOrder(part);

    const file = pack(full), copies = (i: Item) => (i.half ? 2 : i.name === 'solid' ? 1 : 4);
    writeFileSync(new URL(`../shapes/${name}-${level}.bin`, import.meta.url), file);
    const triangles = full.reduce((sum, i) => sum + (i.part.tri.length / 3) * copies(i), 0);
    console.log(`${name} ${level}: ${(file.length / 1024).toFixed(0)} KB, ${triangles} triangles (${full.map((i) => `${i.name} ${i.part.tri.length / 3}`).join(', ')})`);
  }
}
