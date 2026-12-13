/** Puts the page together: the winter map first, then the road in 3D once someone picks a curve. */
import '@fontsource-variable/overpass/wght.css';
import './style/base.css';
import './style/map.css';
import './style/room.css';
import './style/sheets.css';
import { builtInCurve, decodeShare, type RealCurve } from '../../core/road';
import { toUnits, type LatLon } from '../../core/road/geo';
import type { RoadCurve } from '../../core/road/pick';
import type { Place } from '../../core/road/places';
import { homeHeights, homeRoad, homeSquares } from './home/home';
import { walkAlong } from './map/walk';
import { createWinterMap, TILT, type Room as Free } from './map/winterMap';
import type { Pose } from './map/eye';
import { createAround, paceOn, type Around } from './route/around';
import { roadsWithCurves } from './route/nearby';
import { createRoutePanel } from './route/routePanel';
import { gap, meetings, stretch, worst, type Meeting, type WholeRoad } from './route/wholeRoad';
import { createSignSheet } from './sign/signSheet';
import { createTrips } from './trips';
import { aGrip, aSpeed, GRIPS, iceName, iceSlider, speedSlider, SPEEDS } from './ui/controls';
import { button, el, icon } from './ui/dom';
import { createGust } from './ui/gust';
import { createHowPanel } from './ui/how';
import { roadIdeas } from './ui/ideas';
import { createSearch } from './ui/search';
import * as say from './units';

/** What the map is about right now: one whole road, or the curves around a town. */
type Scope = { road: WholeRoad; forward: boolean } | { around: Around; looking: boolean };

const home = homeRoad();
let scope: Scope = { road: home, forward: true };
/** The last town looked at, so a road picked there can lead back to it. */
let town: Around | null = null;
let speed = SPEEDS.usual;
let grip = GRIPS.usual;
let list: Meeting[] = [];
let target: Meeting | null = null;
/** The curve closest to a road that turned out to have none. It's offered instead of the worst one. */
let closest: { curve: RoadCurve; text: string } | null = null;
/** Once someone has seen an answer, the map shows where braking starts for every curve. */
let bands = false;
/** True while the page picks the view. A hand on the map ends that. */
let framing = true;

// ---- the map and what lies over it ----
const host = el('div', { id: 'map' });
const search = createSearch({ ideas: roadIdeas((curve) => void trips.open({ curve, speed, grip })), near: () => map.centre, onPlace: goToPlace });
const headline = el('h1', '', 'Find the worst curve on your road');
const promise = el('p', 'promise', "Type your town. We find the worst curves near you on ice, and show where you'd have to start braking.");
const top = el('header', 'top', search.element, headline, promise);
const name = el('b');
const count = el('span');
const listButton = button('See them all', 'link', () => showList(true));
const backToTown = button('', 'link', () => town && showTown(town));
const about = el('div', 'about-road', name, el('p', { role: 'status' }, count, ' ', listButton, ' ', backToTown));
const speeds = speedSlider((value) => {
  speed = value;
  refresh();
});
const ices = iceSlider((value) => {
  grip = value;
  refresh();
});
const go = button('Try the worst one', 'main', () => target && void trips.visit(target));
const dock = el('div', 'dock map-dock', about, speeds.element, ices.element, go);
const toast = el('p', { class: 'toast', role: 'status' });
const zoom = el('div', 'zoom', button(icon('plus'), 'round', () => map.zoomBy(1), 'Zoom in'), button(icon('minus'), 'round', () => map.zoomBy(-1), 'Zoom out'));
const how = createHowPanel();
const credit = el('p', 'map-credit',
  el('a', { href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener' }, '© OpenStreetMap contributors'), ' ',
  el('a', { href: 'https://versatiles.org', target: '_blank', rel: 'noopener' }, 'VersaTiles'), ' ',
  el('a', { href: 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md', target: '_blank', rel: 'noopener' }, 'Heights', el('span', 'wide', ': Mapzen, USGS')));
const foot = el('footer', 'foot', button('How we know', 'link how-link', () => how.open(trips.evidence)), credit);
const sheet = createSignSheet();
const gust = createGust();
const route = createRoutePanel({
  onPick: (meeting) => void trips.visit(meeting),
  onFlip() {
    stopWalk();
    if ('road' in scope) scope = { ...scope, forward: !scope.forward };
    refresh();
  },
  onWalk: (walking) => (walking ? startWalk() : stopWalk()),
  onClose: () => showList(false),
  onHover: (meeting) => walking || map.raise(meeting && meeting.need > 0 ? meeting : null),
});
// The search comes first for the keyboard, then what it found, then the map itself.
const mapPage = el('main', 'map-page', top, dock, route.element, zoom, host, gust.element, toast);
document.body.prepend(mapPage, foot, sheet.element, how.element);

const map = createWinterMap(host, {
  home,
  onRoad: showRoad,
  onTrap: (meeting) => void trips.visit(meeting),
  onBusy: (busy) => mapPage.classList.toggle('finding', busy),
  onTrouble: (error) => tell(error.message),
});
host.addEventListener('pointerdown', () => (framing = false));

const trips = createTrips({
  map,
  before: foot,
  conditions: () => ({ speed, grip }),
  room: {
    onSign: (order) => sheet.open(order),
    onSpeed(value) {
      speed = value;
    },
    onGrip(value) {
      grip = value;
    },
    onAnswered: () => (bands = true),
  },
  speedInto: (meeting) => ('road' in scope ? speed : paceOn(meeting.road, speed)),
  placeOf: (meeting) => ('road' in scope ? `Curve ${meeting.number} of ${list.length}` : `Near ${scope.around.place.name}`),
  after: (meeting) => {
    const hard = list.filter((m) => m.need > 0);
    return 'road' in scope ? hard.find((m) => m.number > meeting.number) ?? null : hard.slice(hard.findIndex((m) => m.curve === meeting.curve) + 1).find((m) => m.road.name !== meeting.road.name) ?? null;
  },
  onLeave: stopWalk,
  onGust: gust.blow,
  onTrouble: tell,
  onReturn(elsewhere) {
    [speeds.value, ices.value] = [speed, grip];
    refresh();
    if (elsewhere) void showWhere(elsewhere);
  },
});

let toastTimer = 0;
function tell(text: string): void {
  toast.textContent = text;
  toast.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('on'), 6000) as unknown as number;
}

/** Works everything out again for the speed, the ice and the way you drive it. */
function refresh(): void {
  const one = 'road' in scope ? scope : null;
  list = 'road' in scope ? meetings(scope.road, scope.forward, speed, grip) : scope.around.meetings(speed, grip);
  const hard = list.filter((m) => m.need > 0);
  const trap = one ? worst(list) : hard[0] ?? null;
  const near = closest && list.find((m) => m.curve === closest!.curve);
  // With no trap at this speed, the tightest curve is still worth a drive.
  target = near || trap || list.reduce<Meeting | null>((tightest, m) => (tightest && tightest.limit <= m.limit ? tightest : m), null);
  map.mark(list, near || trap, bands);
  name.textContent = one ? one.road.name : `Around ${(scope as { around: Around }).around.place.name}`;
  count.textContent = near && closest ? closest.text : sentence(hard, trap);
  listButton.hidden = !list.length;
  backToTown.hidden = !one || !town;
  backToTown.textContent = town ? `Back to ${town.place.name}` : '';
  go.disabled = !target;
  go.textContent = !target ? ('looking' in scope && scope.looking ? 'Looking' : 'No curve yet') : near ? 'Try the nearest one' : list.length === 1 ? 'Try this curve' : trap ? 'Try the worst one' : 'Try the tightest one';
  if (route.isOpen) route.show('road' in scope ? scope : { town: scope.around.place }, list, speed, grip);
  map.covered = [top, dock, zoom, foot].map((part) => {
    const { left, top: above, right, bottom } = part.getBoundingClientRect();
    return [left, above, right, bottom];
  });
}

/** What the map found, in a sentence. */
function sentence(hard: readonly Meeting[], trap: Meeting | null): string {
  const ice = iceName(grip).toLowerCase();
  const curves = list.length === 1 ? '1 curve' : `${list.length} curves`;
  if ('road' in scope) {
    if (!list.length) return 'No curve here to drive. Tap another road, or search for your town.';
    if (!hard.length) return `${list.length === 1 ? 'Its curve holds' : `All ${curves} hold`} on ${ice} at this speed.`;
    return `${hard.length} of ${curves} won't hold on ${ice} at this speed.`;
  }
  const { around, looking } = scope;
  if (!list.length) return looking ? `Looking at the roads near ${around.place.name}.` : 'No curve worth a sign close by. Tap any road to check it.';
  if (!trap) return `All ${curves} nearby hold on ${ice} at this speed.`;
  return `${hard.length} of ${curves} won't hold on ${ice}. The worst is on ${trap.road.name}, ${say.far(gap(around.place, trap.curve.at))} away.`;
}

/** The part of the page the map has to itself. */
function free(): Free {
  const tall = innerWidth < 760;
  const bottom = innerHeight - dock.getBoundingClientRect().top + 20;
  if (tall && route.isOpen) return { left: 40, right: 50, top: 70, bottom: innerHeight * 0.6 + 14 };
  if (tall) return { left: 40, right: 62, top: top.getBoundingClientRect().bottom + 60, bottom };
  if (innerHeight < 560 && route.isOpen) return { left: 50, right: route.element.getBoundingClientRect().width + 40, top: 110, bottom: 60 };
  if (innerHeight < 560) return { left: 400, right: 90, top: 96, bottom: bottom - 14 };
  const side = route.isOpen ? route.element.getBoundingClientRect().width + 60 : innerWidth * 0.06;
  return { left: route.isOpen ? 70 : innerWidth * 0.3, right: side, top: 150, bottom };
}

/** Spots the view has to hold: the whole road, or the curves that matter most around a town. */
function places(): LatLon[] {
  if ('road' in scope) return scope.road.path.filter((_, i, all) => i % 24 === 0 || i === all.length - 1);
  return [scope.around.place, ...list.slice(0, 10).map((m) => m.curve.at)];
}
const frame = (seconds: number) => void map.fly(map.fit(places(), free()), seconds);

// ---- what to look at ----
function showRoad(next: WholeRoad): void {
  stopWalk();
  // The same road comes a second time, once it has been followed further.
  const longer = 'road' in scope && next.name === scope.road.name && next !== scope.road && next.length > scope.road.length;
  if (!next.curves.length) {
    if (!longer) offerNearest(next);
    return;
  }
  looking?.abort();
  closest = null;
  scope = { road: next, forward: longer && 'road' in scope ? scope.forward : true };
  map.show([next], !longer);
  refresh();
  if (framing) frame(1.5);
  if (target || longer) return;
  // Curves may all be on the way back, as on the far side of a one-way street.
  scope = { road: next, forward: false };
  refresh();
}

/** A road with nothing to drive still has a worst curve somewhere near it. */
function offerNearest(road: WholeRoad): void {
  const { name: street, at } = road;
  if ('around' in scope && list.length) {
    const best = list.reduce((a, b) => (gap(at, a.curve.at) <= gap(at, b.curve.at) ? a : b));
    closest = { curve: best.curve, text: `No curve to drive on ${street} here. The nearest is on ${best.road.name}, ${say.far(gap(at, best.curve.at))} away.` };
    refresh();
  } else {
    tell(`No curve to drive on ${street} here. Looking around it.`);
    void lookAround({ name: street, ...at });
  }
}

let looking: AbortController | null = null;
/** Puts signs on the worst curves around a place as they're found. */
async function lookAround(place: { name: string } & LatLon): Promise<void> {
  looking?.abort();
  const mine = (looking = new AbortController());
  const around = createAround(place);
  closest = null;
  scope = { around, looking: true };
  map.show([]);
  refresh();
  try {
    await roadsWithCurves(place, (road) => {
      around.add(road);
      town = around;
      map.show(around.roads, false);
      refresh();
    }, mine.signal);
  } catch (error) {
    if (!mine.signal.aborted) tell((error as Error).message);
  }
  if (mine.signal.aborted) return;
  scope = { around, looking: false };
  refresh();
  if (framing && list.length && !trips.away) frame(1.6);
}

function showTown(around: Around): void {
  closest = null;
  scope = { around, looking: false };
  map.show(around.roads, false);
  refresh();
  frame(1.2);
}

/** Puts the camera over a place, through a gust of snow when it's too far to fly. */
function travel(place: LatLon, zoomTo: number): void {
  const pose: Pose = { ...map.eye.pose, ...toUnits(place), distance: map.eye.distanceFor(zoomTo, place.lat), tilt: TILT, bearing: 0, fov: 30 };
  const away = Math.hypot(pose.x - map.eye.pose.x, pose.y - map.eye.pose.y) * map.eye.unit;
  if (away < 60_000) return void map.fly(pose, 1.3);
  gust.blow(true);
  setTimeout(() => {
    map.jump({ ...pose, distance: pose.distance * 1.35 });
    // Come down through the snow once there's land to see, but never keep anyone waiting for it.
    const began = performance.now();
    const clear = () => {
      if (map.ready < 0.6 && performance.now() - began < 2500) return void setTimeout(clear, 80);
      void map.fly(pose, 1.8, { ease: (t) => 1 - (1 - t) ** 3 });
      gust.blow(false);
    };
    setTimeout(clear, 200);
  }, 240);
}

function goToPlace(place: Place): void {
  stopWalk();
  mapPage.classList.add('used');
  framing = true;
  if (place.isRoad) {
    travel(place, 14.2);
    void map.pickAt(place, 90, place.name);
  } else {
    travel(place, innerWidth < 760 ? 12.5 : 13.4);
    void lookAround(place);
  }
}

/** Where a curve that came with the page, or with a link, really is. */
async function showWhere(curve: RealCurve): Promise<void> {
  if (!curve.at || navigator.onLine === false) return;
  mapPage.classList.add('used');
  framing = true;
  travel(curve.at, 14);
  await map.pickAt(curve.at, 60);
}

// ---- the whole road ----
function showList(open: boolean): void {
  if (!open) stopWalk();
  route.open(open);
  mapPage.classList.toggle('listing', open);
  if (open) {
    bands = true;
    refresh();
  }
  frame(1.1);
}

let walking = false;
function startWalk(): void {
  if (!('road' in scope)) return;
  const { road, forward } = scope;
  const line = stretch(road, forward, 0, road.length);
  if (line.length < 4) return;
  walking = true;
  route.walking(true);
  map.steer(walkAlong(map, {
    line: road.places(line), length: road.length,
    traps: () => list.filter((m) => m.need > 0),
    onReach(next) {
      route.reach(next);
      map.raise(next);
    },
    onEnd: stopWalk,
  }));
}

function stopWalk(): void {
  if (!walking) return;
  walking = false;
  route.walking(false);
  route.reach(null);
  map.raise(null);
  map.steer(null);
  frame(1.4);
}

/** A link from a friend opens straight on their curve. */
async function openLink(): Promise<void> {
  const challenge = decodeShare(location.hash.slice(1));
  if (!challenge) {
    if (location.hash.length > 8) tell("That link is damaged, so we couldn't open the curve. Here's the map instead.");
    return;
  }
  const curve = typeof challenge.road === 'string' ? builtInCurve(challenge.road) : challenge.road;
  if (!curve) return;
  [speed, grip] = [aSpeed(challenge.speed), aGrip(challenge.grip)];
  await trips.open({ curve, speed, grip, ...(challenge.guess === undefined ? {} : { friend: { guess: challenge.guess, from: challenge.from ?? '' } }) });
}

say.units.listeners.add(() => {
  speeds.refresh();
  refresh();
});
addEventListener('hashchange', () => void openLink());
addEventListener('resize', refresh);

// ---- start ----
map.show([home], false);
refresh();
const squares = homeSquares();
void openLink();
void homeHeights().then((heights) => {
  map.stock(heights, squares);
  requestAnimationFrame(() => {
    const pose = map.fit(places(), free());
    document.body.classList.add('ready');
    // Someone who came by a link is already on their curve. The map waits for them to come back.
    if (trips.away) {
      map.jump(pose);
      return map.rest(true);
    }
    map.jump({ ...pose, distance: pose.distance * 1.12 });
    void map.fly(pose, 1.8, { ease: (t) => 1 - (1 - t) ** 4 });
    // Fetch the 3D part while they look at the map.
    setTimeout(() => void trips.getReady(() => target), 1900);
  });
});
