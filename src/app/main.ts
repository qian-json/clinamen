/** The front page: the map, one search, one dial. A sign opens the table, and the table opens the drive (trips.ts). */
import '@fontsource-variable/overpass/wght.css';
import './style/base.css';
import './style/map.css';
import './style/how.css';
import { builtInCurves } from '../core/road';
import { toUnits, type LatLon } from '../core/road/geo';
import type { Place } from '../core/road/places';
import type { SurfaceId } from '../core/sim';
import { palette } from '../core/world/palette';
import { homeLand, homeRoad } from './home/home';
import type { Pose } from './map/eye';
import { createLandMap, TILT, type Room } from './map/landMap';
import { bendsAlong, bendsAround } from './route/around';
import { roadsWithCurves } from './route/nearby';
import { createSpotFinder, realCurve, type Bend, type Spot } from './route/spots';
import { isUnpaved } from './route/unpaved';
import { weatherAt, WEATHER_CREDIT } from './route/weather';
import { gap, type WholeRoad } from './route/wholeRoad';
import { createTrips } from './trips';
import { createAir } from './ui/air';
import { loadChoices, saveChoices } from './ui/choices';
import { createDial } from './ui/dial';
import { button, el } from './ui/dom';
import { createHow } from './ui/how';
import { createSearch } from './ui/search';
import { far, units } from './units';

const choices = loadChoices();
const home = homeRoad();
/** The roads that stand out on the map, their curves, and the same curves with their answers once those are worked out. */
let roads: readonly WholeRoad[] = [home];
let bends: readonly Bend[] = bendsAlong(home);
let spots: readonly Spot[] = [];
/** True while the page picks the view. A hand on the map ends that. */
let framing = true;
/** Someone turned the dial themselves, so nothing else may. */
let turned = false;
/** Roads farther apart than this, in metres, aren't in the same picture. */
const NEIGHBOURS = 15_000;
/** The latest thing looked for. Anything newer calls it off. */
let looking = new AbortController();

// ---- the page ----
const host = el('div', { id: 'map' });
const search = createSearch({
  ideas: ['tail-of-the-dragon', 'kancamagus', 'million-dollar-highway'].flatMap((id) => builtInCurves.filter((curve) => curve.id === id))
    .map((curve) => ({ name: curve.name, detail: curve.place, ...curve.at, isRoad: true })),
  near: () => map.centre, onPlace: goTo,
});
const dial = createDial(choices.surface, (id) => {
  turned = true;
  choices.surface = id;
  saveChoices(choices);
  dress(id);
});
const how = createHow();
const haze = el('div', 'haze');
const cloud = el('div', { class: 'cloud', 'aria-hidden': 'true' });
const air = createAir();
const credit = (text: string, href: string) => el('a', { href, target: '_blank', rel: 'noopener' }, text);
const foot = el('footer', 'foot',
  credit('© OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright'), credit('VersaTiles', 'https://versatiles.org'),
  credit('Heights: Mapzen, USGS', 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md'));
const howLink = button('How we know', 'link how-link', () => how.open());
const headline = el('h1', '', 'See where to slow down');
const top = el('header', 'top', button('Already Crashed', 'name', goHome), headline, search.element);
const page = el('main', 'map-page', haze, top, dial.element, host, air.element, cloud, howLink, foot);
const toast = el('p', { class: 'toast', role: 'status' });
document.body.prepend(page, toast, how.element);

const map = createLandMap(host, {
  home, season: choices.surface,
  onRoad: showRoad,
  onSign: (spot) => trips.open(spot),
  onNear: (spot) => trips.layOut(spot),
  onBusy(busy) {
    page.classList.toggle('finding', busy);
    search.busy = busy;
  },
  onTrouble: (error) => search.say(error.message),
});
host.addEventListener('pointerdown', () => (framing = false));

const trips = createTrips({
  map, add: (element) => document.body.append(element),
  choices: () => choices,
  onChoice(choice, before) {
    // A speed nobody touched is only how fast people drive that road, and isn't worth remembering.
    if (choice.speed !== before.speed) choices.speed = choice.speed;
    if (choice.surface !== before.surface) turned = true;
    Object.assign(choices, { surface: choice.surface, car: choice.car, tyres: choice.tyres });
    saveChoices(choices);
    dress(choice.surface);
  },
  onSurface: dress,
  after(curve) {
    const worst = [...spots].sort((a, b) => b.back[map.season] - a.back[map.season]);
    const at = worst.findIndex((spot) => realCurve(spot) === curve);
    const next = worst[(at + 1) % worst.length];
    return next && realCurve(next) !== curve ? next : null;
  },
  onAway(away) {
    document.body.classList.toggle('away', away);
    page.inert = away;
    if (away) air.still();
    else if (!trips.away) refresh();
  },
  onCloud: (on) => cloud.classList.toggle('on', on),
  onTrouble: tell,
});
function tell(message: string): void {
  toast.textContent = message;
  setTimeout(() => (toast.textContent = ''), 6000);
}

// ---- the season ----
function dress(id: SurfaceId): void {
  document.documentElement.style.setProperty('--sky', palette[id].sky);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', palette[id].sky);
  dial.value = id;
  map.season = id;
  if (!document.body.classList.contains('away')) air.blow(id);
}

// ---- the signs ----
/** The signs wait for the land to show, so everyone sees them come up. */
let landed = false;
const finder = createSpotFinder((found) => {
  spots = found;
  if (landed) map.mark(spots);
  settled();
});
function refresh(): void {
  finder.ask(bends, choices);
  map.covered = [top, headline, dial.element, howLink, foot].map((part) => {
    const { left, top: above, right, bottom } = part.getBoundingClientRect();
    return [left, above, right, bottom];
  });
}
/** Once nothing has changed for a moment, the curve with the biggest sign gets ready. */
let readying = 0;
function settled(): void {
  clearTimeout(readying);
  const [first, ...rest] = spots;
  if (!first) return;
  readying = window.setTimeout(() => {
    void air.getReady();
    void trips.getReady(rest.reduce((most, spot) => (most.back[map.season] >= spot.back[map.season] ? most : spot), first));
  }, 2600);
}

// ---- what to look at ----
/** The part of the window the map has to itself. */
function free(): Room {
  const bottom = innerHeight - dial.element.getBoundingClientRect().top + 24;
  if (innerWidth < 760) return { left: 34, right: 34, top: top.getBoundingClientRect().bottom + 74, bottom };
  return { left: innerWidth * 0.12, right: innerWidth * 0.1, top: 150, bottom };
}
const frame = (places: readonly LatLon[], seconds: number) => void map.fly(map.fit(places, free()), seconds);

/** Puts the camera over a place, through a cloud when it's too far to fly. */
function travel(place: LatLon, zoom: number): void {
  const pose: Pose = { ...toUnits(place), distance: map.eye.distanceFor(zoom, place.lat, 30), tilt: TILT, bearing: 0, fov: 30 };
  const away = Math.hypot(pose.x - map.eye.pose.x, pose.y - map.eye.pose.y) * map.eye.unit;
  if (away < 60_000) {
    map.goOnline();
    return void map.fly(pose, 1.3);
  }
  cloud.classList.add('on');
  setTimeout(() => {
    map.jump({ ...pose, distance: pose.distance * 1.15 });
    map.goOnline();
    // Come down once there's land to see, but never keep anyone waiting for it.
    const began = performance.now();
    const clear = () => {
      if (map.ready < 0.6 && performance.now() - began < 2500) return void setTimeout(clear, 80);
      void map.fly(pose, 1.8, { ease: (t) => 1 - (1 - t) ** 3 });
      cloud.classList.remove('on');
    };
    setTimeout(clear, 200);
  }, 240);
}

function leaveHome(): AbortSignal {
  looking.abort();
  looking = new AbortController();
  page.classList.add('used');
  framing = true;
  search.say('');
  return looking.signal;
}

function goTo(place: Place): void {
  const signal = leaveHome();
  if (navigator.onLine === false) {
    const known = builtInCurves.find(({ at }) => at.lat === place.lat && at.lon === place.lon);
    if (known) return trips.openCurve(known);
  }
  void checkWeather(place, signal);
  if (place.isRoad) {
    travel(place, 14);
    void map.pickAt(place, 90, place.name);
  } else {
    travel(place, innerWidth < 760 ? 12.8 : 13.6);
    void lookAround(place, signal);
  }
}

async function checkWeather(place: LatLon, signal: AbortSignal): Promise<void> {
  if (turned) return;
  const weather = await weatherAt(place, signal);
  if (!weather || signal.aborted || turned || trips.away) return;
  dress((choices.surface = weather.surface));
  if (!search.saying || search.saying.startsWith('Looking')) search.say(weather.line, credit(WEATHER_CREDIT.text, WEATHER_CREDIT.url));
}

/** Puts signs on the worst curves around a place as they're found. */
async function lookAround(place: LatLon & { name: string }, signal: AbortSignal, isRoad = false): Promise<void> {
  roads = bends = [];
  map.show(roads);
  refresh();
  search.busy = true;
  const waiting = setTimeout(() => !search.saying && search.say(`Looking around ${place.name}`), 2500);
  const add = (road: WholeRoad) => {
    clearTimeout(waiting);
    if (search.saying.startsWith('Looking')) search.say('');
    roads = [...roads, road];
    bends = bendsAround(place, roads);
    map.show(roads);
    refresh();
  };
  try {
    await roadsWithCurves(place, add, signal);
    const close = roads.length > 0;
    if (!close && !signal.aborted) await roadsWithCurves(place, add, signal, true);
    if (signal.aborted) return;
    const nearest = nearestTo(place);
    if (!nearest) return search.say(`No curves near ${place.name}.`);
    if (!close || isRoad) sayNearest(place, isRoad);
    if (framing && !trips.away) frame(isRoad || !close ? [place, nearest.curve.at] : [place, ...bends.slice(0, 10).map(({ curve }) => curve.at)], 1.6);
  } catch (error) {
    if (!signal.aborted) search.say((error as Error).message);
  } finally {
    clearTimeout(waiting);
    if (!signal.aborted) search.busy = false;
  }
}

const nearestTo = (place: LatLon): Bend | undefined => [...bends].sort((a, b) => gap(place, a.curve.at) - gap(place, b.curve.at))[0];
const sayNearest = (place: LatLon & { name: string }, isRoad: boolean) =>
  search.say(`No curves ${isRoad ? `on ${place.name.replace('Unnamed', 'this')}` : `in ${place.name}`}. The nearest is ${far(gap(place, nearestTo(place)!.curve.at))} away.`);

/** A road someone tapped joins what's on the map. One they searched for has it to itself. */
function showRoad(road: WholeRoad): void {
  const others = framing ? [] : roads.filter((one) => one !== road && !(one.name === road.name && gap(one.at, road.at) < NEIGHBOURS) && gap(one.at, road.at) < NEIGHBOURS);
  // The same road comes a second time, once it has been followed further.
  const again = roads.some((one) => one.name === road.name && gap(one.at, road.at) < 50);
  if (!road.curves.length) {
    const place = { ...road.at, name: road.name };
    if (again) return;
    if (others.length && nearestTo(road.at)) return sayNearest(place, true);
    return void lookAround(place, leaveHome(), true);
  }
  if (!again) search.say('');
  const own = bendsAlong(road);
  const kept = bends.filter((bend) => others.includes(bend.road) && own.every(({ curve }) => gap(curve.at, bend.curve.at) > 70));
  [roads, bends] = [[...others, road], [...own, ...kept]];
  map.show(roads, again ? undefined : road);
  refresh();
  if (framing) frame(road.path.filter((_, i, all) => i % 24 === 0 || i === all.length - 1), 1.5);
  if (!again && !turned) void isUnpaved(road.path).then((loose) => {
    if (loose && !turned && !trips.away && roads.includes(road)) dress((choices.surface = 'gravel'));
  });
}

// ---- the opening ----
/** Over the valley west of Loveland Pass, looking up the road to the top. Phones look from farther off. */
function opening(): Pose {
  const tall = innerWidth < innerHeight;
  const { x, y } = toUnits(home.at);
  // A narrow window looks a bit farther to the right, so the hairpins at the top are in it.
  const aside = tall ? 900 / map.eye.unit : 0;
  return { x: x + aside * 0.74, y: y + aside * 0.67, distance: tall ? 13_000 : 8_500, tilt: tall ? 66 : 73, bearing: 42, fov: 30 };
}
function goHome(): void {
  leaveHome();
  page.classList.remove('used');
  search.clear();
  [roads, bends] = [[home], bendsAlong(home)];
  map.show(roads);
  map.jump(opening());
  refresh();
}

units.listeners.add(() => {
  saveChoices(choices);
  map.mark(spots);
});
addEventListener('resize', refresh);

map.show(roads);
dress(choices.surface);
refresh();
void homeLand().then(({ heights, squares }) => {
  map.stock(heights, squares);
  requestAnimationFrame(() => {
    const pose = opening();
    document.body.classList.add('ready');
    setTimeout(() => {
      landed = true;
      map.mark(spots);
    }, 420);
    // Someone who came by a link is already on their curve. The map waits for them to come back.
    if (trips.away) {
      map.jump(pose);
      return map.rest(true);
    }
    map.jump({ ...pose, distance: pose.distance * 1.16 });
    void map.fly(pose, 2.4, { ease: (t) => 1 - (1 - t) ** 3 });
  });
});
