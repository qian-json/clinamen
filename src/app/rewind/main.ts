import '@fontsource-variable/overpass/wght.css';
import { createSim, mphToMps, type Setup } from '../../core/sim';
import type { Frame } from './camera';
import { makeClock } from './clock';
import type { Friend } from './copy';
import { makeDials } from './dials';
import { makeEdges } from './edges';
import { makeFan } from './fan';
import { makeGauge } from './gauge';
import { makeHands } from './hands';
import { makeLaneLine } from './line';
import { readLink, sendLink } from './link';
import { makeMarks } from './marks';
import { tellNight, type Night } from './night';
import { makePage } from './page';
import { buildSet } from './set';
import { makeSquall } from './squall';
import { makeStory, type Story } from './story';
import type { Kit } from './tale';
import { madeRoad } from './tuning';
import { makeWheel } from './wheel';

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = find<HTMLCanvasElement>('view');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
history.scrollRestoration = 'manual';

/** A friend's link holds a road, a speed and where they put their sign. Otherwise it's the curve we made. */
function firstNight(): { night: Night; friend: Friend | null } {
  const sent = readLink(location.hash.slice(1));
  if (sent) return { night: tellNight(sent.road, sent.setup, sent.place), friend: sent.friend };
  const setup: Setup = { speed: mphToMps(29), grip: 0.12 };
  return { night: tellNight(madeRoad(80), setup, null), friend: null };
}

/** The sheets aren't needed for the first picture, so they come a moment later, before anyone asks. */
const sheets = {
  roads: () => import('./roads'),
  keep: () => import('./keep'),
  know: () => import('./know'),
};
async function open<M>(load: () => Promise<M>, show: (part: M) => unknown): Promise<void> {
  let part: M;
  try {
    part = await load();
  } catch {
    return kit.page.tell('That didn’t load. Check your connection and try again.');
  }
  show(part);
}

const { night, friend } = firstNight();
const set = buildSet(canvas, night.road);
set.stage.setGrip(night.setup.grip);

let story: Story;
const sim = createSim();
/** The same two tests are in the style sheet. */
const shape = () => ({ tall: innerHeight > innerWidth, low: innerWidth >= innerHeight && innerWidth <= 1100 });
const frame: Frame = { ...shape(), lean: { x: 0, y: 0 } };
const leanTo = { x: 0, y: 0 };
const kit: Kit = {
  set, sim, frame, calm,
  clock: makeClock(find('reel'), calm, set.stage.redraw),
  page: makePage(),
  line: makeLaneLine(find('line'), (t) => story.seek(t), (seconds) => story.nudge(seconds)),
  fan: makeFan(set.stage, sim, calm, () => story.fanChanged()),
  marks: makeMarks(set.paint, set.signs),
  edges: makeEdges(set.stage),
  gauge: makeGauge(find('gauge')),
  wheel: makeWheel(find('pad'), find('ring')),
  dials: makeDials(),
  hands: { mode: 'off', holding: false },
  openRoads: () => void open(sheets.roads, (m) => m.openRoads(story)),
  openKeep: () => void open(sheets.keep, (m) => m.openKeep(story, set.stage, kit.openRoads)),
};
story = makeStory(kit, makeSquall(find('squall')), night, friend);
kit.hands = makeHands(canvas, set.stage, {
  nudge: story.nudge,
  slideTo: story.slideTo,
  lean(x, y) {
    if (calm) return;
    Object.assign(leanTo, { x, y });
    set.stage.redraw();
  },
});
set.stage.onFrame((dt) => {
  const { lean } = frame, k = 1 - Math.exp(-dt * 3.5);
  lean.x += (leanTo.x - lean.x) * k;
  lean.y += (leanTo.y - lean.y) * k;
  return story.update(dt) || Math.abs(leanTo.x - lean.x) + Math.abs(leanTo.y - lean.y) > 0.004;
});
void set.car.ready.then(() => requestAnimationFrame(() => {
  canvas.classList.add('ready');
  setTimeout(kit.marks.prepare, 900);
  // A failure here doesn't matter. Pressing the button tries again.
  setTimeout(() => Object.values(sheets).forEach((load) => void load().catch(() => {})), 1200);
}));

addEventListener('resize', () => {
  const { tall, low } = shape();
  if (tall === frame.tall && low === frame.low) return;
  Object.assign(frame, { tall, low });
  story.reframe();
});
find('open-know').addEventListener('click', () => void open(sheets.know, (m) => m.openKnow(story, sim)));
const send = find('send');
send.addEventListener('click', () => void sendLink(story).then((said) => {
  const was = 'Send to a friend';
  send.textContent = said;
  setTimeout(() => { send.textContent = was; }, 2600);
}));
