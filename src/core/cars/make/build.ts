/**
 * Builds the list of cars people can look up. From the project root: npx vite-node src/core/cars/make/build.ts <folder>
 * The folder keeps the raw answers between runs. Without one it uses the system's temporary folder.
 */
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { BodyShape } from '..';
import { MAKES } from './nameplates';
import { LAST, plateOf, readRows, type Row } from './rows';

type Body = 'sedan' | 'coupe' | 'convertible' | 'hatchback' | 'wagon' | 'suv' | 'van' | 'pickup';

const rows = await readRows(process.argv.find((a, i) => i > 1 && !a.startsWith('-') && !a.endsWith('.ts')) ?? join(tmpdir(), 'canadian-vehicle-specifications'));

// Names that only ever were one thing, whatever word the data has for it that year.
const TRUCKS = /^(F-\d50|Ranger|Tacoma|Tundra|Silverado|Sierra|Colorado|Canyon|Dakota|Frontier|Titan|Ridgeline|Gladiator|Maverick|Santa Cruz|Cybertruck|R1T|Avalanche|S-10|Sonoma|B-Series|Baja|Equator|H3T|H2 SUT|Explorer Sport Trac|Mark LT|Blackwood|Escalade EXT|Hombre)/;
const VANS = /^(Sienna|Odyssey|Caravan|Grand Caravan|Town & Country|Sedona|Carnival|Quest|Montana|Venture|Uplander|Windstar|Freestar|Entourage|Routan|Relay|Terraza|Silhouette|MPV|Astro|Safari|EuroVan|Express|Savana|Transit|E-Transit|E-\d50|ProMaster|Cargo Van|Sprinter|NV\d|Metris|ID\. Buzz)/;

function bodyOf({ model, tall, length }: Row, name: string): Body | undefined {
  if (/CHASSIS|CUTAWAY/.test(model)) return undefined;
  if (TRUCKS.test(name) && !/MAXI|RAM \d500 (VAN|WAGON)/.test(model)) return 'pickup';
  if (VANS.test(name) || /MAXIVAN|MAXIWAGON|RAM \d500 (VAN|WAGON)/.test(model)) return 'van';
  if (/P\/U|PICKUP|[LSM]\/BOX|-FT BOX|\bCAB (?!CHASSIS)|CREW ?MAX|SUPERCREW|CREWCAB|CYBERTRUCK/.test(model) && !/MINIVAN|PASSENGER|CARGO/.test(model)) return 'pickup';
  if (/\bVAN\b|MINIVAN|CARGO/.test(model)) return 'van';
  if (name === '500') return /CABRIO|CONV|500C/.test(model) ? 'convertible' : 'hatchback';
  if (name === 'Mustang' && !/CONV/.test(model)) return 'coupe';
  if (/\bCONV(ERTIBLE)?\b|CABRIO|ROADSTER|SPYDER|SPIDER|SOFT TOP|TARGA/.test(model)) return 'convertible';
  if (/COUPE|KOUP/.test(model) && !/GRAN ?COUPE|4DR|SUV/.test(model)) return 'coupe';
  if (/\bSUV\b|\bCUV\b|CROSSOVER/.test(model)) return 'suv';
  if (/WAGON|AVANT|TOURER|SPORTCROSS|SPORTWAGON/.test(model)) return 'wagon';
  if (/HATCH|LIFTBACK|HATCBACK|\bHB\b|SPORTBACK|5 ?DR|3 ?DR/.test(model)) return 'hatchback';
  if (/SEDAN|4 ?DR COUPE|GRAN COUPE/.test(model)) return tall > 162 ? 'wagon' : 'sedan';
  if (/2 ?DR/.test(model)) return tall > 165 ? 'suv' : 'coupe';
  if (!tall || !length) return undefined;
  return tall > 168 && length > 500 && /SIENNA|CARAVAN|ODYSSEY|SEDONA|CARNIVAL|VOYAGER|QUEST|TRANSIT/.test(model) ? 'van' : tall > 158 ? 'suv' : 'sedan';
}

const cabOf = (model: string) =>
  /CREW|QUAD|DOUBLE|SUPERCREW|MEGA|CREWMAX|4 ?DR|RIDGELINE|CYBERTRUCK|GLADIATOR|MAVERICK|SANTA CRUZ|R1T|AVALANCHE/.test(model) ? 'crew cab'
    : /EXT|SUPER ?CAB|SUPER CAB|KING|ACCESS|XTRA|CLUB|CAB PLUS/.test(model) ? 'extended cab' : /REG|SINGLE|STANDARD CAB/.test(model) ? 'regular cab' : 'crew cab';

const kindOf = (model: string) => /^500E/.test(model) ? 'electric' :
  /PHEV|PLUG|\bPRIME\b|ENERGI\b|4XE|RECHARGE|\d{3}E\b/.test(model) ? 'plug-in' : /HYBRID|HYDRID|\bHEV\b|FHEV|\d{3}H\b/.test(model) ? 'hybrid' : /\bB?EV\b|ELECTRIC|E-TRON/.test(model) ? 'electric' : '';

/** The nearest of the five models. Two-door cars and long fastbacks go with the sedan unless they're as short and tall as a Mini, big wagons with the suv. */
function shapeOf(body: Body, { length, tall }: Row): BodyShape {
  if (body === 'pickup' || body === 'van' || body === 'suv') return body;
  if (body === 'sedan') return 'sedan';
  if (body === 'coupe' || body === 'convertible') return length < 415 && tall > 136 ? 'hatch' : 'sedan';
  if (body === 'wagon') return length >= 440 ? 'suv' : 'hatch';
  return length > 470 && tall < 150 ? 'sedan' : tall >= 153 && length >= 445 ? 'suv' : 'hatch';
}

/** Cars that only ever ran on batteries. Their weight sits lower, so the list marks them. */
const BATTERY = /^(Model|Cybertruck|Leaf|Ariya|Bolt|Ioniq \d|EV\d|ID\.|e-|Q\d e-tron|SQ\d e-tron|RS e-tron|Mustang Mach-E|F-150 Lightning|E-Transit|bZ|Solterra|Trailseeker|Uncharted|Prologue|Lyriq|Optiq|Vistiq|Escalade IQ|Hummer EV|i\d$|iX|EQ|I-Pace|Taycan|RZ|GV60|EX\d0|EC40|EX\d\d$|MX-30|i-MiEV|Polestar [234]|R1|R2|Air|Gravity|VF|Ocean|Wagoneer S|Recon|Equinox EV|Blazer EV|Silverado EV)/;
const onBattery = (c: Car) => /electric/.test(c.name) || (BATTERY.test(c.name) && !/plug-in|hybrid/.test(c.name) && c.make !== 'Infiniti');

const middle = (v: number[]) => { const s = v.filter((n) => n > 0).sort((a, b) => a - b); return s[s.length >> 1] ?? 0; };
const SIZES = ['length', 'width', 'tall', 'wheelbase', 'mass', 'front'] as const;
type Sizes = Record<(typeof SIZES)[number], number>;

/** The real version closest to the middle of them all, so length and wheelbase always belong together. */
function typical(group: Row[]): Sizes {
  const mid = Object.fromEntries(SIZES.map((k) => [k, middle(group.map((r) => r[k]))])) as Sizes;
  const far = (r: Row) => Math.abs(r.length - mid.length) + 2 * Math.abs(r.wheelbase - mid.wheelbase) + Math.abs((r.tall || mid.tall) - mid.tall) + Math.abs((r.mass || mid.mass) - mid.mass) / 40;
  const best = group.reduce((a, b) => (far(b) < far(a) ? b : a));
  return Object.fromEntries(SIZES.map((k) => [k, best[k] || mid[k]])) as Sizes;
}

interface Car { make: string; name: string; rank: number; place: number; body: Body; shape: BodyShape; from: number; to: number; sizes: Sizes }

// Every version of a car in a year, under one name.
const groups = new Map<string, { plate: NonNullable<ReturnType<typeof plateOf>>; body: Body; extra: string; years: Map<number, Row[]> }>();
const missed = new Map<string, number>();
for (const row of rows) {
  const plate = plateOf(row), body = plate && bodyOf(row, plate.name);
  if (!plate || !body || !row.length || !row.wheelbase) {
    missed.set(`${row.make} ${row.model}`, (missed.get(`${row.make} ${row.model}`) ?? 0) + 1);
    continue;
  }
  const kind = kindOf(row.model);
  const extra = [kind, body === 'pickup' ? cabOf(row.model) : '', body === 'suv' && /\b[23] ?DR/.test(row.model) ? '2-door' : ''].filter(Boolean).join(' '), key = [plate.make, plate.name, body, extra].join('|');
  if (!groups.has(key)) groups.set(key, { plate, body, extra, years: new Map() });
  const { years } = groups.get(key)!;
  years.set(row.year, [...(years.get(row.year) ?? []), row]);
}

// The same car may be called a wagon one year and an SUV the next. If no year has both, it is one car.
const loose: Body[] = ['suv', 'wagon', 'hatchback', 'sedan'];
for (const [key, small] of groups) for (const [other, big] of groups) {
  if (key === other || small.plate.make !== big.plate.make || small.plate.name !== big.plate.name || small.extra !== big.extra || small.years.size > big.years.size) continue;
  if (!loose.includes(small.body) || !loose.includes(big.body) || [...small.years.keys()].some((y) => big.years.has(y)) || !groups.has(key) || !groups.has(other)) continue;
  for (const [year, list] of small.years) big.years.set(year, list);
  groups.delete(key);
}

/** Short beds are what most crew cabs have, so those speak for them. */
const common = (list: Row[], extra: string) => {
  const short = list.filter((r) => /S\/BOX|5\.[0-9]-FT/.test(r.model));
  return /crew cab/.test(extra) && short.length ? short : list;
};

/** The most common version of a car first. */
const ORDER: Body[] = ['sedan', 'suv', 'van', 'pickup', 'hatchback', 'wagon', 'coupe', 'convertible'], CABS = ['crew', 'extended', 'regular'];
const place = (body: Body, extra: string) => (/hybrid|plug-in|electric/.test(extra) ? 100 : 0) + ORDER.indexOf(body) * 10 + Math.max(0, CABS.findIndex((c) => extra.includes(c)));

/** Too little has changed for anybody to notice. */
const same = (a: Sizes, b: Sizes) =>
  Math.abs(a.length - b.length) <= 4 && Math.abs(a.wheelbase - b.wheelbase) <= 2 && Math.abs(a.tall - b.tall) <= 4 && Math.abs(a.width - b.width) <= 4 && Math.abs(a.mass / b.mass - 1) < 0.07;

// Saying how many doors only helps where there is a choice.
for (const group of groups.values()) {
  const { make, name } = group.plate, choice = [...groups.values()].some((g) => g.plate.make === make && g.plate.name === name && g.body === 'suv' && !g.extra);
  if (!choice) group.extra = group.extra.replace('2-door', '').trim();
}

const cars: Car[] = [], bodies = new Map<string, Set<Body>>();
for (const { plate, body } of groups.values()) {
  const id = `${plate.make} ${plate.name}`;
  bodies.set(id, (bodies.get(id) ?? new Set()).add(body));
}
const WORDS: Record<Body, string> = { sedan: 'sedan', coupe: 'coupe', convertible: 'convertible', hatchback: 'hatchback', wagon: 'wagon', suv: 'SUV', van: 'van', pickup: '' };
for (const { plate, body, extra, years } of groups.values()) {
  const whole = [...years.values()].flat(), usual = typical(whole), several = bodies.get(`${plate.make} ${plate.name}`)!.size > 1;
  const words = extra.replace(/^(hybrid|plug-in|electric)/, (w) => (new RegExp(w === 'electric' ? 'EV|e-|ID|Electric|Leaf|i\\d|iX|EQ|Model|Bolt|Ioniq \\d' : w, 'i').test(plate.name) ? '' : w)).trim();
  const name = [plate.name, words, several ? WORDS[body] : ''].filter(Boolean).join(' ');
  const runs: Car[] = [];
  for (const [year, list] of [...years].sort(([a], [b]) => a - b)) {
    const sizes = typical(common(list, extra));
    // A number the data leaves out comes from the same car in other years.
    for (const k of SIZES) sizes[k] ||= usual[k];
    if (!sizes.mass || !sizes.tall || !sizes.width) continue;
    const last = runs.at(-1), before = runs.at(-2);
    if (last && year - last.to <= 2 && same(last.sizes, sizes)) last.to = year;
    // One odd year between two that agree is a slip in the data.
    else if (last && before && last.from === last.to && year - last.to === 1 && same(before.sizes, sizes)) {
      before.to = year;
      runs.pop();
    } else runs.push({ make: plate.make, name, rank: plate.rank, place: place(body, extra), body, shape: shapeOf(body, { ...list[0], ...sizes }), from: year, to: year, sizes });
  }
  cars.push(...runs);
}

// One line for each make, one for each name, then each run of years. ../list.ts reads it back.
const SHAPES: BodyShape[] = ['hatch', 'sedan', 'suv', 'pickup', 'van'];
const lines: string[] = [];
const grouped = (list: Car[], by: (c: Car) => string) => {
  const out = new Map<string, Car[]>();
  for (const c of list) out.set(by(c), [...(out.get(by(c)) ?? []), c]);
  return out;
};
for (const [make, list] of grouped(cars, (c) => c.make)) {
  lines.push(`=${make}`);
  for (const [name, runs] of grouped(list.sort((a, b) => a.rank - b.rank || a.place - b.place), (c) => c.name)) {
    lines.push([name, runs[0].rank, ...runs.map((r) =>
      [SHAPES.indexOf(r.shape) + (onBattery(r) ? SHAPES.length : 0), r.from - 2000, r.to - r.from, ...SIZES.map((k) => (k === 'mass' ? Math.round(r.sizes[k] / 10) : Math.round(r.sizes[k])))].join(' '))].join('|'));
  }
}
const text = lines.join('\n'), file = gzipSync(text, { level: 9 });
writeFileSync(new URL('../list.bin', import.meta.url), file);

const ours = new Set(Object.values(MAKES).flatMap((m) => m.from));
const top = [...missed].filter(([m]) => [...ours].some((make) => m.startsWith(make))).sort((a, b) => b[1] - a[1]);
console.log(`${new Set(cars.map((c) => `${c.make} ${c.name}`)).size} cars, ${cars.length} runs of years, ${(file.length / 1024).toFixed(0)} KB, up to ${LAST}`);
console.log(`left out ${[...missed.values()].reduce((a, b) => a + b, 0)} of ${rows.length} rows, from makes we list: ${top.slice(0, 60).map(([m, n]) => `${m} (${n})`).join(', ')}`);
