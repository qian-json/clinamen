/**
 * The clock at the bottom, drawn as a lane line. Once the answer is known it follows the rule every driver
 * knows: dashed where you could still get over to the other side of this, solid where you couldn't.
 */
import type { Night } from './night';
import { secondsText } from './units';

export interface LaneLine {
  set(night: Night): void;
  /** Move the little car. */
  at(t: number): void;
  mark(which: 'guess' | 'friend', t: number | null): void;
  /** Split the line at the last chance. */
  reveal(): void;
}

export function makeLaneLine(root: HTMLElement, seek: (t: number) => void, step: (seconds: number) => void): LaneLine {
  const find = (name: string) => root.querySelector<HTMLElement>(`.${name}`)!;
  const car = find('line-car'), open = find('line-open'), doubt = find('line-doubt'), shut = find('line-shut');
  let night: Night | null = null;
  const share = (t: number) => `${(100 * Math.max(0, Math.min(1, t / (night?.end ?? 1)))).toFixed(2)}%`;

  const point = (e: PointerEvent) => {
    const box = root.getBoundingClientRect();
    seek(((e.clientX - box.left) / box.width) * (night?.end ?? 1));
  };
  root.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    root.setPointerCapture(e.pointerId);
    point(e);
  });
  root.addEventListener('pointermove', (e) => {
    if (root.hasPointerCapture(e.pointerId)) point(e);
  });
  root.addEventListener('keydown', (e) => {
    const jump = { Home: -1e3, End: 1e3, PageUp: 1, PageDown: -1 }[e.key];
    if (jump === undefined) return;
    e.preventDefault();
    step(jump);
  });

  return {
    set(next) {
      night = next;
      root.setAttribute('aria-valuemax', next.end.toFixed(1));
      for (const which of ['guess', 'friend']) find(`line-${which}`).hidden = true;
      root.classList.remove('known');
      open.style.width = '';
    },
    at(t) {
      car.style.left = share(t);
      root.setAttribute('aria-valuenow', t.toFixed(1));
      const { curveAt = 0 } = night ?? {}, gap = t - curveAt;
      root.setAttribute('aria-valuetext', `${secondsText(gap)} ${gap < 0 ? 'before' : 'after'} the curve starts`);
    },
    mark(which, t) {
      const pin = find(`line-${which}`);
      pin.hidden = t === null;
      if (t !== null) pin.style.left = share(t);
    },
    reveal() {
      const answer = night?.answer;
      root.classList.toggle('known', !!answer);
      if (!answer) return;
      const last = answer.t ?? 0, sure = answer.leavesAt === null ? last : Math.max(last, answer.hopelessFrom ?? last);
      open.style.width = `calc(${share(last)} + 17px)`;
      doubt.style.left = share(last);
      doubt.style.width = `calc(${share(sure)} - ${share(last)})`;
      shut.style.left = share(sure);
    },
  };
}
