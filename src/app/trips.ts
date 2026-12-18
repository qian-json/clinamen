/**
 * Going from the map to the table to the drive and back, as one continuous thing. There's always one place someone wants to
 * be, kept in the browser's own history, and one place they are. Whatever was pressed on the way, the steps between
 * the two are taken one at a time.
 */
import type { RealCurve } from '../core/road';
import { milesAt } from '../core/road/miles';
import type { SurfaceId } from '../core/sim';
import type { Drive, DriveVisit } from './drive/drive';
import type { Pose } from './map/eye';
import type { LandMap } from './map/landMap';
import { keepHills, readAddress, writeAddress } from './route/address';
import type { OnRoad, Step } from './route/lesson';
import { openCurve, realCurve, type Spot } from './route/spots';
import type { Table, TableChoice, TableVisit } from './table/table';
import type { Choices } from './ui/choices';
import { roadWords } from './table/words';
import { someone } from './ui/parked';
import { quiet } from './ui/quiet';
import { madeInPieces } from '../core/world/pieces';
import { units } from './units';

export interface TripOptions {
  map: LandMap;
  /** Puts the two big screens into the page. */
  add(element: HTMLElement): void;
  choices(): Choices;
  /** Something was changed on the table. */
  onChoice(choice: TableChoice, before: TableChoice): void;
  /** A curve is open on this road. A link can say something else than the dial. */
  onSurface(surface: SurfaceId): void;
  /** A curve is open that a link or a reload brought, so the map doesn't have it yet. */
  onBrought(curve: RealCurve): void;
  /** The line on the table, whenever it says something new. */
  onSays(line: string): void;
  /** The curve to offer after this one, at the speed to come to it. */
  after(curve: RealCurve): Spot | null;
  /** Where this curve is among the ones to slow down for on its road. Null when its road isn't on the map. */
  onRoad(curve: RealCurve): OnRoad | null;
  /** The curve before this one on its road, or after it, at the speed to come to it. */
  step(curve: RealCurve, by: Step): Spot | null;
  /** They asked for the next curve and there isn't one, so they're on their way back to the map. */
  onLast(): void;
  /** Leaving the map, or back on it. */
  onAway(away: boolean): void;
  /** Hides the map for a moment, for a curve that has no land to come out of. */
  onCloud(on: boolean): void;
  /** The toy car was tapped for the first time on this device. */
  onCarTapped(): void;
  /** They set off on a drive, free or not, which is the kind got ready for them from now on. */
  onDrove(free: boolean): void;
  /** Free drive's crashes were turned on or off. */
  onCrashes(on: boolean): void;
  onTrouble(message: string): void;
}

export interface Trips {
  open(spot: Spot): void;
  /** Straight from the map into a free drive on this curve's road. */
  freeDrive(spot: Spot): void;
  /** A curve that isn't on the map right now. */
  openCurve(curve: RealCurve): void;
  /** Gets the table and the drive ready out of sight with the likeliest curve, so going there is smooth from the first picture. */
  getReady(likeliest: Spot): void;
  /** Lays this curve out on the table right away, if the table is here. */
  layOut(spot: Spot): void;
  /** The answers on the map changed, so where the open curve is on its road may have too. */
  retell(): void;
  readonly away: boolean;
  /** Where they are, or are on the way to. */
  readonly at: 'map' | 'table' | 'drive';
  /** The address of the open curve, to send to somebody, and its road's name. */
  readonly link: string;
  readonly name: string;
}

type Want = { place: 'map' } | { place: 'table' | 'drive'; visit: DriveVisit };

/** What each page in the browser's history remembers. */
interface Page {
  /** How many pages back the map is. Missing when the first page was a link to a curve. */
  toMap?: number;
  /** It's the drive. The address doesn't say, so that a copied one opens on the table. */
  driving?: boolean;
  /** A drive with its own table on the page before, or the map for a free drive that came from there. */
  fromTable?: boolean;
  /** The drive is a free one, on the whole road. */
  free?: boolean;
  /** Which of the curves opened here it was. */
  id?: number;
}

const calm = matchMedia('(prefers-reduced-motion: reduce)');
/** Seconds the map takes to dive down to a curve, and to climb back. Long enough to see where you're going, and no longer. */
const DIVE = 0.95;
const CLIMB = 0.95;
/** Seconds the table takes to lift the block and to sink it again, and how far up the paper behind it hides the map. As in the table's model.ts. */
const [RISE, SINK, COVERED] = [1.25, 0.65, 0.55];
/** How long the table has to itself before the drive gets ready behind it, in ms. */
const SETTLED = 2500;
/** Waiting longer than this, in ms, gets something to look at. */
const WAIT = 150;
/** How long the car may still be moving at the end of a drive, in ms. */
const ROLLING = 3500;
const within = (t: number) => Math.max(0, Math.min(1, t));
const smooth = (t: number) => t * t * (3 - 2 * t);
/** How far the block has grown once it's part of the way up. */
const grown = (part: number) => smooth(within((part - 0.04) / 0.96));
/** Off at once, because someone just tapped, and gentle at the end. */
const dive = (t: number) => 1 - (1 - t) ** 2.4 * (1 + 1.4 * t);

export function createTrips(options: TripOptions): Trips {
  const { map } = options;
  let want: Want = { place: 'map' };
  let here: Want = want;
  let busy = false;
  /** Where the map was before it went in. */
  let left: Pose | null = null;
  /**
   * Every curve opened so far and how it was last seen, so Back and Forward find the very same one, sign and all, whatever
   * the address says. `brought` came by a link or a reload, and the map hasn't heard of it yet.
   */
  interface Opened { curve: RealCurve; spot: Spot | null; visit: DriveVisit; brought: boolean }
  const opened = new Map<number, Opened>();
  const openNow = () => opened.get(page().id ?? 0);
  let newest = Date.now();
  /** What lies ready on the table. */
  let laid: { visit: TableVisit; ready: Promise<void> } | null = null;
  /** The same for the drive. */
  let fuelled: { visit: DriveVisit; ready: Promise<void> } | null = null;
  /** The road someone switched to in the drive, for its table to show when they come back. */
  let switched: { curve: RealCurve; surface: SurfaceId } | null = null;

  /** Each screen can take the keyboard when it opens. */
  function add(element: HTMLElement): void {
    element.tabIndex = -1;
    element.style.outline = 'none';
    options.add(element);
  }

  // ---- the two big screens, each fetched when it's first needed ----
  type Parts = { table: Table; line: Element | null };
  let table: Promise<Parts> | null = null;
  /** Small, and all the map needs to start diving, while the table itself is still on its way. */
  let lifter: Promise<typeof import('./map/lift').liftFor> | null = null;
  const getLift = () => (lifter ??= import('./map/lift').then(({ liftFor }) => liftFor).catch((error) => {
    lifter = null;
    throw error;
  }));
  // Made a piece at a time: the map, or the dive into it, keeps moving meanwhile.
  const getTable = () => (table ??= import('./table/table').then(async ({ tableInSteps }) => {
    const made = await madeInPieces(tableInSteps({
      onDrive: (choice) => drive(choice, false),
      onFree: (choice) => drive(choice, true),
      onBack: back, onChange: changed, onStep: stepAlong,
      nudge: !options.choices().carTapped, onCarTapped: options.onCarTapped,
    }));
    function drive(choice: TableChoice, free: boolean): void {
      if (want.place === 'table') go({ place: 'drive', visit: { ...want.visit, ...choice, free } });
      else made.starting(false);
    }
    add(made.element);
    const line = made.element.querySelector('[role="status"]');
    // Only the curve being looked at speaks for the tab, not one laid out ahead of time.
    if (line) new MutationObserver(() => line.textContent && aboutHere() && options.onSays(line.textContent))
      .observe(line, { childList: true, characterData: true, subtree: true });
    return { table: made, line };
  }).catch((error) => {
    table = null;
    throw error;
  }));
  let drive: Promise<Drive> | null = null;
  const getDrive = () => (drive ??= import('./drive/drive').then(({ createDrive }) => {
    const made = createDrive({
      onBack: back,
      where() {
        const on = want.place === 'map' ? null : options.onRoad(want.visit.curve);
        return on?.at ? roadWords(on) : '';
      },
      crashes: () => options.choices().crashes,
      onCrashes: options.onCrashes,
      next() {
        const next = here.place === 'map' ? null : options.after(here.visit.curve);
        if (next) void layAhead(next);
        return next ? () => onward(next) : () => {
          home();
          options.onLast();
        };
      },
      onSurface(surface) {
        if (want.place !== 'drive') return;
        const visit = { ...want.visit, surface };
        want = here = { place: 'drive', visit };
        keep(visit);
        switched = { curve: visit.curve, surface };
        history.replaceState(page(), '', addressOf(want));
        options.onSurface(surface);
        void speak();
      },
    });
    add(made.element);
    return made;
  }).catch((error) => {
    drive = null;
    throw error;
  }));

  const same = (a: DriveVisit | undefined, b: DriveVisit) => !!a && !!a.free === !!b.free && (['curve', 'speed', 'surface', 'car', 'tyres'] as const).every((key) => a[key] === b[key]);
  /** True when the board is laid out for where they are: the same curve, road, speed, car and tyres. */
  function aboutHere(): boolean {
    if (want.place === 'map' || !laid) return false;
    const [board, here] = [laid.visit, want.visit];
    return (['curve', 'speed', 'surface', 'car', 'tyres'] as const).every((key) => board[key] === here[key]);
  }
  /** The tab says what the board says, when the board is about where they are, and only the curve's name when it isn't. */
  async function speak(): Promise<void> {
    if (want.place === 'map') return;
    // Nothing is laid out on a board that isn't there yet, so a free drive from the map doesn't make one just to say so.
    if (!table) return options.onSays('');
    const { line } = await getTable();
    options.onSays(aboutHere() && line?.textContent ? line.textContent : '');
  }
  function layOut(visit: TableVisit, on: Table): Promise<void> {
    if (!same(laid?.visit, visit)) laid = { visit, ready: on.prepare(visit) };
    return laid!.ready;
  }
  function fuel(visit: DriveVisit, made: Drive): Promise<void> {
    if (!same(fuelled?.visit, visit)) fuelled = { visit, ready: made.prepare(visit) };
    return fuelled!.ready;
  }
  function visitTo(curve: RealCurve, speed: number): TableVisit {
    const { surface, car, tyres } = options.choices();
    return { curve, name: curve.name, place: curve.place, speed, surface, car, tyres };
  }

  // ---- the address and the browser's history ----
  const addressOf = (next: Want) => (next.place === 'map' ? location.pathname + location.search : writeAddress(next.visit));
  const page = () => (history.state ?? {}) as Page;

  function go(next: Want & { visit: DriveVisit }, id = page().id): void {
    const { toMap } = page();
    const driving = next.place === 'drive';
    if (driving) options.onDrove(!!next.visit.free);
    const state: Page = { toMap: want.place === 'map' ? 1 : toMap && toMap + 1, driving, fromTable: driving, free: driving && !!next.visit.free, id };
    history.pushState(state, '', addressOf(next));
    keep(next.visit);
    want = next;
    void settle();
  }
  /** One place out: from the drive to its table, and from a table to the map, however many curves ago that was. */
  /** True from asking the browser to go back until it has, so a second click doesn't go back twice. */
  let stepping = false, stepped = 0, arrived = -Infinity;
  /** In case the browser had nowhere to go back to. */
  const goingBack = () => {
    stepping = true;
    clearTimeout(stepped);
    stepped = window.setTimeout(() => (stepping = false), 1500);
  };
  function back(): void {
    // The second click of a double click lands on the page that the first one brought back.
    if (want.place === 'map' || stepping || performance.now() - arrived < 400) return;
    if (want.place === 'drive' && page().fromTable) {
      goingBack();
      return history.back();
    }
    if (want.place === 'table') return home();
    // The first page was a link, so there's nothing of ours to go back to.
    want = { place: 'table', visit: { ...want.visit, free: false } };
    history.replaceState({ ...page(), driving: false, free: false }, '', addressOf(want));
    void settle();
  }
  /** All the way back to the map. */
  function home(): void {
    const { toMap } = page();
    if (stepping) return;
    if (toMap) {
      goingBack();
      return history.go(-toMap);
    }
    want = { place: 'map' };
    history.replaceState({}, '', addressOf(want));
    void settle();
  }
  function keep(visit: DriveVisit): void {
    const one = openNow();
    if (one) one.visit = visit;
  }
  /** The hills often come in after a curve was opened, and whoever opens this link should get the same ones. */
  async function sayHills(curve: RealCurve): Promise<void> {
    await keepHills(curve);
    if (want.place !== 'map' && want.visit.curve === curve) history.replaceState(page(), '', addressOf(want));
  }
  let writing = 0;
  function changed(choice: TableChoice): void {
    if (want.place !== 'table' || here.place !== 'table') return;
    const before = want.visit;
    const visit = { ...before, ...choice };
    want = here = { place: 'table', visit };
    keep(visit);
    if (laid) laid.visit = visit;
    options.onChoice(choice, before);
    void tellRoad(visit.curve);
    // A turning knob changes many times a second, and browsers only take so many of these.
    clearTimeout(writing);
    writing = window.setTimeout(() => want.place === 'table' && history.replaceState(page(), '', addressOf(want)), 350);
  }
  function follow(): void {
    if (stepping) arrived = performance.now();
    stepping = false;
    clearTimeout(writing);
    const said = readAddress(location.hash, options.choices());
    if (said && !openNow()) {
      // After a reload the pages before and after this one still know it by its old number.
      const id = page().id ?? ++newest;
      opened.set(id, { curve: said.curve, spot: null, visit: said, brought: true });
      history.replaceState({ ...page(), id }, '');
    }
    const one = location.hash.length > 1 && openNow();
    if (one) {
      const { curve } = one;
      // Each page in the history has its own speed, road, car and tyres. The curve is the one that's already here.
      const { driving, free } = page();
      want = { place: driving ? 'drive' : 'table', visit: { ...(said ?? one.visit), curve, name: curve.name, place: curve.place || one.visit.place || said?.place, free: !!driving && !!free } };
      if (want.place === 'table' && switched?.curve === curve) {
        want.visit.surface = switched.surface;
        history.replaceState(page(), '', addressOf(want));
      }
    } else {
      want = { place: 'map' };
      if (location.hash.length > 1) {
        options.onTrouble('That link is broken. Here’s the map.');
        history.replaceState({}, '', addressOf(want));
      }
    }
    switched = null;
    void settle();
  }
  addEventListener('popstate', follow);
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented || want.place === 'map' || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    back();
  });

  // ---- getting from here to there ----
  const there = () => here.place === want.place && (here.place === 'map' || (here.visit.curve === (want as { visit: DriveVisit }).visit.curve && !!here.visit.free === !!(want as { visit: DriveVisit }).visit.free));
  const spotOf = (curve: RealCurve) => [...opened.values()].find((one) => one.curve === curve)?.spot ?? null;
  /** The table lifts every block out of the middle of the window. The map always has that curve there when there's land to see. */
  const middle = () => ({ x: innerWidth / 2, y: innerHeight / 2 });

  async function settle(): Promise<void> {
    if (busy) return;
    busy = true;
    while (!there()) {
      const next = want;
      try {
        if (next.place !== 'map') {
          options.onAway(true);
          if (next.visit.curve.at) units.follow(milesAt(next.visit.curve.at));
        }
        await step(next);
        here = next;
        if (next.place !== 'map') {
          options.onSurface(next.visit.surface);
          const one = openNow();
          if (one?.brought && one.curve === next.visit.curve && one.curve.at) {
            one.brought = false;
            // The way back goes to this curve, not to where the map happened to be.
            left = null;
            options.onBrought(next.visit.curve);
          }
          void sayHills(next.visit.curve);
        }
      } catch (error) {
        if (import.meta.env.DEV) console.error(error);
        options.onTrouble('That didn’t load. Check your connection and try again.');
        await stepBack();
      }
    }
    busy = false;
    // A Watch it that was called off on the way.
    void table?.then(({ table }) => here.place === 'table' && table.starting(false), () => {});
  }

  /** A part of the page couldn't be fetched, so they stay where they are, or go back to the map if that was never reached. */
  async function stepBack(): Promise<void> {
    someone.driving = false;
    fuelled = laid = null;
    if (here.place !== 'table') {
      const made = await table?.then(({ table }) => table, () => null);
      await made?.hide();
      here = { place: 'map' };
    }
    want = here;
    history.replaceState(here.place === 'map' ? {} : { ...page(), driving: false, fromTable: false }, '', addressOf(here));
    if (here.place === 'map') await toMap(null);
    else options.onCloud(false);
  }

  async function step(next: Want): Promise<void> {
    someone.driving = false;
    if (next.place === 'map') {
      if (here.place === 'drive') {
        map.rest(false);
        await (await getDrive()).hide();
        await toMap(null);
      } else if (here.place === 'table') await sinkBack(here.visit);
      return;
    }
    if (here.place === 'map') left = { ...map.eye.pose };
    if (next.place === 'drive') return startDrive(next.visit);
    if (here.place === 'map') return liftOut(next.visit);
    const { table } = await getTable();
    // Back from the drive, or on to another curve.
    const leaving = here.place === 'drive' ? (await getDrive()).hide() : table.hide();
    if (here.place === 'table') await leaving;
    await layOut(next.visit, table);
    table.along(options.onRoad(next.visit.curve));
    await Promise.all([leaving, table.show(middle())]);
    table.focus();
    // Laid out ahead of time, its words came before it was this curve's turn.
    await speak();
  }

  async function startDrive(visit: DriveVisit): Promise<void> {
    if (here.place === 'map') options.onCloud(true);
    someone.driving = true;
    // Watch it answers at once, however long the road takes.
    const board = here.place === 'table' ? (await getTable()).table : null;
    try {
      const made = await getDrive();
      await fuel(visit, made);
      fuelled = null;
      const leaving = board ? board.hide() : here.place === 'drive' ? made.hide() : null;
      await Promise.all([made.show(), leaving]);
      map.rest(true);
      options.onCloud(false);
      made.element.focus({ preventScroll: true });
      void speak();
    } finally {
      board?.starting(false);
    }
  }

  /** A wait longer than a moment gets the cloud and its planted sign, so it's plain something is coming. */
  function shown<T>(what: Promise<T>): Promise<T> {
    const waiting = window.setTimeout(() => options.onCloud(true), WAIT);
    return what.finally(() => clearTimeout(waiting));
  }

  /** The map flies down, the ground there comes loose, and the table takes it. */
  async function liftOut(visit: TableVisit): Promise<void> {
    const coming = getTable();
    const liftFor = await shown(getLift());
    const spot = spotOf(visit.curve);
    const lift = spot && liftFor(visit.curve, spot.back[visit.surface], innerWidth, innerHeight);
    const ready = coming.then(({ table }) => layOut(visit, table));
    // Nobody is left with an unanswered promise if the dive is done first.
    ready.catch(() => {});
    map.busy = true;
    if (lift) {
      options.onCloud(false);
      await map.fly(lift(0), DIVE, { ease: dive, each: (part) => (map.relief = 1 - smooth(within((part - 0.3) / 0.65))) });
      await shown(ready);
      options.onCloud(false);
      const { table } = await coming;
      table.along(options.onRoad(visit.curve));
      // As the block grows the map comes along, until the paper behind the board hides it.
      void map.play(RISE * COVERED, (part) => lift(grown(part * COVERED))).then(() => map.rest(true));
      table.element.animate({ opacity: [0, 1] }, 180);
      await table.show(calm.matches ? undefined : middle());
    } else {
      options.onCloud(true);
      await ready;
      const { table } = await coming;
      table.along(options.onRoad(visit.curve));
      await table.show(middle());
      map.rest(true);
      options.onCloud(false);
    }
    (await coming).table.focus();
    void speak();
    void fuelUp();
  }

  /** While someone looks at a curve on the table, its road gets ready to be driven. */
  async function fuelUp(): Promise<void> {
    await new Promise((done) => setTimeout(done, SETTLED));
    await quiet();
    const made = await getDrive().catch(() => null);
    await quiet();
    if (made && !busy && here.place === 'table') void fuel(ahead(here.visit), made);
  }
  /** The kind of drive they took last, free or not. Pressing the other one starts it at once all the same. */
  const ahead = (visit: TableVisit): DriveVisit => ({ ...visit, free: options.choices().freeLast });

  /** The other way round. The map may have been somewhere else, when this was the next curve after another one. */
  async function sinkBack({ curve, surface }: TableVisit): Promise<void> {
    const [{ table }, liftFor] = await Promise.all([getTable(), getLift()]);
    const spot = spotOf(curve);
    const lift = spot && liftFor(curve, spot.back[surface], innerWidth, innerHeight);
    if (lift) {
      map.relief = 0;
      map.jump(lift(1));
    }
    map.rest(false);
    const sinking = table.hide();
    if (lift) {
      table.element.animate({ opacity: [1, 0] }, { delay: SINK * 1000 - 170, duration: 170, fill: 'forwards' }).finished.then((fade) => sinking.then(() => fade.cancel()), () => {});
      await map.play(SINK, (part) => lift(grown(1 - part)));
    }
    await sinking;
    await toMap(lift && spot);
  }

  /** Up to where the map was. With a sign to come from, it flies. */
  async function toMap(from: Spot | null): Promise<void> {
    map.rest(false);
    options.onCloud(false);
    let told = false;
    // The words and the dial come back once the land is spread out again.
    const tell = () => {
      if (!told) options.onAway(false);
      told = true;
    };
    if (left && from) {
      await map.fly(left, CLIMB, {
        each(part) {
          map.relief = smooth(within(part / 0.75));
          if (part > 0.7) tell();
        },
      });
    } else if (left) map.jump(left);
    tell();
    map.relief = 1;
    map.busy = false;
    map.focus(from);
    left = null;
  }

  function open(curve: RealCurve, spot: Spot | null, speed: number): void {
    const visit = visitTo(curve, speed);
    opened.set(++newest, { curve, spot, visit, brought: false });
    go({ place: 'table', visit }, newest);
  }

  /** The next curve with everything as it was on the last one. */
  function nextVisit(spot: Spot, { surface, car, tyres }: TableVisit): TableVisit {
    return { ...visitTo(openCurve(spot), spot.speed), surface, car, tyres };
  }
  function onward(spot: Spot): void {
    if (here.place === 'map') return;
    const visit = nextVisit(spot, here.visit);
    opened.set(++newest, { curve: visit.curve, spot, visit, brought: false });
    go({ place: 'table', visit }, newest);
  }
  /** One curve along the road from the one on the board, without driving it. Pressed again on the way, it goes on from there. */
  function stepAlong(by: Step): void {
    if (want.place !== 'table') return;
    const spot = options.step(want.visit.curve, by);
    if (!spot) return;
    const visit = nextVisit(spot, want.visit);
    opened.set(++newest, { curve: visit.curve, spot, visit, brought: false });
    go({ place: 'table', visit }, newest);
  }
  /** The board says where its curve is on the road. */
  async function tellRoad(curve: RealCurve): Promise<void> {
    if (!table || want.place !== 'table' || here.place !== 'table' || want.visit.curve !== curve) return;
    const made = await table.then(({ table }) => table, () => null);
    if (made && want.place === 'table' && want.visit.curve === curve) made.along(options.onRoad(curve));
  }
  /** While someone reads how the drive went, the next curve is laid out on the table out of sight, so Next curve is quick. */
  async function layAhead(spot: Spot): Promise<void> {
    const from = here;
    // The car rolls on for a few seconds after the words come.
    await new Promise((done) => setTimeout(done, ROLLING));
    await quiet();
    if (busy || here !== from || want !== from || from.place !== 'drive' || !table) return;
    const { table: made } = await table;
    if (!busy && here === from) void layOut(nextVisit(spot, from.visit), made).catch(() => {});
  }

  const trips: Trips = {
    open: (spot) => open(openCurve(spot), spot, spot.speed),
    freeDrive(spot) {
      const curve = openCurve(spot);
      const visit = { ...visitTo(curve, spot.speed), free: true };
      opened.set(++newest, { curve, spot, visit, brought: false });
      go({ place: 'drive', visit }, newest);
    },
    openCurve: (curve) => open(curve, null, options.choices().speed),
    async getReady(likeliest) {
      const idle = async () => {
        await quiet();
        return !busy && want.place === 'map';
      };
      try {
        if (!(await idle())) return;
        void getLift().catch(() => {});
        const { table } = await getTable();
        const visit = visitTo(realCurve(likeliest), likeliest.speed);
        if (!(await idle())) return;
        await layOut(visit, table);
        if (!(await idle())) return;
        const made = await getDrive();
        // Only the first time. After that everything it's made of is there, and the road itself is quick.
        if (!fuelled && (await idle())) await fuel(ahead(visit), made);
      } catch {
        // Offline, most likely. It's tried again when someone picks a curve.
      }
    },
    layOut(spot) {
      if (table && !busy && want.place === 'map') void table.then((made) => layOut(visitTo(realCurve(spot), spot.speed), made.table), () => {});
    },
    retell() {
      if (want.place === 'table') void tellRoad(want.visit.curve);
    },
    get away() {
      return want.place !== 'map';
    },
    get at() {
      return want.place;
    },
    get name() {
      return want.place === 'map' ? '' : want.visit.name;
    },
    get link() {
      return location.origin + addressOf(want).replace(/^#/, `${location.pathname}#`);
    },
  };
  // Once the page has all its parts, because a link opens its curve right away.
  if (location.hash) queueMicrotask(follow);
  return trips;
}
