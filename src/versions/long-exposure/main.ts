import '@fontsource-variable/overpass/wght.css';
import { decodeShare } from '../../core/road';
import { openLab } from './exposure/lab';
import { FULL_GRID, SMALL_GRID } from './exposure/types';
import { byId } from './page/dom';
import { openKeep } from './page/keep';
import { openKnow } from './page/know';
import { makePage } from './page/page';
import { openRoads } from './page/roads';
import { makeStrips } from './page/strips';
import { showStill } from './page/trouble';
import { openStudio, type Studio } from './picture/studio';
import { FIRST, madeUp, sentPlace } from './story/place';
import { makeStory, type Story } from './story/story';

function run(studio: Studio): void {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let story: Story;
  const strips = makeStrips((name, value) => story.pull(name, value), (name, value) => story.rest(name, value));
  byId('strips').append(...Object.values(strips).map(({ element }) => element));
  story = makeStory(studio, openLab(studio.grid), makePage(), strips, () => calm.matches);
  studio.onFrame(story.update);
  studio.onDrawn(story.drawn);

  byId('open-roads').addEventListener('click', () => openRoads((curve) => void story.goTo(curve)));
  byId('open-keep').addEventListener('click', () => story.show.ready && openKeep(studio, story));
  byId('open-know').addEventListener('click', () => story.show.ready && openKnow(story.show.exposure, story.show.facts, story.answered, story.retell));

  /** A friend's link opens their drive. Anything else opens ours. */
  function start(): void {
    const sent = decodeShare(location.hash.slice(1)), place = sent && sentPlace(sent);
    if (!sent || !place) return void story.begin(madeUp(FIRST.radius, FIRST), { speed: FIRST.speed, grip: FIRST.grip }, null);
    const friend = sent.guess === undefined ? null : { name: sent.from ?? 'A friend', before: sent.guess };
    void story.begin(place, { speed: sent.speed, grip: sent.grip }, friend);
  }
  addEventListener('hashchange', start);
  start();
}

/** Null when this browser has no WebGL. */
function studioOrNull(canvas: HTMLCanvasElement): Studio | null {
  const small = matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency ?? 4) < 6;
  try {
    return openStudio(canvas, small ? SMALL_GRID : FULL_GRID);
  } catch {
    return null;
  }
}

const canvas = byId<HTMLCanvasElement>('picture'), studio = studioOrNull(canvas);
if (studio) {
  canvas.addEventListener('webglcontextlost', () => showStill('The graphics chip let go of the photo.', true));
  run(studio);
} else {
  showStill('This browser can’t draw the photo live, so here’s one taken earlier. White lines stay in the lane. Red lines don’t.');
}
