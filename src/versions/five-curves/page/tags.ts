import type { Stage } from '../scene/stage';
import { make } from './dom';

export interface Tag {
  s: number;
  n: number;
  text: string;
  /** Smaller words after it, such as how far off a team was. */
  more?: string;
  look: 'chance' | 'hands' | 'you' | 'friend' | 'team' | 'winner' | 'plain';
}

/** Length of a pole, and the gap kept between two flags, in pixels. */
const POLE = 44, GAP = 5;

/**
 * Small flags planted on the road, each on a thin pole that stays on its spot while the camera moves. Where two
 * would cover each other, the one farther up the road gets a longer pole.
 */
export function makeTags(stage: Stage, holder: HTMLElement) {
  interface Flag { tag: Tag; element: HTMLElement; width: number; height: number; x: number; y: number; top: number; seen: boolean }
  const flags: Flag[] = [], at = { x: 0, y: 0, w: 0 };
  const covers = (a: Flag, b: Flag) => a.x < b.x + b.width + GAP && b.x < a.x + a.width + GAP && a.top < b.top + b.height + GAP && b.top < a.top + a.height + GAP;
  stage.onDrawn(() => {
    if (!flags.length) return;
    const { width, height } = stage.size();
    for (const flag of flags) {
      stage.toPage(flag.tag.s, flag.tag.n, 0, at);
      flag.seen = at.w > 1 && at.y > 0 && at.y < height + 60;
      flag.element.style.visibility = flag.seen ? 'visible' : 'hidden';
      // Flags that would hang over the side fly the other way.
      flag.x = Math.max(6, Math.min(width - flag.width - 6, flag.tag.n > 0 ? at.x - flag.width : at.x));
      flag.y = at.y;
      flag.top = at.y - POLE - flag.height;
      flag.element.style.setProperty('--pole', `${(at.x - flag.x).toFixed(1)}px`);
    }
    const placed: Flag[] = [];
    for (const flag of flags.filter((f) => f.seen).sort((a, b) => b.y - a.y)) {
      for (let other; (other = placed.find((p) => covers(p, flag))); ) flag.top = other.top - flag.height - GAP - 1;
      placed.push(flag);
      flag.element.style.transform = `translate(${flag.x.toFixed(1)}px, ${flag.top.toFixed(1)}px)`;
      flag.element.style.setProperty('--long', `${(flag.y - flag.top - flag.height).toFixed(1)}px`);
    }
  });
  return {
    add(tag: Tag) {
      const element = make('div', `tag ${tag.look}`);
      const flag = make('span', '', tag.text);
      if (tag.more) flag.append(make('small', '', tag.more));
      element.append(flag);
      holder.append(element);
      flags.push({ tag, element, width: element.offsetWidth, height: element.offsetHeight, x: 0, y: 0, top: 0, seen: false });
      stage.wake();
    },
    clear() {
      holder.replaceChildren();
      flags.length = 0;
    },
  };
}
export type Tags = ReturnType<typeof makeTags>;
