/** Going from the map into a curve, and back out. The two share one camera move, so it feels like one place. */
import { cutCurve, type RealCurve } from '../../core/road';
import { flatGrid, toLatLon, toUnits, type Point } from '../../core/road/geo';
import type { Stand } from './drive/framing';
import type { Evidence, Room, RoomOptions, Visit } from './drive/room';
import { flight, gentle, type Pose } from './map/eye';
import type { WinterMap } from './map/winterMap';
import type { Meeting } from './route/wholeRoad';

export interface TripOptions {
  map: WinterMap;
  /** The speed and the ice right now. */
  conditions(): { speed: number; grip: number };
  /** Everything the room tells the page, apart from leaving. */
  room: Omit<RoomOptions, 'onBack' | 'next'>;
  /** The room's page goes in front of this. */
  before: HTMLElement;
  /** How fast to come into a curve, m/s. */
  speedInto(meeting: Meeting): number;
  /** Words for where a curve sits in what the map shows, like "Curve 17 of 58". */
  placeOf(meeting: Meeting): string;
  /** The curve to offer after this one. */
  after(meeting: Meeting): Meeting | null;
  /** About to set off: whatever the map was doing stops. */
  onLeave(): void;
  /** The page is closing in on a curve from somewhere else, so a gust of snow covers the map. */
  onGust(blowing: boolean): void;
  /** The 3D part couldn't be fetched, so the trip is off. */
  onTrouble(message: string): void;
  /** Back on the map. `elsewhere` is set when the curve wasn't one of the map's own. */
  onReturn(elsewhere: RealCurve | null): void;
}

export interface Trips {
  visit(meeting: Meeting): Promise<void>;
  /** Straight to a curve that isn't on the map: one that came with the page, or a friend's. */
  open(visit: Visit): Promise<void>;
  /** Fetches the 3D part and opens the likeliest curve out of sight, so going there is smooth from the first picture. */
  getReady(likeliest: () => Meeting | null): Promise<void>;
  readonly evidence: Evidence | null;
  readonly away: boolean;
}

const body = document.body.classList;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
/** Seconds from the map down to the road, and the part of it after which the road in 3D takes over. */
const [FLIGHT, HAND_OVER] = [2.3, 0.6];
/** How long the two pictures take to change places, in milliseconds. The page's words wait for that. */
const FADE = 460;
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
/** Resolves once nobody has touched the page for a moment, so heavy work never lands under a moving finger. */
const quiet = (() => {
  let held = 0;
  let last = 0;
  addEventListener('pointerdown', () => (held = 1), true);
  for (const type of ['pointerup', 'pointercancel'] as const) addEventListener(type, () => ([held, last] = [0, performance.now()]), true);
  for (const type of ['wheel', 'keydown'] as const) addEventListener(type, () => (last = performance.now()), { capture: true, passive: true });
  return async () => {
    while (held || performance.now() - last < 450) await new Promise((next) => setTimeout(next, 120));
  };
})();

export function createTrips(options: TripOptions): Trips {
  const { map } = options;
  let room: Room | null = null;
  let loading: Promise<Room | null> | null = null;
  let visiting: Meeting | null = null;
  let elsewhere: RealCurve | null = null;
  /** Where the map's camera was before it went in. */
  let left: Pose | null = null;
  let moving = false;
  /** How many times anyone has set off for a curve. */
  let trips = 0;

  const load = (): Promise<Room | null> => (loading ??= import('./drive/room').then(({ createRoom }) => {
    room = createRoom({
      ...options.room,
      onBack: () => void leave(),
      next() {
        const after = visiting && options.after(visiting);
        return after ? () => void trip.visit(after) : null;
      },
    });
    document.body.insertBefore(room.element, options.before);
    return room;
  }, () => (loading = null)));

  /** Back to how it was before setting off. */
  function callOff(): void {
    body.remove('diving');
    map.hideTraps(false);
    options.onGust(false);
    if (left) void map.fly(left, 0.8, { flatten: true });
    moving = false;
    options.onTrouble("The road in 3D didn't load. Check your connection and try again.");
  }

  /** What the room needs to know about one of the map's curves. */
  const visitTo = (meeting: Meeting): Visit => ({
    curve: cutCurve(meeting.road, meeting.curve, { place: meeting.road.place }), ...options.conditions(), speed: options.speedInto(meeting),
    place: options.placeOf(meeting), land: map.land,
  });

  async function leave(): Promise<void> {
    if (!room || moving || !body.contains('in-room')) return;
    moving = true;
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    body.remove('in-room');
    map.rest(false);
    const made = room;
    setTimeout(() => made.hide(), 420);
    const from = elsewhere;
    [visiting, elsewhere] = [null, null];
    if (!from && left) await map.fly(left, 1.7, { flatten: true });
    map.hideTraps(false);
    moving = false;
    options.onReturn(from);
  }

  const trip: Trips = {
    get evidence() {
      return room?.open ? room.evidence : null;
    },
    get away() {
      return body.contains('in-room') || body.contains('diving');
    },
    async visit(meeting) {
      if (moving) return;
      moving = true;
      trips++;
      options.onLeave();
      const wasIn = body.contains('in-room');
      if (!wasIn) left = { ...map.eye.pose };
      const visit = visitTo(meeting);
      body.add('diving');
      map.hideTraps(true);
      // Start moving right away, even if the 3D part is still on its way.
      if (!room) void map.fly({ ...map.eye.pose, ...toUnits(meeting.curve.at), distance: map.eye.pose.distance * 0.35 }, 2.2, { ease: (t) => t * t * (3 - 2 * t) });
      const made = await load();
      if (!made) return callOff();
      [visiting, elsewhere] = [meeting, null];
      const { stand, ready } = made.prepare(visit);
      const set = ready.then(() => made.rehearse());
      const toStand = !wasIn && standFrom(visit.curve);
      const pose = poseFor(visit.curve, stand);
      if (!toStand || !pose || calm.matches) {
        if (wasIn) body.add('between');
        else if (pose) await map.fly(pose, FLIGHT, { flatten: true });
        await set;
        made.show();
      } else {
        // The road in 3D takes over while the camera is still coming down, and flies the last part itself.
        const [from, began] = [{ ...map.eye.pose }, performance.now()];
        void map.fly(pose, FLIGHT, { flatten: true });
        await Promise.all([set, pause(FLIGHT * HAND_OVER * 1000)]);
        body.add('arriving');
        made.show(() => {
          const part = Math.min(1, (performance.now() - began) / 1000 / FLIGHT);
          return { stand: toStand(flight(from, pose, gentle(part))), there: part === 1 };
        });
        setTimeout(() => body.remove('arriving'), FADE);
      }
      body.add('in-room');
      body.remove('diving', 'between');
      // Drawing both at once is a lot. By halfway through the fade nobody sees the map stand still.
      setTimeout(() => map.rest(true), FADE / 2);
      moving = false;
    },
    async open(next) {
      if (moving) return;
      moving = true;
      trips++;
      options.onLeave();
      body.add('diving');
      options.onGust(true);
      const made = await load();
      if (!made) return callOff();
      [visiting, elsewhere] = [null, next.curve];
      await made.prepare(next).ready;
      await made.rehearse();
      made.show();
      body.add('in-room');
      body.remove('diving');
      setTimeout(() => {
        options.onGust(false);
        map.rest(true);
      }, 500);
      moving = false;
    },
    async getReady(likeliest) {
      await quiet();
      const made = await load();
      await quiet();
      const before = trips;
      const meeting = likeliest();
      if (!made || moving || !meeting || trip.away) return;
      await made.prepare(visitTo(meeting)).ready;
      await quiet();
      if (trips === before) await made.rehearse();
      // Someone may have set off in the meantime. Then the room is theirs.
      if (trips === before) made.hide();
    },
  };
  return trip;
}

/** The curve's middle is the one spot both cameras know: a place on the map, and a distance along the lane. */
function middleOf(curve: RealCurve): Point {
  let left = (curve.start + curve.end) / 2;
  for (let i = 1; i < curve.points.length; i++) {
    const [a, b] = [curve.points[i - 1], curve.points[i]];
    const gap = Math.hypot(b.x - a.x, b.y - a.y);
    if (left <= gap) return { x: a.x + ((b.x - a.x) * left) / gap, y: a.y + ((b.y - a.y) * left) / gap };
    left -= gap;
  }
  return curve.points[curve.points.length - 1];
}

/** Where the map's camera has to be to see what the 3D camera will see. */
function poseFor(curve: RealCurve, stand: Stand): Pose | null {
  if (!curve.at) return null;
  const middle = middleOf(curve);
  const at = flatGrid(curve.at).toLatLon({ x: stand.x - middle.x, y: stand.y - middle.y });
  return { ...toUnits(at), distance: stand.distance, tilt: stand.tilt, bearing: stand.bearing, fov: stand.fov };
}

/** The other way round: turns where the map's camera is into where the 3D camera sees the same. */
function standFrom(curve: RealCurve): ((pose: Pose) => Stand) | null {
  if (!curve.at) return null;
  const [middle, grid] = [middleOf(curve), flatGrid(curve.at)];
  return ({ x, y, ...rest }) => {
    const { x: east, y: north } = grid.toMetres(toLatLon({ x, y }));
    return { ...rest, x: middle.x + east, y: middle.y + north };
  };
}
