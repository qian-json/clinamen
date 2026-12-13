/** Scrolling. Each stop has its own shot of the same live model, and the camera moves between them with the page. */
import type { Frame } from '../model/framing';
import type { Model } from '../model/model';
import type { Story } from '../play/types';
import { between, shotFor, type StopName } from './shots';

export interface Tour {
  /** The stop in the middle of the window. */
  readonly stop: StopName;
  /** Look again after the model or the window changed shape. `jump` skips the glide. */
  aim(jump?: boolean): void;
  /** The same without measuring the page again, for every picture. */
  follow(): void;
  /** Keep the camera still while something is in a hand, or it would slide out from under the finger. */
  hold(on: boolean): void;
  /** Let something else have the camera for a while. */
  pause(paused: boolean): void;
  onStop(run: (stop: StopName) => void): void;
}

export function createTour(model: Model, story: Story): Tour {
  const stops = [...document.querySelectorAll<HTMLElement>('.stop')];
  const watchers: ((stop: StopName) => void)[] = [];
  let stop: StopName = 'toy';
  let paused = false;
  let held = false;
  let tops: number[] = [];

  const measure = () => void (tops = stops.map((s) => s.offsetTop));

  function aim(jump = false): void {
    if (paused || held) return;
    const y = scrollY;
    let i = 0;
    while (i < stops.length - 1 && y >= tops[i + 1]) i++;
    const name = (k: number) => stops[Math.min(stops.length - 1, k)].dataset.shot as StopName;
    const room = (tops[i + 1] ?? tops[i] + innerHeight) - tops[i];
    const t = i < stops.length - 1 ? Math.max(0, (y - tops[i]) / room) : 0;
    const here: Frame = shotFor(name(i), model, story);
    const next = t > 0.22 ? between(here, shotFor(name(i + 1), model, story), t) : here;
    // Scrolling leads the camera. When the model itself changes shape, it takes its time.
    model.setFrame(next, jump ? 0 : t > 0.22 || t === 0 && i > 0 ? 9 : 3.2);
    const now = t > 0.5 ? name(i + 1) : name(i);
    if (now !== stop) {
      stop = now;
      for (const watch of watchers) watch(stop);
    }
  }

  addEventListener('scroll', () => aim(), { passive: true });
  measure();
  return {
    get stop() {
      return stop;
    },
    aim(jump) {
      measure();
      aim(jump);
    },
    follow: () => aim(),
    hold(on) {
      held = on;
      if (!on) aim();
    },
    pause(next) {
      paused = next;
      if (!next) aim();
    },
    onStop: (run) => void watchers.push(run),
  };
}
