/** The drawer of real curves, each drawn in its own shape like a piece of toy track. */
import { builtInCurves, CURVE_CREDIT, iceLimit, type RealCurve } from '../../../core/road';
import { mpsToMph } from '../../../core/sim';
import { FASTEST, SLOWEST } from '../model/tray';
import { START } from '../play/dealer';
import type { Story } from '../play/types';

const SIZE = { w: 58, h: 46 };
/** How much faster than the ice can hold a real road starts. Enough to crash on every one of them. */
const FASTER = 1.25;
/** Bends too wide or too slow to start for a model this size. They'd look nearly straight. Links to them still work. */
const LEFT_OUT = new Set(['seward-highway', 'sea-to-sky', 'lake-superior', 'big-bend', 'million-dollar-highway', 'cabot-trail', 'stevens-pass']);

/** The curve as two lines in a small picture: the road, and the bend itself in red. */
function piece({ points, start, end }: RealCurve): string {
  let along = 0;
  const near = points.map((p, i) => {
    if (i) along += Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y);
    return { ...p, along };
  }).filter((p) => p.along > start - 70 && p.along < end + 50);
  const [xs, ys] = [near.map((p) => p.x), near.map((p) => p.y)];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = Math.min((SIZE.w - 12) / (x1 - x0 || 1), (SIZE.h - 12) / (y1 - y0 || 1));
  const draw = (list: typeof near) =>
    list.map((p, i) => `${i ? 'L' : 'M'}${(SIZE.w / 2 + (p.x - (x0 + x1) / 2) * k).toFixed(1)} ${(SIZE.h / 2 - (p.y - (y0 + y1) / 2) * k).toFixed(1)}`).join('');
  const all = draw(near);
  return `<svg viewBox="0 0 ${SIZE.w} ${SIZE.h}" aria-hidden="true"><path class="bed" d="${all}"/><path class="lane" d="${all}"/><path class="turn" d="${draw(near.filter((p) => p.along >= start && p.along <= end))}"/></svg>`;
}

export interface Roads {
  use(curve: RealCurve): void;
  refresh(): void;
}

export function createRoads(story: Story, changed: () => void): Roads {
  const list = document.getElementById('road-list')!;
  const back = document.getElementById('road-toy') as HTMLButtonElement;
  const credit = document.getElementById('road-credit')!;
  const link = Object.assign(document.createElement('a'), { href: CURVE_CREDIT.url, textContent: CURVE_CREDIT.text, target: '_blank', rel: 'noopener' });
  credit.append(link);
  const buttons = new Map<string, HTMLButtonElement>();

  function use(curve: RealCurve): void {
    story.setCourse({ kind: 'real', curve });
    // Somewhat faster than the ice can hold here, which is when it gets interesting. The knob is theirs after that.
    const interesting = mpsToMph(iceLimit(curve, story.setup.grip)) * FASTER;
    story.setSpeed(Math.round(Math.min(FASTEST, Math.max(SLOWEST, interesting))));
    changed();
  }

  for (const curve of builtInCurves) {
    if (LEFT_OUT.has(curve.id)) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = piece(curve);
    button.append(curve.name.split(',')[0]);
    button.title = `${curve.name}. ${curve.place}`;
    button.addEventListener('click', () => use(curve));
    buttons.set(curve.id, button);
    list.append(button);
  }
  back.addEventListener('click', () => {
    story.setCourse({ kind: 'bend', radius: START.radius });
    story.setSpeed(START.mph);
    changed();
  });
  document.getElementById('road-find')!.addEventListener('click', () => {
    void import('./finder').then(({ openFinder }) => openFinder(document.getElementById('finder') as HTMLDialogElement, use));
  });

  return {
    use,
    refresh() {
      const { course } = story;
      const id = course.kind === 'real' ? course.curve.id : undefined;
      for (const [name, button] of buttons) button.setAttribute('aria-pressed', String(name === id));
      back.hidden = credit.hidden = course.kind === 'bend';
    },
  };
}
