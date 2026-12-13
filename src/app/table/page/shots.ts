/** One camera shot for each stop on the page, for wide and for upright windows. */
import { blend, fit, focusOn, type Frame, type Free, type Words } from '../model/framing';
import type { Model } from '../model/model';
import { spotAt, spotOn } from '../model/place';
import { THICK } from '../model/surface';
import type { Story } from '../play/types';

export type StopName = 'toy' | 'drive' | 'change' | 'roads' | 'keep';
const DEG = Math.PI / 180;
type Corner = [number, number, number];

/** The corners of the board and of the snow on it, and of any extra road. */
function corners({ block, tray, laid }: Model): Corner[] {
  const [w, d] = [block.width / 2, block.depth / 2];
  const [bw, front, back] = [tray.width / 2, -tray.middle - tray.depth / 2, -tray.middle + tray.depth / 2];
  const list: Corner[] = [[-w, d, 3], [w, d, 3], [-w, -d, 1], [w, -d, 1]];
  // All along the edges of the board, or one could cut across the words between two corners.
  for (let i = 0; i <= 8; i++) {
    const [x, y] = [bw * (i / 4 - 1), front + ((back - front) * i) / 8];
    list.push([x, front, tray.table], [x, back, tray.table], [-bw, y, tray.table], [bw, y, tray.table]);
  }
  for (let i = 1; i <= laid.joined + (laid.apart ? 1 : 0); i++) {
    for (const n of block.reach) {
      for (const part of [0.5, 0]) {
        const { x, y } = spotOn(block, laid, block.entry - (i - part) * block.piece, n);
        list.push([x, y, -THICK * block.scale], [x, y, 1]);
      }
    }
  }
  return list;
}

/** How much extra road is out, counted in pieces. */
const length = ({ laid }: Model): number => laid.joined + (laid.apart ? 1.4 : 0);

/** The things the answer is about: the sign, the last chance, the flags and the car. They all have to be sharp. */
function marks(model: Model, story: Story): Corner[] {
  const { sign, flag, tries, laid, block } = model;
  const list: Corner[] = [[story.where.x, story.where.y, 1]];
  for (const { object } of [sign, flag, ...tries.all]) if (object.visible) list.push([object.position.x, -object.position.z, object.position.y + 4]);
  if (story.answer?.t != null) {
    const { x, y } = spotAt(block, Math.max(block.entry - laid.joined * block.piece, block.road.curve.start - story.before(story.answer.t)));
    list.push([x, y, 0]);
  }
  return list;
}
/** Metres of sharpness to spare around those, on the toy block. */
const SPARE = 9;
const answered = ({ stage, crashes, phase }: Story): boolean => crashes && phase !== 'waiting' && (stage === 'answer' || stage === 'all');

/** Down on the snow, a little ahead of the car, with the name and the trees behind it. */
export function beside(model: Model): Frame {
  const { x, y } = model.car;
  const left = model.block.road.curve.left ? 1 : -1;
  return model.block.shape === 'wide'
    ? { x, y, height: 1.2, turn: 38 * DEG * left, tilt: 11 * DEG, away: 27, view: 26, sharp: 6, left: 0.5 - 0.06 * left, top: 0.77 }
    : { x, y, height: 1.2, turn: -32 * DEG * left, tilt: 16 * DEG, away: 25, view: 34, sharp: 6, left: 0.5, top: 0.72 };
}

/** Where the words beside the model end, as a share of the window. The same sums as .say in style.css. */
const wordsEnd = (): number => {
  const edge = Math.min(64, Math.max(20, innerWidth * 0.04));
  return (edge + (innerWidth > 700 && innerWidth <= 1100 ? innerWidth * 0.3 : Math.min(340, innerWidth * 0.27))) / innerWidth;
};
/** How far down the words beside the model can reach, in pixels. Kept the same, so the camera doesn't follow every word. */
const WORDS = 560;
/** How far the model is turned while the question is up, in degrees. */
const ASKING = 34;
/** How tall the words on the first stop are now, and the size of the big name, in pixels. They wrap differently on every window. */
let [question, name] = [0, 0];
const [asked, title] = [document.querySelector<HTMLElement>('#toy .say')!, document.querySelector<HTMLElement>('.name')!];
const sizes = new ResizeObserver(() => void ([question, name] = [asked.offsetHeight, parseFloat(getComputedStyle(title).fontSize)]));
for (const element of [asked, title]) sizes.observe(element);
/** Where the words end on an upright window, as a share of its height. The same sums as in style.css. */
const wordsBottom = (asking: boolean): number => (asking ? 64 + 1.64 * name + question + 14 : Math.max(0.33 * innerHeight, 79 + 0.492 * name + question)) / innerHeight;
/** A phone on its side. The name shrinks there, so the model gets the whole height. */
const isShort = () => innerHeight < 520;

export function shotFor(stop: StopName, model: Model, story: Story, aspect = innerWidth / innerHeight): Frame {
  const { block } = model;
  const pieces = length(model);
  const wide = block.shape === 'wide';
  const left = block.road.curve.left ? 1 : -1;
  const whole = { x: 0, y: -10, height: 0, turn: 0, tilt: 38 * DEG, view: 19, sharp: (wide ? 25 : 30) * block.scale + 13 * pieces };
  const side = wordsEnd();
  const all = (turn: number, tilt: number, free: Free, words?: Words) => {
    const angle = { ...whole, turn: turn * DEG * left, tilt: tilt * DEG };
    return fit(answered(story) ? focusOn(angle, marks(model, story), SPARE * block.scale) : angle, corners(model), free, aspect, words);
  };
  // With extra road out, look along it. It comes toward you, so it stays big however long it gets, and it
  // runs out below the words.
  const along = Math.min(58, 40 + pieces * 6);
  const below: Words = { right: side + 0.02, edge: WORDS / innerHeight, corner: 'top' };
  switch (stop) {
    case 'toy': {
      if (story.stage === 'try' || story.stage === 'paint' || story.stage === 'found') return action(model, story, aspect);
      // As long as the big name is up. It shrinks for an answer, or when extra road needs its room.
      const asking = !document.documentElement.classList.contains('known');
      if (!wide) return all(0, pieces ? 36 : 44, [0.012, wordsBottom(asking), 0.988, 0.985]);
      // While the big name is up, the trees stand in front of it and the words wait in the corner below.
      if (asking && !isShort()) return all(ASKING, 31, [0.02, 0.17, 0.99, 0.985], { right: side + 0.02, edge: 1 - (question + 66) / innerHeight, corner: 'bottom' });
      if (asking) return all(ASKING, 33, [0.02, 0.13, 0.99, 0.97], { ...below, edge: (72 + question) / innerHeight });
      return all(along, 31, [0.03, 0.12, 0.975, 0.95], below);
    }
    case 'change':
      return wide ? all(along, 38, [0.03, 0.1, 0.98, 0.96], below) : all(0, pieces ? 44 : 56, [0.015, 0.33, 0.985, 0.985]);
    case 'drive':
      // Low behind the waiting car, looking down the road at the curve.
      return wide ? { ...beside(model), turn: 68 * left * DEG, tilt: 13 * DEG, view: 34, left: left > 0 ? 0.66 : 0.34, top: 0.7, away: 21, sharp: 14 } : { ...beside(model), turn: -14 * left * DEG, top: 0.84, sharp: 14 };
    case 'roads':
      return wide ? all(along, 38, [side + 0.035, 0.06, 0.985, 0.96]) : all(0, pieces ? 40 : 44, [0.015, 0.46, 0.985, 0.985]);
    case 'keep':
      return all(-9, 41, wide ? [0.56, 0.58, 1.5, 1.7] : [0.1, 0.62, 1.1, 1.1]);
  }
}

/** Close on the part where it happens: from your guess, or the last chance, to where the car ends up. */
function action(model: Model, story: Story, aspect: number): Frame {
  const { block } = model;
  const wide = block.shape === 'wide';
  const { curve } = block.road;
  const { answer, guess } = story;
  const back = story.stage !== 'try' && answer?.t != null ? Math.max(guess?.before ?? 0, story.before(answer.t)) : guess?.before ?? 10;
  const [start, end] = [spotAt(block, curve.start - back - 4 * block.scale), spotAt(block, curve.start + 34 * block.scale)];
  const crash = spotAt(block, curve.start);
  const run = 34 * block.scale;
  // Straight on from the start of the curve is where a car goes when it doesn't turn.
  const on = { x: crash.x + Math.cos(crash.psi) * run, y: crash.y + Math.sin(crash.psi) * run };
  const list: Corner[] = [start, end, on].flatMap(({ x, y }) => [[x, y, 0], [x, y, 5]] as Corner[]);
  const turn = wide ? 56 * (curve.left ? 1 : -1) : 0;
  const middle = { x: (start.x + on.x) / 2, y: (start.y + on.y) / 2 };
  const free: Free = wide ? [0.12, 0.13, 0.88, 0.8] : [0.08, 0.16, 0.92, 0.8];
  return fit({ ...middle, height: 0, turn: turn * DEG, tilt: (wide ? 42 : 38) * DEG, view: 22, sharp: 13 * block.scale + back * 0.25 }, list, free, aspect);
}

/** After a drive: up and back, far enough to see where the car ended, its tracks, and where it began to slow. The first part of the way back to the whole model. */
export function liftShot(model: Model, aspect = innerWidth / innerHeight): Frame {
  const { block, car, tries } = model;
  const wide = block.shape === 'wide';
  const { curve } = block.road;
  const round = (x: number, y: number, far: number): Corner[] => [[x - far, y, 0], [x + far, y, 0], [x, y - far, 0], [x, y + far, 0]];
  const start = spotAt(block, curve.start);
  const list: Corner[] = [...round(car.x, car.y, 9), ...round(start.x, start.y, 3)];
  for (const { object } of tries.all) if (object.visible) list.push(...round(object.position.x, -object.position.z, wide ? 3 : 7), [object.position.x, -object.position.z, 9]);
  const angle = { x: car.x, y: car.y, height: 0, turn: (wide ? 62 * (curve.left ? 1 : -1) : 0) * DEG, tilt: 30 * DEG, view: wide ? 26 : 34, sharp: 20 };
  return fit(focusOn(angle, list, 6), list, wide ? [0.14, 0.27, 0.86, 0.8] : [0.08, 0.34, 0.92, 0.82], aspect);
}

/** The photo someone keeps: the whole thing, looking along the road when there's extra of it. */
export function photoShot(model: Model, story: Story, aspect: number): Frame {
  const { block } = model;
  const pieces = length(model);
  const wide = block.shape === 'wide';
  const left = block.road.curve.left ? 1 : -1;
  const turn = wide && pieces ? Math.min(52, 30 + pieces * 9) * left : 0;
  const angle = { x: 0, y: -3, height: 0, turn: turn * DEG, tilt: 36 * DEG, view: 19, sharp: 19 * block.scale + 13 * pieces };
  return fit(answered(story) ? focusOn(angle, marks(model, story), SPARE * block.scale) : angle, corners(model), wide ? [0.03, 0.3, 0.97, 0.93] : [0.06, 0.3, 0.94, 0.94], aspect);
}

/** The shot part-way between two stops. It rests on each one, then moves. */
export function between(a: Frame, b: Frame, t: number): Frame {
  const k = Math.min(1, Math.max(0, (t - 0.22) / 0.56));
  // Go the short way round.
  const turn = a.turn + Math.atan2(Math.sin(b.turn - a.turn), Math.cos(b.turn - a.turn));
  return blend(a, { ...b, turn }, k * k * (3 - 2 * k));
}
