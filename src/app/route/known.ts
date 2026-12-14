/** Roads everyone knows, by name: the ones that ship with the page, and a few more. "Tail of the Dragon" should never end up in Iowa, or "Lombard Street" in London. */
import { builtInCurves } from '../../core/road';
import type { Place } from '../../core/road/places';

const FAMOUS: readonly [name: string, detail: string, lat: number, lon: number, country: string][] = [
  ['Lombard Street', 'San Francisco, California', 37.8021, -122.4188, 'US'],
  ['Snake Alley', 'Burlington, Iowa', 40.81185, -91.1048, 'US'],
  ['Stelvio Pass', 'Italy', 46.5297, 10.4518, 'IT'],
  ['Trollstigen', 'Norway', 62.4571, 7.6661, 'NO'],
];
export const knownRoads: readonly Place[] = [
  ...builtInCurves.map(({ name, place, at }) => ({ name, detail: place, ...at, isRoad: true })),
  ...FAMOUS.map(([name, detail, lat, lon, country]) => ({ name, detail, lat, lon, country, isRoad: true })),
];

const SMALL = new Set(['the', 'of', 'a', 'and']);
const words = (text: string) => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter((word) => word && !SMALL.has(word));

/** Those with every typed word in their name, also while the last one is still being typed. `sure` when that's the whole name, road number aside. */
export function matchKnown(text: string, roads = knownRoads): { places: Place[]; sure: boolean } {
  const typed = words(text);
  if (typed.join('').length < 4) return { places: [], sure: false };
  const places = roads.filter(({ name }) => typed.every((word, i) => words(name).some((one) => one === word || (i === typed.length - 1 && one.startsWith(word)))));
  const sure = places.length === 1 && places[0].name.split(',').some((part) => words(part).length > 1 && words(part).every((word) => typed.includes(word)));
  return { places, sure };
}
