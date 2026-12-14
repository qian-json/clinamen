/** Finds cars from what people really type: "civic", "2015 f150", "rav 4", "chevy silverado", "tesla 3". */
import type { OwnCar } from '.';
import { middleHeight } from './heights';
import { loadList, type Listed, type Run } from './list';

const MOST = 8;

/** Other words for a make. */
const ALSO: Record<string, string[]> = {
  Chevrolet: ['chevy', 'chev'], Volkswagen: ['vw', 'volkswagon'], 'Mercedes-Benz': ['merc', 'benz', 'mb'], BMW: ['beemer', 'bimmer'], Mitsubishi: ['mitsu'],
  Cadillac: ['caddy'], 'Land Rover': ['landrover'], Subaru: ['subie'], Toyota: ['yota'], Ram: ['dodge'],
};
/** Other words for a kind of car, and whether a shape is what they mean. */
const KINDS: Record<string, (r: Run, name: string) => boolean> = {
  truck: (r) => r.shape === 'pickup', pickup: (r) => r.shape === 'pickup', minivan: (r) => r.shape === 'van', van: (r) => r.shape === 'van', suv: (r) => r.shape === 'suv',
  crossover: (r) => r.shape === 'suv', ev: (r) => r.electric, electric: (r) => r.electric, phev: (_r, n) => /plug-in/.test(n), prime: (_r, n) => /plug-in/.test(n),
  hatch: (_r, n) => /hatchback/.test(n), wagon: (_r, n) => /wagon/.test(n), coupe: (_r, n) => /coupe/.test(n), sedan: (r, n) => r.shape === 'sedan' && !/coupe|convertible/.test(n),
};
/** Words in a name that nobody needs to type, or that say which version it is. */
const VERSION = /^(sedan|coupe|convertible|hatchback|wagon|suv|van|hybrid|plug|in|plugin|electric|crew|extended|regular|cab|2|door|2door)$/;

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const squash = (s: string) => plain(s).replace(/[^a-z0-9]/g, '');
const split = (s: string) => plain(s).replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(Boolean);

/** Number of letters to change, add, drop or swap, giving up above `most`. */
function slips(a: string, b: string, most: number) {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let before: number[] = [], row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, before[j - 2] + 1);
      next.push(d);
    }
    [before, row] = [row, next];
  }
  return row[b.length];
}

/** How well a typed word fits a word in a name, 0 to 1. */
function fit(typed: string, word: string) {
  if (typed === word) return 1;
  if (typed.length > 1 && word.startsWith(typed)) return 0.72 + 0.2 * (typed.length / word.length);
  if (typed.replace(/\D/g, '') !== word.replace(/\D/g, '')) return 0;
  const most = typed.length >= 7 ? 2 : typed.length >= 4 ? 1 : 0, wrong = most ? slips(typed, word, most) : 1;
  return wrong <= most ? 0.8 - 0.15 * wrong : 0;
}

/** A typed word with how well it fits every word any car's name has, worked out once. */
interface Typed { word: string; fits: Map<string, number>; /** Long words say more: in "civic lx" it's the Civic that counts. */ weight: number }
function asTyped(word: string, every: Set<string>): Typed {
  const fits = new Map<string, number>();
  for (const w of every) {
    const f = fit(word, w);
    if (f > 0) fits.set(w, f);
  }
  return { word, fits, weight: Math.min(6, word.length) };
}
const best = ({ fits }: Typed, words: string[]) => words.reduce((top, w) => Math.max(top, fits.get(w) ?? 0), 0);

interface Words { car: Listed; make: string[]; name: string[]; whole: string; version: string[] }
function wordsOf(car: Listed): Words {
  const all = split(car.name), name = all.filter((w, i) => i === 0 || !VERSION.test(w)), whole = name.join('');
  const make = [...split(car.make), squash(car.make), ...(ALSO[car.make] ?? [])];
  return { car, make, name, whole, version: all.filter((w) => !name.includes(w)) };
}

/** A 3 Series is sold as a 328i, a C-Class as a C300 and an RX as an RX350. */
function byEngine(typed: string, [first, second]: string[]) {
  if (second === 'series') return /^\d{3}[a-z]*$/.test(typed) && typed[0] === first;
  if (second !== undefined && second !== 'class') return false;
  return /^[a-z]+$/.test(first) && typed.startsWith(first) && /^\d{2,4}[a-z]?$/.test(typed.slice(first.length));
}

/** How well a car fits what was typed, 0 when it doesn't, and whether its own name was part of that or only its make or kind. */
function score({ car, make, name, whole, version }: Words, typed: Typed[]) {
  let sum = 0, all = 0, named = 0;
  const used = new Set<string>();
  for (const one of typed) {
    const { word, fits, weight } = one, asWhole = fits.get(whole) ?? 0, asName = best(one, name), asMake = best(one, make), asVersion = best(one, version);
    const engine = byEngine(word, name) ? 0.9 : 0;
    const top = Math.max(asWhole, asName, engine), other = Math.max(asMake * 0.8, asVersion * 0.6, KINDS[word]?.(car.runs[0], car.name) ? 0.6 : 0);
    all += weight;
    sum += Math.max(top, other) * weight;
    if (top > 0 && top >= other) {
      named++;
      (asWhole >= asName || engine ? name : name.filter((w) => fits.get(w) === asName)).forEach((w) => used.add(w));
    }
  }
  if (sum === 0) return { score: 0, named: false };
  const left = named ? name.filter((w) => !used.has(w)).length / name.length : 0;
  return { score: sum / all - 0.12 * left - 0.015 * version.length, named: named > 0 };
}

const YEAR = /^(19[89]\d|20[0-4]\d)$/;
/** The year somebody typed, taken out of the words. Two figures count only when they can't be a name. */
function takeYear(words: string[], names: Set<string>) {
  const i = words.findIndex((w) => YEAR.test(w)), short = i < 0 && words.length > 1 ? words.findIndex((w) => /^[012]\d$/.test(w) && !names.has(w)) : -1;
  const at = i < 0 ? short : i;
  if (at < 0) return undefined;
  const [word] = words.splice(at, 1);
  return word.length === 2 ? 2000 + Number(word) : Number(word);
}

/** "rav 4", "f 150", "cr v" and "land rover" are one word to us. */
function together(typed: string[], whole: Set<string>) {
  const out: string[] = [];
  for (const word of typed) {
    const last = out.at(-1);
    if (last && whole.has(last + word)) out[out.length - 1] = last + word;
    else out.push(word);
  }
  return out;
}

let known: Promise<{ words: Words[]; names: Set<string>; whole: Set<string>; every: Set<string> }> | undefined;
const prepare = () => (known ??= loadList().then((list) => {
  const words = list.map(wordsOf);
  const all = (of: (w: Words) => string[]) => new Set(words.flatMap(of));
  return { words, names: all((w) => w.name), whole: all((w) => [w.whole, ...w.make]), every: all((w) => [w.whole, ...w.name, ...w.make, ...w.version]) };
}).catch((problem) => {
  known = undefined;
  throw problem;
}));

/**
 * The cars that fit best, at most 8. A year picks that year's car. Without one the newest of each comes
 * first. Nothing found, or nothing typed, is an empty list. Rejects only when the list can't be loaded.
 */
export async function findCars(text: string): Promise<OwnCar[]> {
  const typed = split(text);
  if (!typed.length) return [];
  const { words, names, whole, every } = await prepare(), year = takeYear(typed, names);
  if (!typed.length) return [];

  // Trims, colours and other words no car here has say nothing.
  const said = together(typed, whole).map((word) => asTyped(word, every)).filter(({ word, fits }) => fits.size > 0 || word in KINDS || words.some(({ name }) => byEngine(word, name)));
  const found = words.map((w, place) => ({ w, place, ...score(w, said) })).filter((f) => f.score > 0.35);
  const top = Math.max(...found.map((f) => f.score));
  const runs = found.filter((f) => f.score > top - 0.3).flatMap(({ w: { car }, place, score }) => {
    const near = car.runs.map((run) => ({ car, run, place, score, off: year === undefined ? 0 : Math.max(0, run.from - year, year - run.to) }));
    if (year === undefined) return near.reverse().map((r, age) => ({ ...r, age }));
    // Only the run that covers the year, or the nearest one.
    return near.sort((a, b) => a.off - b.off).slice(0, 1).map((r) => ({ ...r, score: r.score - Math.min(0.5, r.off * 0.08), age: 0 }));
  });
  // If that year exists, nobody wants its neighbours.
  const exact = runs.some((r) => r.off === 0 && r.score > top - 0.1) ? runs.filter((r) => r.off === 0) : runs;
  const order = (a: (typeof runs)[number], b: (typeof runs)[number]) =>
    Math.round((b.score - a.score) * 20) || a.age - b.age || a.car.rank - b.car.rank || (year === undefined ? b.run.to - a.run.to : 0) || a.place - b.place;
  exact.sort(order);
  if (!found.some((f) => f.named && f.score > top - 0.1)) {
    // Only a make or a kind of car: one of each name first, then the rest.
    const seen = new Set<string>(), firsts = exact.filter(({ car }) => !seen.has(`${car.make} ${car.rank}`) && seen.add(`${car.make} ${car.rank}`));
    exact.splice(0, exact.length, ...firsts, ...exact.filter((r) => !firsts.includes(r)));
  }
  return exact.slice(0, MOST).map(({ car, run, off }) => asOwn(car, run, year !== undefined && off === 0 ? year : undefined));
}

/** What to assume when the data doesn't say how the weight is spread: the middle of each shape's cars. */
const FRONT = { hatch: 0.6, sedan: 0.6, suv: 0.57, pickup: 0.58, van: 0.56 };

function asOwn({ make, name }: Listed, run: Run, year?: number): OwnCar {
  // "Polestar 2" and "Ram 1500" already say who made them.
  const full = name.startsWith(make) ? name : `${make} ${name}`, tall = run.tall / 100;
  return {
    name: year ? `${year} ${full}` : `${full}, ${run.from === run.to ? run.from : `${run.from} to ${run.to}`}`,
    shape: run.shape,
    spec: {
      length: run.length / 100, width: run.width / 100, tall, wheelbase: run.wheelbase / 100, mass: run.mass,
      frontShare: run.front ? run.front / 100 : run.electric ? 0.49 : FRONT[run.shape], height: middleHeight(tall, run.shape, run.electric),
    },
  };
}
