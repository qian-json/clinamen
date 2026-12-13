/**
 * Everything you can take hold of on the model: the car, the road, the knob and the thermometer. A touch
 * anywhere else scrolls the page as usual. The same four things are real sliders for the keyboard.
 */
import type { Model } from '../model/model';
import { HALF, OTHER } from '../model/land';
import { nearestOnRoad, onBlock } from '../model/place';
import { FASTEST, SLOWEST } from '../model/tray';
import { TIGHTEST, WIDEST } from '../play/course';
import type { Story } from '../play/types';
import { feet } from '../play/units';
import { COLDEST, WARMEST } from '../play/weather';
import { where } from './words';

type Grip = 'car' | 'speed' | 'heat' | 'bend';

export interface Hands {
  readonly holding: Grip | null;
  onUse(run: (grip: Grip | null) => void): void;
}

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

export function createHands(model: Model, story: Story, canvas: HTMLCanvasElement): Hands {
  const watchers: ((grip: Grip | null) => void)[] = [];
  const inputs = Object.fromEntries((['car', 'speed', 'heat', 'bend'] as const).map((name) => [name, document.getElementById(`hand-${name}`) as HTMLInputElement])) as Record<Grip, HTMLInputElement>;
  const host = document.getElementById('hands')!;
  const patches = Object.fromEntries((['car', 'speed', 'heat', 'bend'] as const).map((name) => [name, inputs[name].parentElement!])) as Record<Grip, HTMLElement>;
  // The curve isn't a rectangle, so it gets a row of patches. The first one holds its slider.
  const alongBend = [patches.bend, ...Array.from({ length: 6 }, () => Object.assign(document.createElement('div'), { className: 'hand' }))];
  host.prepend(...alongBend);
  let holding: Grip | null = null;
  let pointer = -1;
  let knobAngle = 0;
  let mph = story.mph;
  let carAt = { x: 0, y: 0 };

  const use = (grip: Grip | null) => {
    holding = grip;
    canvas.classList.toggle('holding', !!grip);
    host.classList.toggle('holding', !!grip);
    for (const watch of watchers) watch(grip);
  };

  const carOnPage = () => {
    const { x, y } = story.where;
    return model.toPage(x, y, model.heightAt(x, y) * 0.5 + 0.7);
  };

  /** What a finger or a mouse at this spot would take hold of. */
  function what(px: number, py: number, finger: boolean): Grip | null {
    const car = carOnPage();
    const reach = finger ? 48 : 42;
    if (Math.hypot(px - car.x, (py - car.y) * 1.15) < reach) return 'car';
    const deck = model.under(px, py, model.tray.knob.y + 1.7 * model.block.scale);
    if (deck) {
      const { knob, cold, warm, knobSize } = model.tray;
      if (Math.hypot(deck.x - knob.x, deck.y + knob.z) < knobSize * 1.35) return 'speed';
      const tube = model.under(px, py, cold.y)!;
      const { scale } = model.block;
      if (tube.x > cold.x - 7 * scale && tube.x < warm.x + 3 * scale && Math.abs(tube.y + cold.z) < (finger ? 4.6 : 3) * scale) return 'heat';
    }
    if (story.course.kind === 'bend') {
      const ground = model.under(px, py, 0);
      const { road, width, depth } = model.block;
      if (ground && Math.abs(ground.x) < width / 2 + 2 && Math.abs(ground.y) < depth / 2 + 2) {
        const near = nearestOnRoad(model.block, ground.x, ground.y);
        const slack = finger ? 3 : 1;
        if (near.n < HALF + OTHER + slack && near.n > -HALF - slack && near.s > road.curve.start + 4) return 'bend';
      }
    }
    return null;
  }

  /** The bend that passes under the pointer: one circle leaves the straight road and goes through any spot. */
  function bendTo(px: number, py: number): void {
    const ground = model.under(px, py, 0);
    if (!ground) return;
    const { road } = model.block;
    const i = Math.round(road.curve.start / road.ds);
    const [dx, dy] = [ground.x - road.x[i], ground.y - road.y[i]];
    const [c, s] = [Math.cos(road.psi[i]), Math.sin(road.psi[i])];
    const along = dx * c + dy * s;
    const across = dy * c - dx * s - bendOff;
    if (along < 2) return;
    const radius = across > 0.4 ? (along * along + across * across) / (2 * across) : WIDEST;
    setBend(clamp(radius, TIGHTEST, WIDEST));
  }
  let bendOff = 0;

  function setBend(radius: number): void {
    const rounded = Math.round(radius * 4) / 4;
    if (story.course.kind === 'bend' && Math.abs(story.course.radius - rounded) < 0.2) return;
    story.setCourse({ kind: 'bend', radius: rounded });
  }

  const angleAt = (px: number, py: number): number => {
    const { knob } = model.tray;
    const spot = model.under(px, py, knob.y + 2 * model.block.scale);
    return spot ? Math.atan2(spot.x - knob.x, spot.y + knob.z) : 0;
  };

  const heatTo = (px: number, py: number): void => {
    const { cold, warm } = model.tray;
    const spot = model.under(px, py, cold.y);
    if (!spot) return;
    const degrees = clamp(COLDEST + ((spot.x - cold.x) / (warm.x - cold.x)) * (WARMEST - COLDEST), COLDEST, WARMEST);
    if (Math.abs(degrees - story.degrees) > 0.1) story.setDegrees(degrees);
  };

  function start(grip: Grip, px: number, py: number): void {
    use(grip);
    if (grip === 'car') {
      const { x, y } = story.where;
      const ground = model.under(px, py, 0.8);
      carAt = ground ?? { x, y };
      story.grab(carAt.x, carAt.y);
    } else if (grip === 'speed') {
      knobAngle = angleAt(px, py);
      mph = story.mph;
    } else if (grip === 'heat') {
      heatTo(px, py);
    } else {
      const ground = model.under(px, py, 0)!;
      // Hold the road where it was taken, not by its middle.
      bendOff = nearestOnRoad(model.block, ground.x, ground.y).n;
    }
  }

  function move(px: number, py: number): void {
    if (holding === 'car') {
      const ground = model.under(px, py, 0.8);
      if (ground) story.pull(ground.x, ground.y);
    } else if (holding === 'speed') {
      const angle = angleAt(px, py);
      const turned = Math.atan2(Math.sin(angle - knobAngle), Math.cos(angle - knobAngle));
      knobAngle = angle;
      mph = clamp(mph + (turned / 4.8) * (FASTEST - SLOWEST), SLOWEST, FASTEST);
      if (Math.abs(mph - story.mph) > 0.15) story.setSpeed(mph);
    } else if (holding === 'heat') {
      heatTo(px, py);
    } else if (holding === 'bend') {
      bendTo(px, py);
    }
  }

  /** `lost` when the browser took the finger away, which isn't letting go on purpose. */
  function stop(lost: boolean): void {
    const was = holding;
    use(null);
    pointer = -1;
    if (was === 'car') story.letGo(lost);
    if (was === 'speed') story.setSpeed(Math.round(story.mph));
  }

  for (const surface of [canvas, host]) {
    surface.addEventListener('pointerdown', (event) => {
      if (pointer >= 0 || event.button !== 0 || story.phase === 'driving' || story.phase === 'waiting') return;
      const grip = what(event.clientX, event.clientY, event.pointerType !== 'mouse');
      if (!grip) return;
      pointer = event.pointerId;
      surface.setPointerCapture(pointer);
      start(grip, event.clientX, event.clientY);
    });
    surface.addEventListener('pointermove', (event) => {
      if (event.pointerId === pointer) move(event.clientX, event.clientY);
      else if (surface === canvas && pointer < 0 && event.pointerType === 'mouse') canvas.classList.toggle('over', !host.hidden && story.phase !== 'driving' && !!what(event.clientX, event.clientY, false));
    });
    surface.addEventListener('pointerup', (event) => void (event.pointerId === pointer && stop(false)));
    surface.addEventListener('pointercancel', (event) => void (event.pointerId === pointer && stop(true)));
  }

  inputs.speed.addEventListener('input', () => story.setSpeed(+inputs.speed.value));
  inputs.heat.addEventListener('input', () => story.setDegrees(+inputs.heat.value));
  inputs.bend.addEventListener('input', () => setBend(+inputs.bend.value));
  inputs.car.addEventListener('input', () => story.holdAt(+inputs.car.value));
  inputs.car.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    story.letGo();
  });
  inputs.car.addEventListener('blur', () => holding === null && story.letGo());

  let onRed = false;
  /** Keep the real sliders true, and on top of the things they stand for. */
  function follow(): void {
    // A phone gives a small tick as the car crosses into the red.
    const red = story.stage === 'all' && story.answer?.t != null && story.now > story.answer.t + 0.01;
    if (holding === 'car' && red !== onRed) navigator.vibrate?.(12);
    onRed = red;
    host.hidden = story.phase === 'waiting';
    const { knob, knobSize, cold, warm } = model.tray;
    const set = (grip: Grip, value: number, text: string) => {
      if (document.activeElement !== inputs[grip] || grip !== 'car') inputs[grip].value = String(value);
      inputs[grip].setAttribute('aria-valuetext', text);
    };
    const [first, last] = story.range();
    inputs.car.min = first.toFixed(2);
    inputs.car.max = last.toFixed(2);
    const out = story.crashes && story.now >= (story.crash.leftLaneAt ?? Infinity);
    const spoken = where(story.before(story.now)).replace('ft', 'feet');
    set('car', story.now, `${spoken[0].toUpperCase()}${spoken.slice(1)}${out ? ', already out of its lane' : ''}`);
    set('speed', story.mph, `${Math.round(story.mph)} miles an hour`);
    set('heat', story.degrees, `${Math.round(story.degrees)} degrees`);
    inputs.bend.disabled = story.course.kind !== 'bend';
    if (story.course.kind === 'bend') set('bend', story.course.radius, feet(story.course.radius));
    const put = (patch: HTMLElement, at: { x: number; y: number }, wide: number, tall: number) => {
      patch.style.width = `${Math.round(wide)}px`;
      patch.style.height = `${Math.round(tall)}px`;
      patch.style.transform = `translate(${(at.x - wide / 2).toFixed(1)}px, ${(at.y - tall / 2).toFixed(1)}px)`;
    };
    put(patches.car, carOnPage(), 76, 60);
    const [left, right] = [model.toPage(knob.x - knobSize, -knob.z, knob.y + 1.5), model.toPage(knob.x + knobSize, -knob.z, knob.y + 1.5)];
    const round = Math.max(52, (right.x - left.x) * 1.1);
    put(patches.speed, { x: (left.x + right.x) / 2, y: left.y }, round, round);
    const [a, b] = [model.toPage(cold.x - 4, -cold.z, cold.y), model.toPage(warm.x + 1, -warm.z, warm.y)];
    put(patches.heat, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, b.x - a.x, Math.max(44, 20 + Math.abs(a.y - b.y)));
    const { road } = model.block;
    const metre = Math.hypot(b.x - a.x, b.y - a.y) / (warm.x - cold.x + 5);
    alongBend.forEach((patch, k) => {
      patch.hidden = story.course.kind !== 'bend';
      const i = Math.min(road.n - 1, Math.round(road.curve.start + 8 + k * 8));
      const spot = { x: road.x[i] - 1.8 * Math.sin(road.psi[i]), y: road.y[i] + 1.8 * Math.cos(road.psi[i]) };
      patch.style.visibility = onBlock(model.block, spot.x, spot.y) ? '' : 'hidden';
      put(patch, model.toPage(spot.x, spot.y, 0), metre * 10, metre * 8);
    });
  }
  model.onDrawn(follow);

  return {
    get holding() {
      return holding;
    },
    onUse: (run) => void watchers.push(run),
  };
}
