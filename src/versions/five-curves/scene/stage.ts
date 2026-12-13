import { WebGLRenderer } from 'three';
import type { CarState, Drive, Road } from '../../../core/sim';
import { makeResolution, pictureTimer } from '../../../core/world/resolution';
import { makeLens, makeOperator, type Shot } from './camera';
import { makeCar } from './car';
import type { Poster } from './inks';
import { clamp, smooth } from './line';
import { makePrint, type Print, type PrintOptions } from './print';
import { makePuffs } from './puffs';
import { LEFT, RIGHT } from './road';
import { makeShade } from './shade';
import { makeFrame, makeSkyWords, NUMBER_FOOT } from './sky';
import { makeFan, makeTracks } from './trails';

/** On a picture lower than this the words are small, and a tree would cover a whole letter. */
const SHORT = 360;

export const blankCar = (): CarState => ({ t: 0, x: 0, y: 0, psi: 0, u: 0, v: 0, r: 0, steer: 0, brake: 0, gas: 0, s: 0, n: 0 });

/** Draws one poster at a time and keeps it moving. It draws only while something moves. */
export function createStage(canvas: HTMLCanvasElement) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, stencil: true, powerPreference: 'high-performance' });
  renderer.info.autoReset = false;
  const small = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const shade = makeShade(small), u = shade.uniforms, frame = makeFrame(), lens = makeLens(), operator = makeOperator();
  const resolution = makeResolution(Math.min(devicePixelRatio || 1, small ? 2.5 : 2), 0.9, pictureTimer(renderer.getContext() as WebGL2RenderingContext));
  const words = makeSkyWords(frame, shade, () => wake());
  const car = makeCar(shade, () => wake()), tracks = makeTracks(shade), fan = makeFan(shade), puffs = makePuffs(shade);
  const company = [words.mesh, car.object, car.shadow, tracks.mesh, ...fan.meshes, puffs.mesh];
  const runs = new Set<(dt: number) => boolean | void>(), drawn = new Set<() => void>();
  let print: Print | null = null, width = 0, height = 0, shake = 0;

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setPixelRatio(resolution.scale);
    renderer.setSize(width, height, false);
    u.uScreen.value.set(width * resolution.scale, height * resolution.scale);
  }

  function draw() {
    if (!print || !width || !height) return;
    const view = operator.now, wobble = shake * shake;
    if (wobble) view.eye.y += Math.sin(u.uTime.value * 61) * wobble * 0.5;
    lens.set(view, width, height);
    frame.set(lens, view.yaw, view.shift, print.heading, width, height);
    words.resize(width, lens.horizon, resolution.scale);
    u.uTreeTop.value.x = ((NUMBER_FOOT - 0.03) * lens.horizon) / lens.focal;
    renderer.info.reset();
    renderer.render(print.scene, lens.camera);
    resolution.drawn();
    drawn.forEach((run) => run());
  }

  let asked = 0, last = 0, going = false;
  function tick(now: number) {
    asked = 0;
    const gap = now - last;
    last = now;
    if (going) resolution.measure(gap);
    const dt = going ? Math.min(gap / 1000, 0.05) : 1 / 60;
    let busy = false;
    for (const run of runs) if (run(dt)) busy = true;
    if (operator.update(dt)) busy = true;
    if (words.update(dt, calm.matches)) busy = true;
    const strict = u.uTreeTop.value.y, wanted = words.counting || height < SHORT ? 1 : 0;
    if (strict !== wanted) {
      u.uTreeTop.value.y = calm.matches ? wanted : clamp(strict + Math.sign(wanted - strict) * dt * 1.6, 0, 1);
      busy = true;
    }
    if (shake > 0) {
      shake = Math.max(0, shake - dt * 2.4);
      busy = true;
    }
    const falling = !!print?.poster.colours.snowfall && !calm.matches;
    if (falling && !held) u.uTime.value += dt;
    if (resolution.settle(!going)) resize();
    draw();
    going = busy || (falling && !held);
    if (going) ask();
  }
  let held = false;
  const ask = () => {
    if (!asked && !document.hidden) asked = requestAnimationFrame(tick);
  };
  const wake = () => ask();
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(asked);
    asked = 0;
    going = false;
    wake();
  });
  new ResizeObserver(() => {
    resize();
    operator.update(0);
    draw();
    wake();
  }).observe(canvas);

  /** Out of the lane the car climbs the ploughed snow a little. */
  function climb(state: CarState): number {
    const past = Math.max(Math.abs(Math.min(0, state.n - RIGHT + 0.6)), Math.max(0, state.n - LEFT + 0.6));
    return smooth(0, 2.6, past) * 0.45;
  }
  const seat = (state: CarState) => {
    const height = climb(state);
    car.pose({ ...state, height, locked: state.brake > 0.3, roll: height ? clamp(state.n * 0.05, -0.14, 0.14) * smooth(0, 0.4, height) : undefined }, { brake: state.brake });
  };

  /** A still copy of what is on screen, for pasting the next poster over. */
  function copy(): HTMLCanvasElement {
    draw();
    const still = document.createElement('canvas');
    still.width = canvas.width;
    still.height = canvas.height;
    still.getContext('2d')!.drawImage(canvas, 0, 0);
    return still;
  }

  return {
    shade, operator, words, fan, puffs, tracks, lens, renderer,
    get print() { return print; },
    get calm() { return calm.matches; },
    size: () => ({ width, height }),
    car,
    make: (poster: Poster, options: PrintOptions) => makePrint(poster, options, shade, frame),
    /** Put a poster up and throw the old one away. */
    put(next: Print) {
      // Only after the new one has been drawn: until then the graphics chip keeps the programs both of them use.
      const old = print;
      if (old) setTimeout(() => old.dispose(), 120);
      print = next;
      shade.paint(next.poster.colours, next.heading);
      next.scene.add(...company);
      next.castShadows(renderer);
      words.colour(next.poster.colours.type);
      fan.clear();
      car.over(next.surface.painted);
      wake();
    },
    /** Tyre marks and flying snow for a whole drive. */
    setDrive(drive: Drive | null, road: Road, icy: boolean) {
      tracks.set(drive, icy ? 'roadShade' : 'snowShade');
      puffs.set(drive, road);
    },
    pose(state: CarState) {
      seat(state);
      u.uCar.value.set(state.x, -state.y, Math.cos(state.psi), -Math.sin(state.psi));
      car.stand(state, print?.line.at(state.s, 0).psi ?? state.psi);
      wake();
    },
    setTime(t: number) {
      u.uNow.value = t;
      tracks.until(t);
      wake();
    },
    hold(still: boolean) { held = still; },
    shoot(shot: Shot, seconds = 0) {
      if (seconds && !calm.matches) operator.go(shot, seconds);
      else operator.cut(shot);
      wake();
    },
    bump() { if (!calm.matches) shake = 1; },
    /** Where a spot on the road is in the picture, in CSS pixels. `w` is 0 or less behind the camera. */
    toPage(s: number, n: number, up: number, out: { x: number; y: number; w: number }) {
      const p = print!.line.at(s, n), v = lens.camera.matrixWorldInverse.elements, q = lens.camera.projectionMatrix.elements, x = p.x, z = -p.y;
      const vx = v[0] * x + v[4] * up + v[8] * z + v[12], vy = v[1] * x + v[5] * up + v[9] * z + v[13], vz = v[2] * x + v[6] * up + v[10] * z + v[14];
      out.w = -vz;
      out.x = ((q[0] * vx + q[8] * vz) / -vz * 0.5 + 0.5) * width;
      out.y = (0.5 - ((q[5] * vy + q[9] * vz) / -vz) * 0.5) * height;
    },
    copy,
    /** The same scene drawn at another size with other words in the sky, for a picture to keep. */
    portrait(wide: number, high: number, sky: string): HTMLCanvasElement {
      const was = words.text, whole = words.counting;
      [width, height] = [wide, high];
      renderer.setPixelRatio(1);
      renderer.setSize(wide, high, false);
      words.say(sky, true);
      operator.update(0);
      const still = copy();
      words.say(was, true, whole);
      resize();
      operator.update(0);
      draw();
      return still;
    },
    onFrame(run: (dt: number) => boolean | void) {
      runs.add(run);
      wake();
      return () => void runs.delete(run);
    },
    onDrawn(run: () => void) {
      drawn.add(run);
      return () => void drawn.delete(run);
    },
    wake,
  };
}
export type Stage = ReturnType<typeof createStage>;
