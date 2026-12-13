/**
 * Turns "Duluth" or a street name into spots on the map.
 *
 * VersaTiles does the work. Its search is free, has no key, and is meant for searching while you type.
 * The public Photon server is the spare, for finished searches only: it runs the same software but locks
 * people out for minutes after a few quick searches. What someone types goes to these two and nowhere else.
 */
import type { LatLon } from './geo';
import { eitherOf, fetchJson, pause, RoadError, timeLimit, unlessStopped } from './net';

export interface Place extends LatLon {
  name: string;
  /** Where it is, like "Vermont, United States". */
  detail: string;
  /** True when the result is itself a road, so it's worth snapping to straight away. */
  isRoad: boolean;
}

export interface SearchOptions {
  signal?: AbortSignal;
  /** Set this when searching on each keystroke. It keeps the spare out of it. */
  typing?: boolean;
  /** Prefer results near here. Only pass a spot the person is already looking at on the map. */
  near?: LatLon;
  limit?: number;
}

const VERSA_TILES = 'https://geocode.versatiles.org/api';
const PHOTON = 'https://photon.komoot.io/api/';
/** Once Photon refuses, asking again only keeps the door shut longer. */
const PHOTON_REST = 5 * 60_000;
let photonFreeAt = 0;

const answers = new Map<string, Promise<Place[]>>();

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const word = (value: unknown) => (typeof value === 'string' ? value : '');
const unique = (words: string[]) => words.filter((w, i) => w && words.indexOf(w) === i);

/** Both servers answer in the same format. */
export function readPlaces(answer: unknown): Place[] {
  const features = isObject(answer) && Array.isArray(answer.features) ? answer.features : [];
  return features.flatMap((feature): Place[] => {
    const about = isObject(feature) && isObject(feature.properties) ? feature.properties : null;
    const spot = isObject(feature) && isObject(feature.geometry) && Array.isArray(feature.geometry.coordinates) ? feature.geometry.coordinates : [];
    const [lon, lat] = spot.map(Number);
    const name = word(about?.name) || [word(about?.housenumber), word(about?.street)].filter(Boolean).join(' ') || word(about?.postcode);
    if (!about || !name || !Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    const detail = unique([word(about.city) || word(about.county), word(about.state), word(about.country)].filter((w) => w !== name));
    return [{ name, detail: detail.join(', '), lat, lon, isRoad: about.osm_key === 'highway' }];
  });
}

/** The same street often comes back once per block. Keep the first of each. */
function withoutRepeats(places: readonly Place[]): Place[] {
  const seen = new Set<string>();
  return places.filter((p) => {
    const key = `${p.name}|${p.detail}`;
    return !seen.has(key) && !!seen.add(key);
  });
}

async function ask(query: string, { typing, near, limit = 6 }: SearchOptions, signal: AbortSignal): Promise<Place[]> {
  const params = new URLSearchParams({ q: query, limit: `${limit * 2}`, lang: 'en' });
  if (near) {
    // Rounded to about 10 km. Plenty for "which Main Street", and no more exact than it needs to be.
    params.set('lat', near.lat.toFixed(1));
    params.set('lon', near.lon.toFixed(1));
  }
  const find = async (server: string) =>
    withoutRepeats(readPlaces(await fetchJson(`${server}?${params}`, { signal, tries: 1 }))).slice(0, limit);
  if (typing) return find(VERSA_TILES);
  const spare = async () => {
    if (Date.now() < photonFreeAt) throw new RoadError('busy');
    try {
      return await find(PHOTON);
    } catch (error) {
      photonFreeAt = Date.now() + PHOTON_REST;
      throw error;
    }
  };
  return eitherOf(() => find(VERSA_TILES), spare, 3000);
}

/** Finds places by name. An empty list means nothing matched. Failures are a RoadError you can show. */
export function searchPlace(text: string, options: SearchOptions = {}): Promise<Place[]> {
  const query = text.trim().replace(/\s+/g, ' ').slice(0, 120);
  if (!query) return Promise.resolve([]);
  if (options.signal?.aborted) return Promise.reject(new RoadError('stopped'));
  const spot = options.near ? `${options.near.lat.toFixed(1)},${options.near.lon.toFixed(1)}` : '';
  const key = `${query.toLowerCase()}|${spot}|${options.typing ? 'typing' : 'done'}|${options.limit ?? ''}`;
  let answer = answers.get(key);
  if (!answer) {
    answer = timeLimit(8000, undefined, (signal) => ask(query, options, signal));
    answer.catch(() => answers.delete(key));
    answers.set(key, answer);
    if (answers.size > 50) answers.delete(answers.keys().next().value!);
  }
  return unlessStopped(answer, options.signal);
}

/** Chinese, Japanese and Korean say a lot in two letters. Elsewhere, two letters match half the world. */
const worthAsking = (text: string) => text.length >= (/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u.test(text) ? 2 : 3);
/** Milliseconds without a keystroke before asking, and the least time between two requests. */
const QUIET = 350;
const APART = 1200;
/** If that failed and they've really stopped typing, try once more, properly, before saying so. */
const BEFORE_RETRY = 1500;

/**
 * A search box's helper: call `input` on every keystroke. It waits for a short pause in typing, keeps
 * requests well apart, and drops answers that arrive after the text has changed. `fail` is only called
 * once they've stopped typing and neither server answers, so leave the last results up until then.
 */
export function typeAhead(show: (places: Place[], text: string) => void, fail: (error: RoadError) => void = () => {}) {
  let timer = 0;
  let lastAsked = -Infinity;
  let current = new AbortController();

  async function look(text: string, near: LatLon | undefined, signal: AbortSignal): Promise<void> {
    lastAsked = Date.now();
    try {
      let places = await searchPlace(text, { typing: true, near, signal }).catch(() => null);
      if (!places && !signal.aborted) {
        await pause(BEFORE_RETRY);
        places = await searchPlace(text, { near, signal });
      }
      if (places && !signal.aborted) show(places, text);
    } catch (error) {
      if (!signal.aborted) fail(error as RoadError);
    }
  }

  return {
    input(text: string, near?: LatLon): void {
      this.stop();
      if (!worthAsking(text.trim())) return show([], text);
      const { signal } = (current = new AbortController());
      timer = setTimeout(() => void look(text, near, signal), Math.max(QUIET, lastAsked + APART - Date.now())) as unknown as number;
    },
    stop(): void {
      clearTimeout(timer);
      current.abort();
    },
  };
}
