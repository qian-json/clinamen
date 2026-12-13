import '@fontsource-variable/overpass/wght.css';
import { builtInCurve, CURVE_CREDIT, decodeShare, toRoad } from '../../core/road';
import { CAR, createSim, G, mpsToMph, type Setup } from '../../core/sim';
import { createStage } from '../../core/world';
import { CABIN_LAYER, makeCabin, type Cabin } from './cabin/cabin';
import { FONT } from './cabin/dial';
import { EVERY, sweeping } from './cabin/glass';
import { makeHandles } from './cabin/handles';
import { layoutFor, type Layout } from './cabin/layout';
import { onPage, pinTo } from './cabin/pin';
import { fitLens, makeSeat } from './cabin/seat';
import { goodStart } from './drive/case';
import type { Controls } from './drive/hands';
import { listen } from './drive/input';
import { snowyNight } from './look';
import { makeManual } from './panels/manual';
import { makeRoads, type Choice } from './panels/roads';
import { makeSend, radiusOf, type Sendable } from './panels/send';
import { makePlace } from './place';
import { makeOncoming } from './roadside/oncoming';
import { makeGhost, type Ghost } from './roadside/ghost';
import { firstRoad, fromTightest } from './roads';
import { makeSound } from './sound';
import { makeStory, usualSpeed, type Friend } from './story';
import { makeUnit } from './unit';
import { surfaceName } from './words';

const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = get<HTMLCanvasElement>('view'), glass = get('glass'), dash = get('dash'), pedal = get('pedal'), gust = get('gust');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, touch = matchMedia('(pointer: coarse)').matches;

/** Pixels the picture may have before it costs more than it shows, on the laptops this was tuned on. */
const PIXELS = 2.9e6;
const sharpest = Math.max(1, Math.min(2, Math.sqrt(PIXELS / (innerWidth * innerHeight))));

const stage = createStage(canvas, snowyNight, { sharpest, calm, restAfter: 1e9 });
const { camera } = stage.view;
stage.scene.add(camera);
camera.layers.enable(CABIN_LAYER);

const sim = createSim(), sound = makeSound();
const road = firstRoad();
stage.setRoad(road, { seed: 3 });
const place = makePlace(stage, road);
// Snow rushing at you is a lot of movement, so people who asked for less of it don't get it.
const oncoming = calm ? null : makeOncoming(place.world, touch ? 4000 : 5000);
if (oncoming) {
  oncoming.mesh.layers.set(CABIN_LAYER);
  stage.scene.add(oncoming.mesh);
}
const controls: Controls = { steer: 0, brake: 0, gas: 0, taken: false, cruise: null };

// The dials are drawn with the road-sign letters, so those come first.
await Promise.race([document.fonts.load(`700 98px ${FONT}`), new Promise((go) => setTimeout(go, 1200))]);

// ---- the car around you ----
let layout: Layout = layoutFor(innerWidth, innerHeight), cabin: Cabin = makeCabin(layout, place.world.uNoise), fov = fitLens(camera, layout);
camera.add(cabin.object);
const eye = camera.position.clone();
const seat = makeSeat(() => place.road, eye, () => cabin.object, () => fov);
stage.view.cut(seat.shot);

const gripOf = (at: number) => 0.07 * (0.8 / 0.07) ** at, shareOf = (grip: number) => Math.max(0, Math.min(1, Math.log(grip / 0.07) / Math.log(0.8 / 0.07)));
/** Plain ice, in the middle of what's been measured. */
const ICE = 0.12;
let share = shareOf(ICE);

const unit = makeUnit((at) => story.slide(at));
let ghost: Promise<Ghost> | null = null;
const story = makeStory({
  stage, place, sim, controls, touch, calm,
  show: unit.show,
  time(at, words) {
    unit.time(at, words);
    handles.time(at, words);
  },
  gust(then) {
    gust.classList.add('on');
    setTimeout(() => {
      then();
      setTimeout(() => gust.classList.remove('on'), 90);
    }, calm ? 0 : 460);
  },
  pickRoad: () => roads.open(),
  send: () => sendNow(),
  ghost: () => (ghost ??= makeGhost().then((made) => {
    stage.scene.add(made.object);
    warm();
    return made;
  })),
  thump: sound.thump,
  // As near as a sign three metres aside, with its top two metres above your eyes, can be and still be whole in the picture.
  sight: () => Math.max(6, (3.4 * layout.focal) / (layout.width * 0.33), (2 * layout.focal) / (layout.horizon - 8)),
  real: () => 'points' in onRoad,
  dialled() {
    share = shareOf(story.setup.grip);
    showDials();
  },
});

const handles = makeHandles({
  speed(mph, done) {
    story.speed(mph, done);
    showDials();
  },
  ice(at, done) {
    share = at;
    story.grip(gripOf(at), done);
    showDials();
  },
  pull(amount) {
    lever = amount;
    story.pull(amount);
  },
});
let lever = 0, leverNow = 0;
function showDials() {
  handles.set(mpsToMph(story.setup.speed), share, surfaceName(story.setup.grip));
}

// ---- which road ----
let onRoad: Sendable['road'] = { radius: road.curve.radius, name: road.name ?? '' };
const credit = get<HTMLAnchorElement>('credit');
Object.assign(credit, { textContent: CURVE_CREDIT.text, href: CURVE_CREDIT.url });

/** Puts another road under the car, behind a gust of snow. */
function drive(choice: Choice, setup?: Setup, friend?: Friend): void {
  gust.classList.add('on');
  setTimeout(async () => {
    const next = 'curve' in choice ? fromTightest(toRoad(choice.curve)) : firstRoad(choice.radius);
    if (!(await stage.loadRoad(next, { seed: 3 }))) return;
    // The mirror waits one picture, until the stage has counted the new trees.
    mirrorTurn = 1;
    onRoad = 'curve' in choice ? choice.curve : { radius: choice.radius, name: next.name ?? '' };
    credit.hidden = !('curve' in choice);
    // A road someone just picked starts icy, at a speed where there's something to find.
    story.begin(next, setup ?? { speed: goodStart(next, usualSpeed('curve' in choice ? choice.curve.speedLimit : undefined), ICE), grip: ICE }, friend ?? null);
    share = shareOf(story.setup.grip);
    showDials();
    gust.classList.remove('on');
  }, calm ? 0 : 460);
}
const roads = makeRoads((choice) => drive(choice)), manual = makeManual(), send = makeSend();
const sendNow = () => {
  const { guessMetres: guess, brakeMetres: brakes, ...rest } = story.result;
  send.open({ road: onRoad, guess, brakes, ...rest });
};
// Time may be standing still, and then nothing else would get the pictures going again.
for (const panel of document.querySelectorAll('dialog')) panel.addEventListener('close', () => stage.redraw());
get('key-road').addEventListener('click', roads.open);
get('key-send').addEventListener('click', sendNow);
get('key-manual').addEventListener('click', () => manual.open(story.road, { ...story.setup }, story.result.known ? story.found() : null));

/** A friend's link opens on their road, with their settings. */
function follow(): boolean {
  const asked = decodeShare(location.hash.slice(1));
  if (!asked) return false;
  const radius = typeof asked.road === 'string' ? radiusOf(asked.road) : null;
  const curve = typeof asked.road === 'string' ? builtInCurve(asked.road) : asked.road;
  if (!curve && radius === null) return false;
  const friend = asked.guess === undefined && !asked.from ? undefined : { name: asked.from || 'Your friend', metres: asked.guess ?? null };
  drive(curve ? { curve } : { radius: radius! }, { speed: asked.speed, grip: asked.grip }, friend);
  return true;
}
window.addEventListener('hashchange', follow);

// ---- hands and feet ----
const input = listen(glass, controls, () => story.touched());
let dragged: number | null = null;
glass.addEventListener('pointerdown', (e) => {
  story.hurry();
  if (story.mode !== 'stopped') return;
  dragged = e.clientX;
  glass.setPointerCapture(e.pointerId);
});
glass.addEventListener('pointermove', (e) => {
  if (dragged === null) return;
  // A drag across most of the glass is about eight seconds.
  story.drag(((e.clientX - dragged) / (innerWidth * 0.75)) * 8);
  dragged = e.clientX;
});
for (const kind of ['pointerup', 'pointercancel'] as const) glass.addEventListener(kind, () => { dragged = null; });
window.addEventListener('wheel', (e) => { if (story.mode === 'stopped') story.drag(-(Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * 0.004); }, { passive: true });
// Enter presses the main button on the trip screen, so nobody has to tab their way to it.
window.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.repeat && e.target === document.body) document.querySelector<HTMLElement>('#acts .main')?.click();
});
let fresh = false;
window.addEventListener('keydown', (e) => {
  // A key still held from braking doesn't count. Time only moves for a fresh press.
  if (!e.repeat) fresh = story.mode === 'stopped';
  if (story.mode !== 'stopped' || !fresh || (e.target instanceof Element && e.target.closest('input, dialog, [role=slider]'))) return;
  const by = { ArrowLeft: -0.1, ArrowDown: -0.1, ArrowRight: 0.1, ArrowUp: 0.1 }[e.key];
  if (by) story.drag(by);
});
for (const [kind, down] of [['pointerdown', true], ['pointerup', false], ['pointercancel', false], ['pointerleave', false]] as const) {
  pedal.addEventListener(kind, () => input.pedal(down));
}
// Otherwise lifting the thumb after time stops would tap whatever button has just appeared there.
pedal.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
get('key-sound').addEventListener('click', (e) => {
  sound.toggle();
  (e.currentTarget as HTMLElement).setAttribute('aria-pressed', String(sound.on));
  sound.click();
});

const tiltKey = get('key-tilt');
tiltKey.hidden = !(touch && isSecureContext && 'DeviceOrientationEvent' in window);
tiltKey.addEventListener('click', async () => {
  const on = await input.tilt();
  tiltKey.setAttribute('aria-pressed', String(on));
});

// ---- every picture ----
let clock = 0, wipe = 0, mirrorTurn = 0, gauge = 35, turned = 0;
stage.onFrame((dt) => {
  // Reading the manual or picking a road stops the car where it is.
  if (document.querySelector('dialog[open]')) return false;
  const driving = story.mode === 'rolling' || story.mode === 'clear', moving = driving || story.mode === 'watching';
  input.update(dt, driving);
  story.update(dt);
  if (controls.gas) showDials();
  const { moment, pace } = story, on = moving || story.mode === 'stopping';
  // Waiting somewhere, the wipers keep going. Frozen, they only move when time is pulled.
  // Coming to a stop, they finish their stroke, so nothing hides the last board.
  if (story.mode === 'stopping') clock += sweeping(clock) ? dt * 1.2 : Math.min(dt * pace, EVERY - (clock % EVERY) - 0.001);
  else clock += dt * (story.mode === 'looking' || story.mode === 'parked' ? 1 : pace);

  stage.setCar(moment, { head: 1, tail: 1, brake: Math.min(1, moment.brake * 9) });
  const ground = stage.view.subject.at.y;
  // Anti-lock brakes: the tires let go and catch again a dozen times a second, and the whole car feels it.
  const lockup = driving && moment.brake * CAR.fullBrake > 0.85 * story.setup.grip * G ? Math.min(1, moment.u / 6) : 0;
  seat.update(moment, ground, dt, clock, calm, moving, lockup, driving ? controls.steer : 0);

  oncoming?.update(eye, dt);

  gauge += (mpsToMph(Math.hypot(moment.u, moment.v)) - gauge) * (1 - Math.exp(-10 * dt));
  cabin.dial.needle(gauge);
  cabin.dial.tab(mpsToMph(story.setup.speed));
  cabin.dial.odometer(moment.s);
  cabin.knob.turn(share);
  // The wheel goes where the hands go at once. The car takes its time.
  turned += (moment.steer * 15.5 + (driving ? controls.steer * 0.45 : 0) - turned) * (1 - Math.exp(-22 * dt));
  cabin.wheel.turn(turned + (calm ? 0 : lockup * 0.012 * Math.sin(clock * 80)));
  leverNow += (lever - leverNow) * (1 - Math.exp(-18 * dt));
  cabin.lever.pull(leverNow);
  cabin.lever.glow(story.mode === 'stopped' ? 0.45 + 0.3 * Math.sin(performance.now() / 420) : 0);
  cabin.glass.set(clock, 0.06 + 0.5 * seat.bounce, 1);
  cabin.light(1, 0.1 + 1.7 * seat.bounce);

  const wiped = Math.floor(clock / EVERY);
  if (wiped !== wipe) {
    wipe = wiped;
    if (pace > 0.3) sound.wipe();
  }
  unit.ahead(place.road, moment);
  const past = Math.max(0, Math.abs(moment.n) - 2.2);
  sound.update({
    speed: Math.hypot(moment.u, moment.v), gas: moment.gas, pace: on ? pace : story.mode === 'looking' || story.mode === 'parked' ? 0 : pace,
    slide: Math.min(1, Math.abs(moment.v + (moment.u > 1 ? (moment.r * moment.u - moment.ay) * 0.25 : 0)) / 1.4 + (moment.brake > 0.02 ? 0.35 : 0)),
    lockup, snow: Math.min(1, past / 1.5), rough: Math.min(1, story.setup.grip / 0.8),
  });

  if (mirrorTurn++ % 2 === 0) cabin.behind(stage.renderer, stage.scene, eye.x, eye.y, eye.z, moment.psi);
  document.body.dataset.mode = story.mode;
  pedal.hidden = !(touch && story.mode === 'rolling');
  pedal.classList.toggle('down', input.braking);
  return true;
});

const surface = get('surface'), label = { x: 0, y: 0 };
const corners = [0, 1, 2, 3].map(() => ({ x: 0, y: 0 }));
stage.onDrawn(() => {
  cabin.screen.forEach((corner, i) => onPage(corner, camera, layout.width, layout.height, corners[i]));
  pinTo(unit.element, unitSize.width, unitSize.height, corners);
  onPage(cabin.knob.label, camera, layout.width, layout.height, label);
  surface.style.transform = `translate(${label.x.toFixed(1)}px, ${label.y.toFixed(1)}px) translate(-50%, -50%)`;
});

// ---- a new window size means a new car ----
const unitSize = { width: 344, height: 240 };
function arrange() {
  handles.place(layout);
  unitSize.width = layout.unit.natural.width;
  unitSize.height = layout.unit.natural.height;
  Object.assign(unit.element.style, { width: `${unitSize.width}px`, height: `${unitSize.height}px` });
  document.body.dataset.shape = layout.low ? 'low' : layout.kind;
  // On a tablet the brake hangs above the trip screen instead of covering it.
  pedal.style.setProperty('--above', layout.low || layout.kind === 'tall' ? '14px' : `${Math.round(layout.height - layout.unit.y + layout.unit.height / 2 + 16)}px`);
  // On a phone the choices sit under your thumb, where the brake is while you drive.
  get(layout.low || layout.kind === 'tall' ? 'thumb' : 'screen').append(get('acts'));
}
let resizing = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizing);
  resizing = window.setTimeout(() => {
    layout = layoutFor(innerWidth, innerHeight);
    cabin.dispose();
    cabin = makeCabin(layout, place.world.uNoise);
    camera.add(cabin.object);
    fov = fitLens(camera, layout);
    arrange();
    stage.redraw();
  }, 120);
});

/** Signs and marks that nobody has seen yet get compiled now, in the background, instead of when they first show. */
function warm() {
  void stage.renderer.compileAsync(stage.scene, camera);
  cabin.mirror.warm(stage.renderer, stage.scene);
}

arrange();
showDials();
story.begin(road, story.setup);
follow();
dash.classList.add('ready');
setTimeout(warm, 500);
