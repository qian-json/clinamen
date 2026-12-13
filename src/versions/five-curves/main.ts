import './style/page.css';
import { makeAsker } from './game/asker';
import { FIVE } from './game/curves';
import { makeFinish } from './game/finish';
import { makeFive } from './game/five';
import { makeHanger } from './game/raise';
import { readDare } from './game/share';
import { makeShow } from './game/show';
import { makeWheel } from './game/wheel';
import { find } from './page/dom';
import { download, ROAD_PICTURE, roadPoster, WIDE } from './page/keep';
import { makePaper } from './page/paper';
import { makeScore } from './page/score';
import { makeSound } from './page/sound';
import { makeTags } from './page/tags';
import { createStage } from './scene/stage';

const picture = find<HTMLCanvasElement>('#picture'), wall = find('#wall'), sheet = find<HTMLDialogElement>('#sheet'), credit = find('#credit');
const stage = createStage(picture), sound = makeSound(), asker = makeAsker(), tags = makeTags(stage, find('#tags')), wheel = makeWheel(picture), paper = makePaper();
const show = makeShow(stage, asker, tags, sound, wheel), hanger = makeHanger(stage, wall), score = makeScore(find('#score'), FIVE);
const dare = readDare(location.hash, FIVE);
const parts = { credit, stage, show, paper, tags, asker, hanger, wall, score };
const five = makeFive(parts, (presses, set, known) => {
  tags.clear();
  finish.show(presses, set, known, dare?.set === set ? dare : null, five.played(0));
});

/** Every part of the page starts here, so no two of them ever run at once. */
function enter(start: () => void) {
  five.stop();
  own?.stop();
  room?.stop();
  finish.hide();
  show.letGo();
  credit.hidden = false;
  stage.words.say('', true);
  start();
}
const play = (set: number) => enter(() => five.start(set, dare?.set === set ? dare : null));
const finish = makeFinish({ paper, again: play, ownRoad: () => void openOwn() });

// The map, the class game and the reading pages come after the first picture. They're fetched quietly while the first
// car is on its way, so a click never waits for the network, and the page goes on working without one.
let own: ReturnType<typeof import('./game/own').makeOwn> | null = null;
let room: ReturnType<typeof import('./game/room').makeRoom> | null = null;
const later = { own: () => import('./game/own'), room: () => import('./game/room'), know: () => import('./page/know') };
setTimeout(() => {
  for (const load of Object.values(later)) load().catch(() => { /* Asked for again when somebody wants it. */ });
  asker.warm();
}, 1800);
/** Tries twice, then says so. */
async function fetched<T>(load: () => Promise<T>): Promise<T | null> {
  for (let tries = 0; tries < 2; tries++) {
    try {
      return await load();
    } catch {
      await new Promise((done) => setTimeout(done, 500));
    }
  }
  paper.tell('That part didn’t load. Check your connection, then try again.');
  return null;
}
async function openOwn() {
  const part = await fetched(later.own);
  if (!part) return;
  own ??= part.makeOwn(parts, sheet, {
    leave: () => play(0),
    enter,
    poster: (curve, far, mapped) => void roadPoster(stage.portrait(WIDE, ROAD_PICTURE, curve.name), curve, far, mapped).then((blob) => download(blob, 'my-curve.png')),
  });
  show.pause(true);
  own.choose();
}
async function openRoom() {
  const part = await fetched(later.room);
  if (!part) return;
  room ??= part.makeRoom(parts, five, () => play(0));
  enter(room.begin);
}
async function read(which: 'know' | 'teach') {
  const part = await fetched(later.know);
  if (!part) return;
  show.pause(true);
  if (which === 'know') part.openKnow(sheet, show.round!, () => void read('teach'));
  else part.openTeach(sheet, five, () => void read('know'));
}
find('#to-road').addEventListener('click', () => void openOwn());
find('#to-class').addEventListener('click', () => void openRoom());
find('#to-know').addEventListener('click', () => void read('know'));

// A button clicked with a mouse keeps the focus, and then the space bar would press it again instead of
// stopping the car. People who use the keyboard keep their place.
let byHand = false;
const letGoOfFocus = () => byHand && (document.activeElement as HTMLElement | null)?.blur();
addEventListener('pointerdown', () => {
  byHand = true;
  sound.allow();
}, true);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') byHand = false;
  sound.allow();
}, true);
// On a phone only letting go counts as a hand.
addEventListener('pointerup', sound.allow, true);
find('nav').addEventListener('click', letGoOfFocus);
sheet.addEventListener('close', () => {
  show.pause(false);
  requestAnimationFrame(letGoOfFocus);
});

five.start(dare?.set ?? 0, dare, 'Already|crashed');
// The first words are drawn again once the poster type is here.
void document.fonts.load('900 extra-condensed 100px "Archivo Variable"').then(() => {
  stage.words.refresh();
  stage.wake();
});

// The whole picture is the button too, while there's something to stop.
picture.addEventListener('pointerdown', (e) => {
  if (paper.quick && e.button === 0) paper.go();
});
window.addEventListener('keydown', (e) => {
  if (e.repeat || sheet.open || wheel.on || (e.key !== ' ' && e.key !== 'Enter')) return;
  const on = document.activeElement;
  if (on && on !== paper.button && on !== document.body && on !== picture) return;
  e.preventDefault();
  paper.go();
});

const quiet = find('#sound');
const tellSound = () => {
  quiet.textContent = sound.on ? 'Sound on' : 'Sound off';
};
quiet.addEventListener('click', () => {
  sound.set(!sound.on);
  tellSound();
});
tellSound();

export { stage, show, five };
