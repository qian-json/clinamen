/**
 * Our curve speeds next to the ones on real yellow signs. README.md in this folder has the rules, which came first.
 *
 *   npx vite-node src/core/sim/check/signs.ts <folder for the map data>
 *
 * The first run asks for the signs one question at a time and keeps the answers in that folder. The roads in Utah come
 * from the same map tiles as the site's. Nothing here is part of the site.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { report, type Compared } from './compare';
import { mapped } from './mapped';
import { surveyed } from './utah';

const folder = process.argv[2];
if (!folder) throw new Error('Say where to keep the map data.');
mkdirSync(folder, { recursive: true });

const SOURCE =
  'Road shapes, and the signs in Vermont and Pennsylvania: © OpenStreetMap contributors, openstreetmap.org/copyright. ' +
  'Signs in Utah: Sign Faces, Utah Department of Transportation, surveyed in 2023, for information only and without warranty. ' +
  'Read on 14 December 2026. This file is derived from OpenStreetMap data and shared under the Open Database License 1.0.';
const byPlace = (a: Compared, b: Compared): number => a.place.localeCompare(b.place) || a.id.localeCompare(b.id);

const [utah, osm] = [await surveyed(folder), await mapped(folder)];
console.log(report('Utah survey', utah));
console.log(report('OpenStreetMap', osm));
const keep = { source: SOURCE, utah: { ...utah, compared: utah.compared.sort(byPlace) }, openStreetMap: { ...osm, compared: osm.compared.sort(byPlace) } };
writeFileSync(new URL('./signs.json', import.meta.url), `${JSON.stringify(keep, null, 1)}\n`);
