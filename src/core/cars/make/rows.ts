/** Asks for the Canadian Vehicle Specifications, one request a year, and keeps the answers so it never asks twice. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAKES } from './nameplates';

const SERVICE = 'https://vpic.nhtsa.dot.gov/api/vehicles/GetCanadianVehicleSpecifications/';
export const FIRST = 2000, LAST = 2027;
/** Seconds between requests. */
const PAUSE = 5;

/** One version of one car in one year. Centimetres and kilograms, 0 when the data leaves it out. */
export interface Row {
  year: number;
  make: string;
  /** The data's own model name, in capitals. */
  model: string;
  length: number;
  width: number;
  tall: number;
  wheelbase: number;
  mass: number;
  /** Percent of the weight on the front wheels. */
  front: number;
  track: number;
}

interface Answer { Results: { Specs: { Name: string; Value: string | null }[] }[] }

export async function readRows(folder: string): Promise<Row[]> {
  mkdirSync(folder, { recursive: true });
  const rows: Row[] = [];
  for (let year = FIRST; year <= LAST; year++) {
    const file = join(folder, `${year}.json`);
    if (!existsSync(file)) {
      const answer = await fetch(`${SERVICE}?year=${year}&make=&model=&units=&format=json`);
      if (!answer.ok) throw new Error(`${year}: ${answer.status}`);
      writeFileSync(file, await answer.text());
      await new Promise((done) => setTimeout(done, PAUSE * 1000));
    }
    const { Results } = JSON.parse(readFileSync(file, 'utf8')) as Answer;
    for (const { Specs } of Results) {
      const say = Object.fromEntries(Specs.map((s) => [s.Name, s.Value ?? ''])), n = (key: string) => Number.parseFloat(say[key]) || 0;
      const tracks = [n('TWF'), n('TWR')].filter((v) => v > 0);
      rows.push({
        year, make: say.Make, model: say.Model.toUpperCase().trim(), length: n('OL'), width: n('OW'), tall: n('OH'), wheelbase: n('WB'), mass: n('CW'),
        front: /^\d+\/\d+$/.test(say.WD) ? n('WD') : 0, track: tracks.length ? tracks.reduce((a, b) => a + b) / tracks.length : 0,
      });
    }
  }
  return rows;
}

const squash = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
interface Plate { make: string; name: string; from: string[]; rank: number }
const plates = Object.entries(MAKES).flatMap(([make, { from, names }]) =>
  names.split(', ').map((entry, rank): Plate & { starts: string[] } => {
    const [name, others] = entry.split('=');
    return { make, name, from, rank, starts: others ? others.split('/').map(squash) : [squash(name)] };
  }))
  .flatMap(({ starts, ...plate }) => starts.map((start) => ({ ...plate, start })))
  // "Corolla Cross" before "Corolla".
  .sort((a, b) => b.start.length - a.start.length);

/** German makes put the engine where others put the name. */
function family(make: string, model: string) {
  if (make === 'BMW') {
    const electric = /\bI[34578X]\b/.exec(model), number = /^(?:ACTIVEHYBRID ?)?(\d)(?:\d\d|[ -]SERIES)/.exec(model);
    if (electric) return electric[0];
    if (number) return `${number[1]} SERIES`;
  }
  if (make.startsWith('MERCEDES')) {
    const name = model.replace(/^AMG (?!GT)/, ''), letters = /^([A-Z]+)(?:[ -]CLASS| ?\d|$| )/.exec(name)?.[1] ?? '';
    const known: Record<string, string> = { C: 'C-CLASS', E: 'E-CLASS', S: 'S-CLASS', A: 'A-CLASS', B: 'B-CLASS', G: 'G-CLASS', ML: 'M-CLASS', M: 'M-CLASS', R: 'R-CLASS' };
    return known[letters] ?? (letters.length <= 3 && letters !== 'AMG' ? letters : name);
  }
  if (/SPORT TRAC/.test(model)) return 'EXPLORER SPORT TRAC';
  return model;
}

/** The name this row's car is sold under, or undefined if we leave it out. */
export function plateOf({ make, model }: Row): Plate | undefined {
  const name = squash(family(make, model));
  return plates.find((p) => p.from.includes(make) && name.startsWith(p.start));
}
