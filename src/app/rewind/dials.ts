/** The sliders. Speed and ice change the night, the curve bends the road itself. */
import type { Setup } from '../../core/sim';
import { fromShown, onUnits, shortDistance, speedText, surfaceName, toShown } from './units';

export interface Dials {
  show(setup: Setup, radius: number | null): void;
  hide(): void;
  /** Runs on every move. `bent` is true when it was the curve that changed. */
  onMove: (setup: Setup, radius: number | null, bent: boolean) => void;
}

const WET_ICE = 0.07, DRY = 0.8;
const TIGHT = 35, WIDE = 190;
const SLOWEST = 6, FASTEST = 31;
/** Ice is where small differences matter, so equal steps on the slider are equal ratios of grip. */
const toGrip = (x: number) => WET_ICE * (DRY / WET_ICE) ** x;
const fromGrip = (grip: number) => Math.log(grip / WET_ICE) / Math.log(DRY / WET_ICE);
const toRadius = (x: number) => TIGHT * (WIDE / TIGHT) ** x;
const fromRadius = (radius: number) => Math.log(radius / TIGHT) / Math.log(WIDE / TIGHT);

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export function makeDials(): Dials {
  const form = find<HTMLFormElement>('tune');
  const speed = find<HTMLInputElement>('speed'), ice = find<HTMLInputElement>('ice'), bend = find<HTMLInputElement>('bend');
  const speedOut = find('speed-out'), iceOut = find('ice-out'), bendOut = find('bend-out'), bendDial = find('bend-dial');
  let setup: Setup = { speed: 13, grip: 0.12 }, radius: number | null = null;

  /** The move that still has to be passed on. A fast hand sends several per picture, and only the last one matters. */
  let pending: { bent: boolean; ticket: number } | null = null;
  function pass(): void {
    if (!pending) return;
    const { bent, ticket } = pending;
    cancelAnimationFrame(ticket);
    pending = null;
    dials.onMove(setup, radius, bent);
  }

  function write(): void {
    speedOut.textContent = speedText(setup.speed);
    const name = surfaceName(setup.grip).replace(/^a /, '');
    iceOut.textContent = name[0].toUpperCase() + name.slice(1);
    if (radius !== null) bendOut.textContent = `${shortDistance(radius)} radius`;
    speed.setAttribute('aria-valuetext', speedText(setup.speed));
    ice.setAttribute('aria-valuetext', `${name}, grip ${setup.grip.toFixed(2)}`);
    bend.setAttribute('aria-valuetext', bendOut.textContent ?? '');
  }

  function scale(): void {
    speed.min = String(Math.round(toShown(SLOWEST)));
    speed.max = String(Math.round(toShown(FASTEST)));
    speed.value = String(toShown(setup.speed));
    write();
  }

  const dials: Dials = {
    onMove: () => {},
    show(next, bendRadius) {
      setup = { ...next };
      radius = bendRadius;
      scale();
      ice.value = String(fromGrip(setup.grip));
      bendDial.hidden = radius === null;
      if (radius !== null) bend.value = String(fromRadius(radius));
      form.hidden = false;
      write();
    },
    hide() {
      pass();
      form.hidden = true;
    },
  };
  const moved = (bent: boolean) => {
    setup = { speed: fromShown(Number(speed.value)), grip: toGrip(Number(ice.value)) };
    if (radius !== null) radius = toRadius(Number(bend.value));
    write();
    pending = { bent: bent || !!pending?.bent, ticket: pending?.ticket ?? requestAnimationFrame(pass) };
  };
  speed.addEventListener('input', () => moved(false));
  ice.addEventListener('input', () => moved(false));
  bend.addEventListener('input', () => moved(true));
  form.addEventListener('submit', (e) => e.preventDefault());
  onUnits(scale);
  return dials;
}
