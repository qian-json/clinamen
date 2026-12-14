import { afterEach, describe, expect, it, vi } from 'vitest';
import { flatGrid, TILE_UNITS, toLatLon, toUnits, type LatLon, type Point } from '../src/core/road/geo';
import { keepsLeft } from '../src/core/road/leftHand';
import { milesAt, milesIn } from '../src/core/road/miles';
import { listen } from '../src/core/road/map/gestures';
import { cutCurve, pickRoad } from '../src/core/road/pick';
import { readPlaces, searchPlace, typeAhead } from '../src/core/road/places';
import { onMap } from '../src/core/road/realCurve';
import { cutAtUTurns, cutToTile, isRing } from '../src/core/road/tiles';
import { readTile } from '../src/core/road/vectorTile';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// A tiny tile writer, so the tests can serve roads whose true shape is known.
const varint = (n: number): number[] => (n < 128 ? [n] : [(n % 128) + 128, ...varint(Math.floor(n / 128))]);
const field = (id: number, body: number[]) => [...varint(id * 8 + 2), ...varint(body.length), ...body];
const words = (value: string) => [...new TextEncoder().encode(value)];
const zigzag = (n: number) => varint(n < 0 ? -2 * n - 1 : 2 * n);

interface FakeRoad {
  kind: string;
  name: string;
  oneWay?: boolean;
  /** In map units. */
  points: Point[];
}

function layer(name: string, roads: FakeRoad[], column: number, row: number): number[] {
  const features = roads.flatMap(({ points }, i) => {
    const flat = points.map((p) => ({ x: Math.round(p.x - column * TILE_UNITS), y: Math.round(p.y - row * TILE_UNITS) }));
    const steps = flat.slice(1).flatMap((p, k) => [...zigzag(p.x - flat[k].x), ...zigzag(p.y - flat[k].y)]);
    const geometry = [...varint(9), ...zigzag(flat[0].x), ...zigzag(flat[0].y), ...varint((flat.length - 1) * 8 + 2), ...steps];
    return field(2, [...field(2, [0, i * 3, 1, i * 3 + 1, 2, i * 3 + 2].flatMap(varint)), ...varint(24), 2, ...field(4, geometry)]);
  });
  const values = roads.flatMap((r) => [field(4, field(1, words(r.kind))), field(4, field(1, words(r.name))), field(4, [...varint(56), r.oneWay ? 1 : 0])]).flat();
  const keys = ['kind', 'name', 'oneway'].flatMap((key) => field(3, words(key)));
  return field(3, [...field(1, words(name)), ...features, ...keys, ...values, ...varint(40), ...varint(4096)]);
}

const tileOf = (roads: FakeRoad[], column: number, row: number) =>
  new Uint8Array([...layer('streets', roads, column, row), ...layer('street_labels', roads, column, row)]);

/** Answers every map request with these roads, drawn in metres around a place. */
function serve(at: LatLon, roads: FakeRoad[]) {
  const grid = flatGrid(at);
  const drawn = roads.map((road) => ({ ...road, points: road.points.map((p) => toUnits(grid.toLatLon(p))) }));
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(new URL(url).hostname);
    const [column, row] = url.replace('.mvt', '').split('/').slice(-2).map(Number);
    return new Response(tileOf(drawn, column, row));
  });
  return { grid, asked };
}

/** An arc of points, turning left from due east. */
const arc = (radius: number, degrees: number, steps: number): Point[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const a = (i / steps) * degrees * (Math.PI / 180);
    return { x: radius * Math.sin(a), y: radius * (1 - Math.cos(a)) };
  });

/** A straight, an 80 m curve turning 70 degrees, and a straight, split into pieces. */
function serveBend(at: LatLon) {
  const bend = arc(80, 70, 8);
  const end = bend[8];
  const heading = (70 * Math.PI) / 180;
  const after = (s: number) => ({ x: end.x + s * Math.cos(heading), y: end.y + s * Math.sin(heading) });
  const straight = Array.from({ length: 10 }, (_, i) => ({ x: -700 + i * 70, y: 0 }));
  return serve(at, [
    { kind: 'tertiary', name: 'Mill Road', points: [...straight, ...bend.slice(0, 4)] },
    // Drawn the other way round, as real maps often are.
    { kind: 'tertiary', name: 'Mill Road', points: [...bend.slice(3), ...[70, 140, 280, 420, 560, 700].map(after)].reverse() },
    { kind: 'service', name: '', points: [straight[8], { x: -120, y: -110 }] },
  ]);
}

describe('tiles', () => {
  it('reads back what was written', () => {
    const roads = [{ kind: 'primary', name: 'Rue Saint-Égide', points: [{ x: 4096, y: 8192 }, { x: 4196, y: 8092 }] }];
    const { streets } = readTile(tileOf(roads, 1, 2), ['streets']);
    expect(streets.features).toHaveLength(1);
    expect(streets.features[0].tags).toEqual({ kind: 'primary', name: 'Rue Saint-Égide', oneway: false });
    expect([...streets.features[0].parts[0]]).toEqual([0, 0, 100, -100]);
  });

  it('refuses a cut-off tile instead of looping', () => {
    const whole = tileOf([{ kind: 'primary', name: 'A', points: [{ x: 0, y: 0 }, { x: 9, y: 9 }] }], 0, 0);
    expect(() => readTile(whole.subarray(0, whole.length - 9), ['streets', 'street_labels'])).toThrow();
  });

  it('cuts lines exactly at the edge', () => {
    expect(cutToTile(Int32Array.from([-50, 10, 50, 10, 150, 10]), 100).map((p) => [...p])).toEqual([[0, 10, 50, 10, 100, 10]]);
    expect(cutToTile(Int32Array.from([-50, 10, 50, 10, 50, 150, 60, 150, 60, 10]), 100)).toHaveLength(2);
    expect(cutToTile(Int32Array.from([-50, 10, -20, 80]), 100)).toHaveLength(0);
  });

  it('cuts a line where it doubles back on itself, but not at an ordinary corner', () => {
    expect(cutAtUTurns(Int32Array.from([0, 0, 100, 0, 0, 8])).map((p) => [...p])).toEqual([[0, 0, 100, 0], [100, 0, 0, 8]]);
    expect(cutAtUTurns(Int32Array.from([0, 0, 100, 0, 100, 100]))).toHaveLength(1);
  });

  it('knows a roundabout from a square block', () => {
    const circle = Array.from({ length: 13 }, (_, i) => [Math.round(50 * Math.cos((i * Math.PI) / 6)), Math.round(50 * Math.sin((i * Math.PI) / 6))]);
    expect(isRing(Int32Array.from(circle.flat()))).toBe(true);
    expect(isRing(Int32Array.from(circle.slice(0, 12).flat()))).toBe(false);
    expect(isRing(Int32Array.from([0, 0, 80, 0, 80, 80, 0, 80, 0, 0]))).toBe(false);
  });

  it('asks the spare server when the first one keeps quiet', async () => {
    vi.useFakeTimers();
    const { asked, grid } = serveBend({ lat: 43, lon: -75 });
    const answer = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (!url.includes('versatiles')) return answer(url, init);
      return new Promise((_, reject) => init!.signal!.addEventListener('abort', () => reject(new Error('stopped'))));
    });
    const tap = grid.toLatLon({ x: -100, y: 0 });
    const work = pickRoad(tap.lat, tap.lon);
    await vi.advanceTimersByTimeAsync(3500);
    expect((await work).name).toBe('Mill Road');
    expect(new Set(asked)).toEqual(new Set(['vector.openstreetmap.org']));
  });

  it('gives up within 10 seconds when nothing answers', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', (_: string, init?: RequestInit) => new Promise((_, reject) => init!.signal!.addEventListener('abort', () => reject(new Error('stopped')))));
    const outcome = pickRoad(44, -74).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await outcome).toMatchObject({ name: 'RoadError', reason: 'slow' });
  });
});

describe('picking a road', () => {
  it('joins pieces across tile edges and finds the true curve', async () => {
    // Right on a corner where four tiles meet, so the curve itself is split.
    const corner = toLatLon({ x: 4821 * TILE_UNITS, y: 5800 * TILE_UNITS });
    const { grid } = serveBend(corner);
    const tap = grid.toLatLon({ x: -100, y: 8 });
    const road = await pickRoad(tap.lat, tap.lon);
    expect(road.name).toBe('Mill Road');
    expect(road.length).toBeGreaterThan(1300);
    expect(road.curves).toHaveLength(2);
    const curve = road.curves.find((c) => c.left)!;
    expect(Math.abs(curve.radius - 80)).toBeLessThan(4);
    expect(Math.abs(curve.angle - 70)).toBeLessThan(5);
    const cut = cutCurve(road, curve);
    expect(cut.start).toBeGreaterThan(380);
    // A left curve from the right-hand lane is wider than the middle of the road by half a lane.
    expect(cut.radius - curve.radius).toBeCloseTo(1.8, 0);
    // Drawn back on the map, the lane runs half a lane to the right of the line it came from.
    const along = onMap(cut)!.map(grid.toMetres).filter((p) => p.x < -100);
    for (const { y } of along) expect(Math.abs(y + 1.8)).toBeLessThan(1);
  });

  it('only offers curves on the road that was tapped', async () => {
    const bend = arc(60, 45, 6);
    const { grid } = serve({ lat: 41, lon: -95 }, [
      { kind: 'minor', name: 'West 9th Street', points: [{ x: -500, y: 0 }, { x: -250, y: 0 }, { x: -100, y: 0 }] },
      { kind: 'minor', name: 'North 5th Avenue', points: [{ x: -100, y: 0 }, ...bend, { x: bend[6].x + 200, y: bend[6].y + 200 }] },
    ]);
    const ninth = grid.toLatLon({ x: -250, y: 0 });
    const fifth = grid.toLatLon({ x: -20, y: 0 });
    expect((await pickRoad(ninth.lat, ninth.lon)).curves).toEqual([]);
    const road = await pickRoad(fifth.lat, fifth.lon);
    expect(road.name).toBe('North 5th Avenue');
    expect(road.curves).toHaveLength(2);
    // The run-up may still use the street before it, but the road drawn on the map stops at the corner.
    expect(Math.min(...road.path.map((p) => grid.toMetres(p).x))).toBeGreaterThan(-110);
  });

  it('never drives into a one-way piece the wrong way', async () => {
    const bend = arc(60, 60, 6);
    const along = (s: number, aside: number) => ({ x: bend[6].x + s * 0.5 - aside * 0.866, y: bend[6].y + s * 0.866 + aside * 0.5 });
    // A two-way road that splits in two after x = -100. Traffic heading east keeps right.
    const { grid } = serve({ lat: 42, lon: -96 }, [
      { kind: 'primary', name: 'Vail Road', points: [{ x: -600, y: 0 }, { x: -300, y: 0 }, { x: -100, y: 0 }] },
      { kind: 'primary', name: 'Vail Road', oneWay: true, points: [{ x: -100, y: 0 }, { x: -70, y: -6 }, ...arc(66, 60, 6).map((p) => ({ x: p.x, y: p.y - 6 })), along(300, -6)] },
      { kind: 'primary', name: 'Vail Road', oneWay: true, points: [along(300, 6), ...arc(54, 60, 6).map((p) => ({ x: p.x, y: p.y + 6 })).reverse(), { x: -70, y: 6 }, { x: -100, y: 0 }] },
    ]);
    const tap = grid.toLatLon({ x: -300, y: 0 });
    const road = await pickRoad(tap.lat, tap.lon);
    const bends = road.curves.filter((c) => c.angle > 45);
    expect(bends.map((c) => [c.left, c.forward])).toEqual([[true, true]]);
    expect(bends[0].radius).toBeGreaterThan(60);
  });

  it('says so when the tap is on a roundabout', async () => {
    const { grid } = serve({ lat: 40, lon: -86 }, [{ kind: 'primary', name: 'Dupont Circle', oneWay: true, points: arc(45, 360, 24) }]);
    const tap = grid.toLatLon({ x: 45, y: 45 });
    await expect(pickRoad(tap.lat, tap.lon)).rejects.toMatchObject({ message: expect.stringContaining('roundabout') });
  });

  it('explains when there is no road', async () => {
    const { grid } = serveBend({ lat: 45, lon: -80 });
    const away = grid.toLatLon({ x: 0, y: 900 });
    await expect(pickRoad(away.lat, away.lon)).rejects.toMatchObject({ name: 'RoadError', reason: 'nothing' });
  });

  it('stops when asked', async () => {
    serveBend({ lat: 46, lon: -81 });
    const stopper = new AbortController();
    const work = pickRoad(46, -81, { signal: stopper.signal });
    stopper.abort();
    await expect(work).rejects.toMatchObject({ reason: 'stopped' });
  });

  it.each([
    ['Manali', 32.24, 77.19], ['Shimla', 31.1, 77.17], ['Leh', 34.15, 77.58], ['Murree', 33.91, 73.39], ['Kathmandu', 27.72, 85.32],
    ['Bangkok', 13.76, 100.5], ['Nairobi', -1.29, 36.82], ['Cape Town', -33.92, 18.42], ['Hong Kong', 22.32, 114.17],
    ['London', 51.5, -0.1], ['Dover', 51.13, 1.31], ['Aviemore', 57.19, -3.83], ['Galway', 53.27, -9.05],
    ['Sapporo', 43.06, 141.35], ['Nagano', 36.65, 138.18], ['Queenstown', -45.03, 168.66], ['Hobart', -42.88, 147.33],
  ])('keeps left in %s', (_, lat, lon) => expect(keepsLeft({ lat, lon })).toBe(true));

  it.each([
    ['Boulogne', 50.73, 1.61], ['Dieppe', 49.92, 1.08], ['Calais', 50.95, 1.86], ['Reykjavik', 64.15, -21.94], ['Tromso', 69.65, 18.96],
    ['Shigatse', 29.27, 88.88], ['Lhasa', 29.65, 91.1], ['Kabul', 34.53, 69.17], ['Kashgar', 39.47, 75.99], ['Vientiane', 18.02, 102.63],
    ['Seoul', 37.5, 127], ['Busan', 35.18, 129.08], ['Vladivostok', 43.12, 131.89], ['Lubumbashi', -11.66, 27.48],
    ['Duluth', 46.78, -92.1], ['Paris', 48.86, 2.35],
  ])('keeps right in %s', (_, lat, lon) => expect(keepsLeft({ lat, lon })).toBe(false));
});

describe('place search', () => {
  const feature = { geometry: { coordinates: [-92.1, 46.78] }, properties: { name: 'Duluth', state: 'Minnesota', country: 'United States', osm_key: 'place' } };
  const duluth = JSON.stringify({ features: [feature] });

  /** Counts requests by server. `answers` decides what comes back. */
  function listenIn(answers: (host: string) => Response | Promise<Response>) {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(new URL(url).hostname);
      return answers(new URL(url).hostname);
    });
    return asked;
  }

  it('reads an answer and ignores nonsense', () => {
    expect(readPlaces({ features: [feature, { geometry: null }, 7, {}] })).toMatchObject([{ name: 'Duluth', detail: 'Minnesota, United States', lat: 46.78, lon: -92.1, isRoad: false }]);
    for (const junk of [null, 5, 'x', {}, []]) expect(readPlaces(junk)).toEqual([]);
  });

  it('puts the road first for a road, the town first for a town, and leaves out bike paths', async () => {
    const place = (name: string, osm_key: string, osm_value: string, type: string) => ({ geometry: { coordinates: [1, 2] }, properties: { name, osm_key, osm_value, type } });
    listenIn(() => new Response(JSON.stringify({ features: [
      place('Memorial Park', 'leisure', 'park', 'locality'), place('Memorial Drive', 'highway', 'secondary', 'street'), place('Memorial', 'place', 'town', 'city'), place('Memorial Trail', 'highway', 'cycleway', 'street'),
    ] })));
    expect((await searchPlace('Memorial Drive Houston')).map(({ name }) => name)).toEqual(['Memorial Drive', 'Memorial Park', 'Memorial']);
    expect((await searchPlace('Memorial, Texas')).map(({ name }) => name)).toEqual(['Memorial', 'Memorial Drive', 'Memorial Park']);
    // "St" at the start isn't a street.
    expect((await searchPlace('St Memorial')).map(({ name }) => name)[0]).toBe('Memorial');
  });

  it('asks again without limits when no town or street fits', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      return new Response(url.includes('layer=') ? '{"features":[]}' : duluth);
    });
    expect(await searchPlace('Some Lighthouse')).toHaveLength(1);
    expect(urls).toHaveLength(2);
  });

  it('asks for the same text only once, and takes short names', async () => {
    const asked = listenIn(() => new Response(duluth));
    await searchPlace('Nowhere Lane');
    await searchPlace('  nowhere   lane ');
    expect(await searchPlace('Å')).toHaveLength(1);
    expect(await searchPlace('  ')).toEqual([]);
    expect(asked).toEqual(['geocode.versatiles.org', 'geocode.versatiles.org']);
  });

  it('leaves Photon alone while typing, and for a while after it refuses', async () => {
    const asked = listenIn(() => Promise.reject(new TypeError('refused')));
    await expect(searchPlace('Duluth one', { typing: true })).rejects.toMatchObject({ name: 'RoadError' });
    expect(asked).toEqual(['geocode.versatiles.org']);
    await expect(searchPlace('Duluth two')).rejects.toMatchObject({ message: expect.stringContaining("isn't answering") });
    await expect(searchPlace('Duluth three')).rejects.toMatchObject({ name: 'RoadError' });
    expect(asked.filter((host) => host.includes('photon'))).toHaveLength(1);
  });

  it('sends few requests for one slow typist', async () => {
    vi.useFakeTimers();
    const asked = listenIn(() => new Response(duluth));
    const shown: string[] = [];
    const search = typeAhead((_, text) => shown.push(text));
    const text = 'Smugglers Notch Vermont';
    for (let i = 1; i <= text.length; i++) {
      search.input(text.slice(0, i));
      await vi.advanceTimersByTimeAsync(500);
    }
    await vi.advanceTimersByTimeAsync(2000);
    expect(asked.length).toBeLessThanOrEqual(9);
    expect(shown.at(-1)).toBe(text);
  });

  it('stays quiet about a failure until they stop typing', async () => {
    vi.useFakeTimers();
    listenIn(() => Promise.reject(new TypeError('refused')));
    const [show, fail] = [vi.fn(), vi.fn()];
    const search = typeAhead(show, fail);
    search.input('Smugglers Cove');
    await vi.advanceTimersByTimeAsync(1000);
    search.input('Smugglers Cove R');
    await vi.advanceTimersByTimeAsync(1500);
    expect(fail).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(8000);
    expect(fail).toHaveBeenCalledTimes(1);
    expect(show).not.toHaveBeenCalled();
  });
});

describe('tapping the map', () => {
  function touchable() {
    const canvas = Object.assign(new EventTarget(), { getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture: () => {} });
    const done: string[] = [];
    const say = (what: string) => () => void done.push(what);
    const quiet = () => {};
    listen(canvas as unknown as HTMLCanvasElement, {
      maybeTap: say('maybe'), tap: say('tap'), doubleTap: say('double'), pan: say('pan'),
      zoom: quiet, fling: quiet, hold: quiet, hover: quiet, leave: quiet, choose: quiet, nudge: quiet,
    });
    const send = (type: string, x: number) => canvas.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, button: 0, pointerType: 'touch', clientX: x, clientY: 50 }));
    const press = (x: number) => (send('pointerdown', x), send('pointerup', x));
    return { done, send, press };
  }

  it('waits to see if a second tap comes', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { done, press } = touchable();
    press(50);
    expect(done).toEqual(['maybe']);
    vi.advanceTimersByTime(320);
    expect(done).toEqual(['maybe', 'tap']);
    press(50);
    vi.advanceTimersByTime(150);
    press(55);
    vi.advanceTimersByTime(1000);
    expect(done).toEqual(['maybe', 'tap', 'maybe', 'double']);
  });

  it('counts a quick tap somewhere else as two taps, and a tap then a drag as a drag', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { done, send, press } = touchable();
    press(50);
    press(200);
    vi.advanceTimersByTime(400);
    expect(done).toEqual(['maybe', 'tap', 'maybe', 'tap']);
    press(50);
    send('pointerdown', 50);
    send('pointermove', 90);
    send('pointerup', 90);
    vi.advanceTimersByTime(400);
    expect(done.slice(4)).toEqual(['maybe', 'pan']);
  });
});

describe('miles or kilometres', () => {
  it('goes by the country', () => {
    const at = (lat: number, lon: number) => milesAt({ lat, lon });
    for (const [lat, lon] of [[39.7, -105.9], [37.8, -122.42], [61.2, -149.9], [21.3, -157.9], [18.4, -66.1], [51.5, -0.13], [54.6, -3.13], [54.6, -5.93], [25.8, -80.2], [47.6, -122.3], [42.9, -78.85]]) expect(at(lat, lon)).toBe(true);
    for (const [lat, lon] of [[43.65, -79.38], [49.28, -123.1], [45.5, -73.6], [53.35, -6.26], [35.23, 139.1], [48.85, 2.35], [25.67, -100.3], [60.4, 5.3], [-33.9, 151.2]]) expect(at(lat, lon)).toBe(false);
    expect([milesIn('us'), milesIn('GB'), milesIn('IE')]).toEqual([true, true, false]);
  });
});
