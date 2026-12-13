/**
 * Models the whole car and writes the two shape files the page loads. After changing anything in
 * this folder run, from the project root: npx vite-node src/core/car/make/bake.ts
 */
import { writeFileSync } from 'node:fs';
import { buildBody } from './bodywork';
import { cabin } from './cabin';
import { fittings } from './fittings';
import { headLenses } from './lamps';
import { pack, type Item } from './pack';
import { inOrder } from './part';
import { caliper, wheel } from './wheel';

for (const level of ['low', 'high'] as const) {
  const fine = level === 'high', body = await buildBody(fine), extra = await fittings(fine), room = await cabin(fine);
  body.paint.add(extra.half.paint);
  body.solid.add(extra.half.solid).add(room.half);
  if (fine) {
    const lenses = headLenses();
    body.lamps.add(lenses.lamps);
    body.solid.add(lenses.solid);
  }
  const items: Item[] = [
    ...Object.entries(body).map(([name, part]) => ({ name, half: true, part })),
    { name: 'solid', half: false, part: extra.whole.solid.add(room.whole) },
    { name: 'wheel', half: false, part: await wheel(fine) },
  ];
  if (fine) items.push({ name: 'caliper', half: false, part: await caliper() });
  const full = items.filter(({ part }) => part.tri.length > 0);
  for (const { part } of full) await inOrder(part);

  const file = pack(full), copies = ({ name, half }: Item) => (half ? 2 : name === 'solid' ? 1 : 4);
  writeFileSync(new URL(`../shape-${level}.bin`, import.meta.url), file);
  console.log(`${level}: ${(file.length / 1024).toFixed(0)} KB, ${full.reduce((sum, i) => sum + (i.part.tri.length / 3) * copies(i), 0)} triangles`);
  console.log(full.map((i) => `  ${i.name} ${i.part.tri.length / 3} x${copies(i)}`).join('\n'));
}
