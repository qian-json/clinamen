import '@fontsource-variable/overpass/wght.css';
import { createModel } from './model/model';
import { spotAt } from './model/place';
import { createHands } from './page/hands';
import { createHow } from './page/how';
import { createKeep, openLink } from './page/keep';
import { setOpening } from './page/opening';
import { createRoads } from './page/roads';
import { createTags } from './page/tags';
import { createTour } from './page/tour';
import { createWheel } from './page/wheel';
import { answerLine, caption, roadLine, say, type Words } from './page/words';
import { START } from './play/dealer';
import { createStory } from './play/story';
import { feet, miles } from './play/units';
import { roadName } from './play/weather';

const byId = (id: string) => document.getElementById(id)!;
const page = document.documentElement;
const upright = () => innerHeight > innerWidth;

// The board has numbers printed on it, so the typeface has to be here first.
await Promise.race([document.fonts.load('700 20px "Overpass Variable"'), new Promise((done) => setTimeout(done, 900))]);

const canvas = byId('model') as HTMLCanvasElement;
const model = createModel(canvas);
const story = createStory(model);
story.setShape(upright() ? 'tall' : 'wide');
story.setDegrees(START.degrees);
story.setSpeed(START.mph);
const friend = openLink(story);

const tour = createTour(model, story);
const hands = createHands(model, story, canvas);
const tags = createTags(model, story, hands);
const wheel = createWheel(model, story, tour);
const keep = createKeep(model, story);
const how = createHow(story);
const roads = createRoads(story, () => {
  tour.aim();
  story.watch();
  refresh();
});

function plantFriend(): void {
  if (friend?.before == null) return;
  const { block } = model;
  const { x, y } = spotAt(block, block.road.curve.start - friend.before, -3 * block.other);
  model.friend.plant(story.stage === 'ask' ? null : { x, y, height: model.heightAt(x, y) * 0.8 });
}

const choices = [...byId('say-row').querySelectorAll('button')];
const does: Record<string, () => void> = {
  drive: () => wheel.open(),
  watch: () => story.watch(),
  show: () => story.reveal(),
  deal: () => story.deal(),
};
for (const button of choices) button.addEventListener('click', () => does[button.dataset.does ?? '']?.());

/** One line about your own drives, beside the button that starts another. */
function bestLine(): string {
  const { kept, runs } = story;
  if (kept !== null) return `Your best so far: you started slowing ${feet(Math.max(0, kept))} before the curve and got round.`;
  return runs.length ? 'You haven’t got round yet.' : '';
}

let shownFriend = false;
let due = 0;
/** Put the words right, at most once a picture. */
function refresh(): void {
  due ||= requestAnimationFrame(() => {
    due = 0;
    const words: Words = say(story, friend);
    const set = (id: string, text: string) => {
      const element = byId(id);
      if (element.textContent !== text) element.textContent = text;
    };
    set('say-big', words.big);
    set('say-more', words.more);
    const line = caption(story);
    byId('caption').classList.toggle('on', !!line);
    if (line) set('caption', line);
    const offers = [words.main, ...words.also];
    choices.forEach((button, i) => {
      const offer = offers[i];
      button.hidden = !offer;
      if (!offer || button.textContent === offer.says) return;
      button.textContent = offer.says;
      button.dataset.does = offer.does;
    });

    set('road-words', roadLine(story));
    set('drive-best', bestLine());
    const { course } = story;
    const shape = course.kind === 'bend' ? `Radius ${feet(course.radius)}` : 'A real road, so it keeps its shape';
    const found = story.stage === 'ask' && story.crashes ? '' : ` ${answerLine(story)}`;
    set('change-live', `${miles(story.mph)}. ${roadName(story.degrees)}, ${Math.round(story.degrees)}°F. ${shape}.${found}`);
    page.classList.toggle('bends-right', !model.block.road.curve.left);
    // The big name has done its job once there's an answer. It makes room for the model.
    if (story.known || model.laid.joined > 0) page.classList.add('known');
    roads.refresh();
    tags.refresh();
    if (friend?.before != null && (story.stage !== 'ask') !== shownFriend) {
      shownFriend = story.stage !== 'ask';
      plantFriend();
      tags.setFriend(shownFriend ? friend : null);
    }
    if (tour.stop === 'keep' && story.phase !== 'driving' && hands.holding === null) photoSoon();
  });
}

let photoTimer = 0;
function photoSoon(): void {
  clearTimeout(photoTimer);
  photoTimer = window.setTimeout(() => tour.stop === 'keep' && keep.refresh(), 250);
}

// The shots depend on what's on the table and where the car is, so they keep up with both.
model.onFrame(() => {
  if (story.phase !== 'driving') tour.follow();
  return false;
});
story.onChange(refresh);
tour.onStop((stop) => {
  page.classList.toggle('no-pins', stop === 'keep');
  story.wait(stop === 'drive');
  refresh();
  if (stop === 'keep') photoSoon();
});
hands.onUse((grip) => {
  tour.hold(grip !== null);
  page.classList.toggle('first-turn', grip !== null && grip !== 'car' && !story.known);
  refresh();
});
// Any touch while the answer is coming out goes straight to the end of it, and does nothing else. The camera is so
// close then that the knob or the glass could be under it by accident.
addEventListener('pointerdown', (event) => {
  if (story.skip()) event.stopPropagation();
}, true);
byId('drive-go').addEventListener('click', () => wheel.open());
wheel.onBack(() => {
  scrollTo({ top: 0, behavior: 'instant' });
  // The camera lifts from the drive to the whole model in one move. The words wait until it's nearly there.
  page.classList.add('landing');
  setTimeout(() => page.classList.remove('landing'), 900);
  refresh();
});

new IntersectionObserver(([entry]) => entry.isIntersecting && how.refresh(), { rootMargin: '200px' }).observe(byId('how'));

/** Fit everything to the window. What's happening on the table carries on. */
function fit(): void {
  model.resize();
  const shape = upright() ? 'tall' : 'wide';
  if (model.block.shape !== shape) {
    story.setShape(shape);
    wheel.restart();
  }
  tour.aim(true);
  refresh();
}
let fitted = '';
addEventListener('resize', () => {
  const size = `${innerWidth} ${innerHeight}`;
  if (size === fitted) return;
  fitted = size;
  fit();
});

const open = setOpening(model, story, tour);
fit();
// The car comes in two small files. Without them there's nothing to watch yet.
await Promise.race([model.ready, new Promise((done) => setTimeout(done, 1500))]);
model.warm();
open();
