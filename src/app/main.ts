/** The front page: the map, one search, one dial. A sign opens the table, and the table opens the drive (trips.ts). */
import '@fontsource-variable/overpass/wght.css';
import './style/base.css';
import './style/map.css';
import './style/how.css';
import { builtInCurves, type RealCurve } from '../core/road';
import { milesAt, milesIn } from '../core/road/miles';
import { toUnits, type LatLon } from '../core/road/geo';
import type { Place } from '../core/road/places';
import type { SurfaceId } from '../core/sim';
import { paletteAt } from '../core/world/palette';
import { homeLand, homeRoad } from './home/home';
import type { Pose } from './map/eye';
import { createLandMap, TILT, type Room } from './map/landMap';
import { bendsAlong, bendsAround } from './route/around';
import { createFullCheck, isSure } from './route/fullCheck';
import { roadsWithCurves } from './route/nearby';
import { createLessons, onward, placeOn, stepAlong, worth } from './route/lesson';
import { createSpotFinder, ranked, realCurve, spotFor, type Bend, type Spot } from './route/spots';
import { isUnpaved } from './route/unpaved';
import { weatherAt, WEATHER_CREDIT, type Weather } from './route/weather';
import { gap, type WholeRoad } from './route/wholeRoad';
import { createTrips } from './trips';
import { createAir } from './ui/air';
import { loadChoices, saveChoices } from './ui/choices';
import { createCredits } from './ui/credits';
import { createDial } from './ui/dial';
import { button, el, icon } from './ui/dom';
import { createHow } from './ui/how';
import { createKnob } from './ui/knob';
import { createSearch } from './ui/search';
import { NAME, wordmark } from './ui/wordmark';
import { far, roundSpeed, units } from './units';

const choices = loadChoices();
const home = homeRoad();
/** The roads that stand out on the map, their curves, and the same curves with their answers once those are worked out. */
let roads: readonly WholeRoad[] = [home];
let bends: readonly Bend[] = bendsAlong(home);
let spots: readonly Spot[] = [];
/** True while the page picks the view. A hand on the map ends that. */
let framing = true;
/** The road someone picked themselves, or last time. Until they turn the dial, the place they look at may say something else. */
let own = choices.surface;
let turned = false;
let there: { weather: Weather | null; loose: boolean } = { weather: null, loose: false };
/** Someone turned the speed knob, so it stays where they put it on the next curve too. */
let paced = false;
/** The curves opened since the map was last in view, so the next one is always a new one. */
let passed: Spot['curve'][] = [];
/** The table's line about the curve that's open. */
let says = '';
/** How dry the country on the map is, 0 to 1. */
let dry = 0;
/** Roads farther apart than this, in metres, aren't in the same picture. */
const NEIGHBOURS = 15_000;
/** The latest thing looked for. Anything newer calls it off. */
let looking = new AbortController();
/** The place they picked: a town, or a road. Until then the map is only showing what it does. */
let place: Place | null = null;

// ---- the page ----
const host = el('div', { id: 'map' });
const search = createSearch({
  ideas: ['tail-of-the-dragon', 'kancamagus', 'million-dollar-highway'].flatMap((id) => builtInCurves.filter((curve) => curve.id === id))
    .map((curve) => ({ name: curve.name, detail: curve.place, ...curve.at, isRoad: true })),
  near: () => (place ? map.centre : undefined), onPlace: goTo,
});
const knob = createKnob(choices.speed, (speed) => {
  choices.speed = speed;
  paced = false;
  remember();
  // One round of answers takes longer than a step of the knob, so the next one waits for it, and the signs keep walking meanwhile.
  if (working) again = true;
  else refresh();
}, () => map.rouse());
const dial = createDial(choices.surface, (id) => {
  turnTo(id);
  remember();
}, () => map.rouse(), knob.element);
const how = createHow();
const haze = el('div', 'haze');
const cloud = el('div', { class: 'cloud', 'aria-hidden': 'true' }, el('i'));
const air = createAir();
const foot = el('footer', 'foot', createCredits());
const howLink = button('How we know', 'link how-link', () => how.open());
const headline = el('h1', '', 'Learn your roads first');
// Straight onto the road of the curve that matters most, to drive it as you like.
const freeDrive = button('Free drive', 'plate map-free', () => {
  const [first] = ranked(spots, map.season);
  if (!first) return;
  choices.tapped = true;
  remember();
  trips.freeDrive(first);
});
freeDrive.hidden = true;
const top = el('header', 'top', button(wordmark(), 'name', goHome), headline, search.element, freeDrive);
const page = el('main', 'map-page', haze, top, dial.element, host, air.element, cloud, howLink, foot);
const toast = el('p', { class: 'toast', role: 'status' });
// On the table and the drive it's only a small mark in the corner, and on the table there's one for sending the curve to somebody.
const sender = button(icon('share'), 'disc aside-mark', () => void share(), 'Share this curve');
const aside = el('div', { class: 'aside', hidden: '' }, sender, button('?', 'disc aside-mark', () => how.open(), 'How we know'));
document.body.prepend(page, toast, aside, how.element);

const map = drawn(() => createLandMap(host, {
  home, season: choices.surface,
  onRoad: showRoad,
  onSign(spot) {
    map.hint = false;
    choices.tapped = true;
    remember();
    trips.open(spot);
  },
  onNear: (spot) => trips.layOut(spot),
  onLand: () => trips.away || refresh(),
  onDry(here) {
    dry = here;
    paintSky();
  },
  onBusy(busy) {
    page.classList.toggle('finding', busy);
    search.busy = busy;
  },
  onTrouble: (error) => search.say(error.message),
}));
host.addEventListener('pointerdown', () => (framing = false));

const trips = createTrips({
  map, add: (element) => document.body.append(element),
  choices: () => choices,
  onChoice(choice, before) {
    // A speed nobody touched is only how fast people drive that road, and isn't worth remembering.
    if (choice.speed !== before.speed) [knob.value, choices.speed, paced] = [choice.speed, choice.speed, true];
    if (choice.surface !== before.surface) turnTo(choice.surface);
    Object.assign(choices, { car: choice.car, tyres: choice.tyres });
    remember();
    // The signs on the map follow, once the knob has stopped.
    clearTimeout(asking);
    asking = window.setTimeout(refresh, 500);
  },
  onSurface(surface) {
    // Said again on every step between the screens. The same road again would only draw every sign on the hidden map once more.
    if (surface !== map.season) dress(surface);
    else if (!document.body.classList.contains('away')) air.blow(surface);
    entitle();
  },
  onBrought: bring,
  // The board's own words, so the tab can't say something else.
  onSays(line) {
    says = line;
    entitle();
  },
  // On along the same road, the way you'd drive it, then on to the other roads.
  after(curve) {
    const here = spotAt(curve);
    if (here && !passed.includes(here.curve)) passed.push(here.curve);
    // One that's fine at their speed isn't worth the trip, and neither is one where nothing helps, or where the table has no answer.
    return onward(lessons.with(spots, here, choices), here ?? null, map.season, passed, (spot) => {
      const next = atTheirSpeed(spot);
      return worth(next, map.season) && isSure(next, map.season, choices) ? next : null;
    });
  },
  onRoad(curve) {
    const here = spotAt(curve);
    return here ? placeOn(lessons.with(spots, here, choices), here, map.season) : null;
  },
  step(curve, by) {
    const here = spotAt(curve), next = here && stepAlong(lessons.with(spots, here, choices), here, map.season, by);
    return next ? atTheirSpeed(next) : null;
  },
  onLast: () => search.say('That’s every curve here. Try another road.'),
  onAway(away) {
    document.body.classList.toggle('away', away);
    page.inert = away;
    aside.hidden = !away;
    entitle();
    if (away) return air.still();
    if (trips.away) return;
    passed = [];
    // After a reload on a curve, the map behind it still has to be found again.
    const before = rememberedPlace();
    if (before && before.name !== place?.name) return goTo(before);
    stay(place);
    // A link may have brought a road of its own along. The map goes back to theirs.
    decide();
    refresh();
  },
  onCloud: (on) => cloud.classList.toggle('on', on),
  onCarTapped() {
    choices.carTapped = true;
    remember();
  },
  onCrashes(on) {
    choices.crashes = on;
    remember();
  },
  onDrove(free) {
    if (choices.freeLast === free) return;
    choices.freeLast = free;
    remember();
  },
  onTrouble: tell,
});
/** The rest of an open curve's road, the way round it's driven, for going along it curve by curve. */
const lessons = createLessons((at) => map.groundAt(at), () => trips.retell());
/** The map's answer for a curve that's open, also for one a link brought, once its road is on the map. */
function spotAt(curve: RealCurve): Spot | undefined {
  const all = lessons.with(spots, undefined, choices);
  return all.find((spot) => realCurve(spot) === curve) ?? (curve.at ? all.find((spot) => {
    const real = realCurve(spot);
    return real.left === curve.left && !!real.at && gap(real.at, curve.at!) < 20;
  }) : undefined);
}
/** At the speed they set on the board, once they have. */
const atTheirSpeed = (spot: Spot): Spot => (paced ? spotFor(spot, choices, (at) => map.groundAt(at), choices.speed) : spot);
let [asking, telling] = [0, 0];
/** A second message gets its own few seconds, not what was left of the first one's. */
function tell(message: string): void {
  toast.textContent = message;
  clearTimeout(telling);
  telling = window.setTimeout(() => (toast.textContent = ''), 4000);
}

// ---- the tab, the link, and what a reload brings back ----
function entitle(): void {
  const [first] = says.split('.');
  document.title = trips.at === 'map' ? NAME : first ? `${trips.name}: ${first[0].toLowerCase()}${first.slice(1)}` : trips.name || NAME;
  sender.hidden = trips.at !== 'table';
}

/** The phone's own way to send something, or else the clipboard. */
async function share(): Promise<void> {
  const url = trips.link;
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) return await navigator.share({ title: document.title, url });
    await navigator.clipboard.writeText(url);
    tell('Link copied.');
  } catch (error) {
    if ((error as Error).name !== 'AbortError') tell('Copy this page’s address to share it.');
  }
}

/** Keeps the place with the map's own page in the browser's history, so a reload finds it. The address doesn't say it. */
function stay(where: Place | null): void {
  place = where;
  if (!trips.away) history.replaceState({ ...history.state, where }, '');
}
function rememberedPlace(): Place | null {
  const where = history.state?.where as Place | undefined;
  return where && Number.isFinite(where.lat) && Number.isFinite(where.lon) ? where : null;
}

/** A curve came by a link. Its road is found behind the table, so Next curve stays on it and Back goes to it. */
function bring({ at, name }: RealCurve): void {
  if (!at) return;
  leaveHome();
  // It's the curve they came for, not all of its road.
  framing = false;
  // A curve on the page's own road keeps all of that road, so it's still "Curve 11 of 36" after a reload, not 8 of 29 of
  // the stretch the map would find around it.
  const ours = home.curves.some((curve) => gap(curve.at, at) < 20);
  [roads, bends] = ours ? [[home], bendsAlong(home)] : [[], []];
  map.show(roads);
  refresh();
  place = { name, detail: '', ...at, isRoad: true };
  search.name = name;
  map.jump(over(at, 15));
  map.goOnline();
  if (!ours) void map.pickAt(at, 90, name);
}

/** Without WebGL there's no map, no table and no drive, so all that's left is to say so. */
function drawn<T>(draw: () => T): T {
  try {
    return draw();
  } catch (error) {
    page.replaceChildren(haze, el('header', 'top', el('p', 'name', wordmark()), headline, el('p', { class: 'note', role: 'alert' }, 'This browser can’t draw in 3D. Try another one, or turn on graphics acceleration.')));
    throw error;
  }
}

// ---- the season ----
/** They turned the dial, so nothing else may from now on. */
function turnTo(id: SurfaceId): void {
  turned = true;
  own = id;
  decide();
}
/** The weather and the gravel where they look aren't theirs, so they aren't kept for next time. */
const remember = () => saveChoices({ ...choices, surface: own });

/** What the road is like: what they picked, or what's known about the place. Snow lies on gravel too. */
function decide(): void {
  const { weather, loose } = there;
  const winter = weather?.surface === 'snow' || weather?.surface === 'ice';
  const id = turned ? own : loose && !winter ? 'gravel' : weather?.surface ?? own;
  choices.surface = id;
  const says = !turned && weather?.surface === id ? weather : null;
  search.sayWeather(says?.line ?? '', says ? el('a', { href: WEATHER_CREDIT.url, target: '_blank', rel: 'noopener' }, WEATHER_CREDIT.text) : undefined);
  dress(id);
}

function dress(id: SurfaceId): void {
  dial.value = id;
  map.season = id;
  paintSky();
  if (landed) check();
  if (!document.body.classList.contains('away')) air.blow(id);
}

/** The page behind the map has the sky's colour, and so has the browser's own frame. Told only to the parts that show it, or every sign on the map would have to look at it too. */
function paintSky(): void {
  const { sky } = paletteAt(dial.value, dry);
  document.documentElement.style.backgroundColor = sky;
  for (const part of [haze, cloud, top, howLink]) part.style.setProperty('--sky', sky);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', sky);
}

// ---- the signs ----
/** The signs wait for the land to show, so everyone sees them come up. */
let landed = false;
let [working, again] = [false, false];
const finder = createSpotFinder((at) => map.groundAt(at), (found) => {
  working = false;
  if (again) refresh();
  if (found.length === spots.length && found.every((spot, i) => spot === spots[i])) return settled();
  spots = found;
  mark();
  check();
  settled();
});
const fullCheck = createFullCheck();
function check(): void {
  hint();
  fullCheck.look(spots, map.season, { ...choices }, mark);
}
function mark(): void {
  // A curve that's open says where it is on its road, and that can change with the answers.
  trips.retell();
  if (!landed) return;
  map.mark(spots);
  hint();
  freeDrive.hidden = !ranked(spots, map.season).length;
}
/** It waits until the biggest sign is sure to lead somewhere. */
function hint(): void {
  map.hint = !choices.tapped && ranked(spots, map.season)[0]?.sure[map.season] === true;
}
function refresh(): void {
  [working, again] = [true, false];
  finder.ask(bends, { ...choices });
  map.covered = [top, headline, dial.element, howLink, foot].map((part) => {
    const { left, top: above, right, bottom } = part.getBoundingClientRect();
    return [left, above, right, bottom];
  });
}
/** Once nothing has changed for a moment, the curve with the biggest sign gets ready. */
let readying = 0;
function settled(): void {
  clearTimeout(readying);
  readying = window.setTimeout(() => {
    const [first] = ranked(spots, map.season);
    if (!first) return;
    void air.getReady().then(() => trips.getReady(first));
  }, 2600);
}

// ---- what to look at ----
/** The part of the window the map has to itself. */
function free(): Room {
  const bottom = innerHeight - dial.element.getBoundingClientRect().top + 24;
  if (innerWidth < 760) return { left: 34, right: 34, top: top.getBoundingClientRect().bottom + 74, bottom };
  return { left: innerWidth * 0.12, right: innerWidth * 0.1, top: 150, bottom };
}
const frame = (places: readonly LatLon[], seconds: number) => {
  framed = true;
  void map.fly(map.fit(places, free()), seconds);
};
/** The view has been fitted to what was found. Coming down from the clouds after that would undo it. */
let framed = false;

const over = (place: LatLon, zoom: number): Pose => ({ ...toUnits(place), distance: map.eye.distanceFor(zoom, place.lat, 30), tilt: TILT, bearing: 0, fov: 30 });

/** Puts the camera over a place, through a cloud when it's too far to fly. */
function travel(place: LatLon, zoom: number): void {
  const pose = over(place, zoom);
  framed = false;
  const away = Math.hypot(pose.x - map.eye.pose.x, pose.y - map.eye.pose.y) * map.eye.unit;
  if (away < 60_000) {
    map.goOnline();
    return void map.fly(pose, 1.1);
  }
  cloud.classList.add('on');
  setTimeout(() => {
    if (!framed) map.jump({ ...pose, distance: pose.distance * 1.15 });
    map.goOnline();
    // Come down once there's land to see, but never keep anyone waiting for it.
    const began = performance.now();
    const clear = () => {
      if (map.ready < 0.6 && performance.now() - began < 2500) return void setTimeout(clear, 80);
      if (!framed) void map.fly(pose, 1.3, { ease: (t) => 1 - (1 - t) ** 3 });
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
  stay(place);
  search.name = place.name;
  units.follow(place.country ? milesIn(place.country) : milesAt(place));
  if (navigator.onLine === false) {
    const known = builtInCurves.find(({ at }) => at.lat === place.lat && at.lon === place.lon);
    if (known) return trips.openCurve(known);
  }
  there = { weather: null, loose: false };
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
  if (signal.aborted || trips.away) return;
  // Without an answer, the weather of the place before has to go too.
  there.weather = weather;
  decide();
}

/** Puts signs on the worst curves around a place as they're found. */
async function lookAround(place: LatLon & { name: string }, signal: AbortSignal, isRoad = false): Promise<void> {
  roads = bends = [];
  map.show(roads);
  refresh();
  search.busy = true;
  if (!search.saying) search.say(`Looking around ${place.name}`);
  const add = (road: WholeRoad) => {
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
    // The last answers take a moment, and the curves that matter most have to be in the picture.
    for (let tries = 0; tries < 15 && (working || !tries); tries++) await new Promise((done) => setTimeout(done, 150));
    if (signal.aborted || !framing || trips.away) return;
    const worst = ranked(spots, map.season).slice(0, WORST).map(({ curve }) => curve.at);
    frame(isRoad || !close || !worst.length ? [place, nearest.curve.at] : together(worst), 1.2);
  } catch (error) {
    if (!signal.aborted) search.say((error as Error).message);
  } finally {
    if (!signal.aborted) search.busy = false;
  }
}

/** A town opens on the curves that matter most, less the few farthest from the rest, or one of those would pull the view out over empty land or a lake. */
const [WORST, FRAMED] = [9, 6];
function together(places: readonly LatLon[]): LatLon[] {
  const nearTo = (place: LatLon) => [...places].sort((a, b) => gap(place, a) - gap(place, b)).slice(0, FRAMED);
  const spread = (group: LatLon[]) => group.reduce((sum, place) => sum + gap(group[0], place), 0);
  const [closest] = places.map(nearTo).sort((a, b) => spread(a) - spread(b));
  // The very worst one always belongs in the picture.
  return closest.includes(places[0]) ? closest : [places[0], ...closest];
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
  if (!framing) {
    stay({ name: road.name, detail: '', ...road.at, isRoad: true });
    units.follow(milesAt(road.at));
  }
  if (framing) frame(road.path.filter((_, i, all) => i % 24 === 0 || i === all.length - 1), 1.2);
  if (!again && !turned) void isUnpaved(road.path).then((loose) => {
    if (trips.away || !roads.includes(road) || there.loose === loose) return;
    there.loose = loose;
    decide();
  });
}

// ---- the opening ----
/** Over the valley west of Loveland Pass, looking up the road to the top. Phones look from farther off. */
function opening(): Pose {
  const tall = innerWidth < innerHeight;
  const { x, y } = toUnits(home.at);
  // The shorter the phone, the more of it the words take, so it looks farther up the valley and the biggest sign still stands under them.
  const onward = tall ? (Math.max(0, 800 - innerHeight) * 9) / map.eye.unit : 0;
  // On a phone on its side the words take the left half, so the road goes to the right one.
  const aside = !tall && innerHeight < 520 ? -2400 / map.eye.unit : 0;
  return { x: x + onward * 0.67 + aside * 0.74, y: y - onward * 0.74 + aside * 0.67, distance: tall ? 15_000 : 8_500, tilt: tall ? 66 : 73, bearing: 42, fov: 30 };
}
function goHome(): void {
  leaveHome();
  page.classList.remove('used');
  search.clear();
  stay(null);
  there = { weather: null, loose: false };
  decide();
  [roads, bends] = [[home], bendsAlong(home)];
  map.show(roads);
  map.jump((opened = opening()));
  refresh();
}

units.listeners.add(() => {
  knob.value = choices.speed = roundSpeed(choices.speed);
  remember();
  refresh();
});
/** The opening as it was last framed. While the map still shows it, turning the phone frames it again for the new shape. */
let opened: Pose | null = null;
const untouched = (pose: Pose, was: Pose) => (['x', 'y', 'distance', 'tilt', 'bearing'] as const).every((key) => Math.abs(pose[key] - was[key]) < 1e-3 * Math.max(1, Math.abs(was[key])));
/** Tall, wide, or a phone on its side: the shapes the opening is framed for. A browser's bar coming and going isn't one. */
const shape = () => (innerWidth < innerHeight ? 'tall' : innerHeight < 520 ? 'side' : 'wide');
let shaped = shape();
addEventListener('resize', () => {
  const now = shape();
  if (now !== shaped && opened && trips.at === 'map' && !page.classList.contains('used') && untouched(map.eye.pose, opened)) map.jump((opened = opening()));
  shaped = now;
  refresh();
});

map.show(roads);
dress(choices.surface);
void homeLand().then(({ heights, squares }) => {
  map.stock(heights, squares);
  refresh();
  requestAnimationFrame(() => {
    const pose = (opened = opening());
    document.body.classList.add('ready');
    setTimeout(() => {
      landed = true;
      mark();
    }, 420);
    // Someone who came by a link is already on their curve. The map waits for them to come back.
    if (trips.away) {
      map.jump(pose);
      return map.rest(true);
    }
    const before = rememberedPlace();
    if (before) return goTo(before);
    map.jump({ ...pose, distance: pose.distance * 1.16 });
    void map.fly(pose, 1.8, { ease: (t) => 1 - (1 - t) ** 3 });
  });
});
