/**
 * The 3D side of the page: one curve, one question. You put your flag where you'd brake, one car comes
 * apart into three, and then the sign goes in where ice needs you to start.
 */
import { toRoad, type RealCurve } from '../../../core/road';
import { type Drive, type LastChance, type Road } from '../../../core/sim';
import { arrowFor, type Arrow } from '../route/shape';
import { paintFaces, paintSign, signFont, type SignText } from '../sign/face';
import type { SignOrder } from '../sign/signSheet';
import { aGrip, iceName, iceSlider, speedSlider } from '../ui/controls';
import { button, el, icon } from '../ui/dom';
import * as say from '../units';
import { approachTo } from './approach';
import { createAnswers } from './answers';
import { driveFor, type Answer } from './brakeAt';
import { createFlag } from './flag';
import type { Stand } from './framing';
import { fetchLand, woodsAround, type Land } from './horizon';
import { fetchNeighbourhood, type Crossing, type Neighbourhood } from './neighbourhood';
import { pointOn } from './path';
import { createPins, type Box } from './pins';
import { createPlates, pursuit, timing } from './replay';
import { createScene } from './scene';
import { createTurn, type Drove } from './turn';
import { verdict, wheelVerdict, type Landmark, type Words } from './verdict';
import { createWheel } from './wheel';

export interface Visit {
  curve: RealCurve;
  speed: number;
  grip: number;
  /** Someone else's braking spot, in metres before the curve, and their first name. */
  friend?: { guess: number; from: string };
  /** "Curve 12 of 57", when it's part of a longer road. */
  place?: string;
  /** The land around it, when the map has it. */
  land?: Land;
}

export interface RoomOptions {
  onBack(): void;
  onSign(order: SignOrder): void;
  onSpeed(speed: number): void;
  onGrip(grip: number): void;
  /** Null when there's no next curve to go to. */
  next(): (() => void) | null;
  /** The first answer was shown. */
  onAnswered(): void;
}

/** Everything the "how we know" panel wants to print about the curve on screen. */
export interface Evidence {
  road: Road;
  speed: number;
  grip: number;
  answer: Answer;
  last: LastChance | null;
  /** Metres before the curve where the last way out was found, and from where not even an ideal car stays. */
  lastWay: number | null;
  hopeless: number | null;
}

export interface Room {
  readonly element: HTMLElement;
  /** Gets a curve ready. The stand is where the camera will be, so the map can fly to the same place. */
  prepare(visit: Visit): { stand: Stand; ready: Promise<boolean> };
  /** Plays a moment of the three cars out of sight, so the graphics chip has met everything before it counts. */
  rehearse(): Promise<void>;
  /** With `arriving`, the camera first comes down from where the map's was. */
  show(arriving?: () => { stand: Stand; there: boolean }): void;
  hide(): void;
  readonly evidence: Evidence | null;
  readonly open: boolean;
}

/** `guess` is before anyone has seen the answer, `answer` is everything after, when moving the flag or a slider shows right away what changes. */
type Mode = 'guess' | 'play' | 'answer' | 'wheel';

const DRY = 0.8;
const PACKED = 0.35;
/** How long the streets and houses may keep someone waiting, in milliseconds. */
const PATIENCE = 2000;
/** Seconds of road before the sign, or the curve when there's no sign, for someone who takes the wheel. */
const LEAD_IN = 3;
/** Most street names shown along the road at once. */
const NAMES = 3;
/** A street this many seconds before the sign is still close enough to say "start there". */
const EARLIER = 4;

export function createRoom(options: RoomOptions): Room {
  const canvas = el('canvas', { class: 'room-view', 'aria-hidden': 'true' });
  const pinHost = el('div', 'pins');
  const title = el('h2', { tabindex: '-1' });
  const more = el('p');
  const words = el('div', { class: 'room-say', role: 'status' }, title, more);
  const roadName = el('b');
  const roadPlace = el('span');
  const actions = el('div', 'room-actions');
  const dock = el('div', 'dock room-dock');
  const element = el('section', { class: 'room', 'aria-label': 'Your curve in 3D' }, canvas, pinHost);
  element.hidden = true;

  const scene = createScene(canvas);
  const { stage } = scene;
  const wheel = createWheel(canvas);

  // ---- what stands on the road ----
  const pins = createPins(scene, pinHost);
  const answerPin = pins.add('answer', []);
  const flag = createFlag();
  const flagPin = pins.add('flag', [], flag.face);
  const curvePlate = el('div', 'small-plate white');
  const curvePin = pins.add('', [], curvePlate);
  const brakedPin = pins.add('', [], el('div', 'small-plate orange', 'You braked here'));
  const friendPlate = el('div', 'small-plate orange');
  const friendPin = pins.add('', [], friendPlate);
  const streetPins = Array.from({ length: NAMES }, () => pins.add('street', [], el('div', 'street-plate')));
  for (const pin of streetPins) pin.shy = true;
  const plates = createPlates(scene, pinHost);

  const speeds = speedSlider((value) => {
    options.onSpeed(value);
    change();
  });
  const ices = iceSlider((value) => {
    options.onGrip(value);
    change();
  });
  dock.append(speeds.element, ices.element, actions);
  element.append(
    el('div', 'room-top', button(icon('back'), 'round back', () => options.onBack(), 'Back to the map'), el('div', 'road-sign', roadName, roadPlace)),
    words, dock, wheel.element,
    el('p', 'room-credit', el('a', { href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener' }, 'Map data © OpenStreetMap contributors')));

  // ---- what we know ----
  let visit: Visit | null = null;
  let road: Road | null = null;
  let arrow: Arrow | null = null;
  let crossings: readonly Crossing[] = [];
  let landmark: Crossing | null = null;
  let guess: number | null = null;
  let hover: number | null = null;
  let mode: Mode = 'guess';
  let stopBeckoning: (() => void) | null = null;
  let revealed = false;
  let drives: Drive[] = [];
  let drove: Drove | null = null;
  let clock = 0;
  let over = 0;
  let stopLoop: (() => void) | null = null;
  /** Stops asking for the streets around the last curve. */
  let asking: AbortController | null = null;
  /** The curve the scene already stands on, so coming back to it costs nothing. */
  let built = '';
  /** The curve the mountains behind it were raised for. */
  let landed = '';
  let rehearsal: Promise<void> | null = null;

  const coarse = matchMedia('(pointer: coarse)');
  const isTall = () => innerWidth < innerHeight * 0.85;
  /** Not enough height for words above the road, so they go beside it. */
  const isLow = () => innerHeight < 700 && innerWidth > innerHeight;
  const curveAt = () => road!.curve.start;
  const before = (s: number) => Math.max(0, curveAt() - s);

  const turn = createTurn(scene, wheel, {
    onSpeed(mps) {
      const text = say.speed(mps);
      if (more.textContent !== text) more.textContent = text;
    },
    onEnd(result) {
      drove = result;
      settle();
    },
  });

  // ---- where everything fits ----
  /** Keeps the free part of the page in mind, so nothing important hides under words or controls. */
  function roomLeft() {
    const bottom = Math.max(90, innerHeight - dock.getBoundingClientRect().top + 24);
    if (isLow()) return { left: innerWidth * 0.47, right: 90, top: Math.min(190, innerHeight * 0.34), bottom: bottom + 10 };
    if (isTall()) return { left: 100, right: revealed ? 145 : 110, top: 235, bottom: bottom + (revealed ? 50 : 0) };
    // The answer's sign stands on the near end of the road and needs the height.
    return { left: 130, right: 130, top: innerHeight * 0.3, bottom: bottom + 46 };
  }

  function overview(): Stand {
    const theirs = visit?.friend ? curveAt() - visit.friend.guess : Infinity;
    const early = revealed
      ? Math.min(answers.now?.sign ?? Infinity, landmark?.s ?? Infinity, guess ?? Infinity, theirs, drove?.braked ?? Infinity, curveAt() - 45) - 12
      : Math.min(guess ?? Infinity, curveAt() - Math.max(60, speeds.value * 7)) - 8;
    const [from, to, free] = [Math.max(0, early), Math.min(road!.curve.end, curveAt() + 75), roomLeft()];
    return revealed ? scene.answerView(from, to, free) : scene.overview(from, to, free);
  }

  /**
   * Which sides a plate may hang on. A tall page has the road running up it and away from the bend, so plates go beside
   * it there: the sign where the road leaves most room, the others across from it.
   */
  function chooseHangs(): void {
    const tall = isTall();
    const [roomy, other] = road?.curve.left === false ? ['right', 'left'] as const : ['left', 'right'] as const;
    answerPin.hangs = tall ? [[roomy, 34], [other, 34]] : [['up', 44], ['up', 18], ['left', 30]];
    flagPin.hangs = tall ? [[other, 28], [roomy, 28]] : [['up', 62], ['down', 30], ['right', 40], ['up', 24]];
    const small = tall ? [[other, 26], [roomy, 26]] as const : [['right', 34], ['down', 44], ['down', 104], ['up', 30], ['up', 100]] as const;
    for (const pin of [curvePin, brakedPin, friendPin]) pin.hangs = small;
    for (const pin of streetPins) pin.hangs = tall ? [[roomy, 60], [other, 60]] : [['down', 26], ['right', 40], ['down', 70]];
  }

  let covered: Box[] = [];
  function measure(): void {
    chooseHangs();
    covered = [title, more, dock].filter((part) => part.getClientRects().length).map((part) => {
      const range = document.createRange();
      range.selectNodeContents(part);
      const { left, top, right, bottom } = part === dock ? part.getBoundingClientRect() : range.getBoundingClientRect();
      return [left, top, right, bottom] as const;
    });
  }
  /** The car that slid off is the point of the answer, so no plate may cover it. */
  const off = { x: 0, y: 0, w: 0 };
  function slidOff(): Box[] {
    const [ice] = scene.cars;
    if (mode !== 'answer' || (drove ? drove.stayed : !drives.length || drives[0].saved)) return [];
    stage.toPage(ice.x, ice.y, 0.8, off);
    return off.w > 0 ? [[off.x - 26, off.y - 18, off.x + 26, off.y + 18]] : [];
  }
  stage.onDrawn(() => {
    pins.place(mode === 'play' || mode === 'wheel' ? [] : [...covered, ...slidOff()]);
    if (mode === 'play') plates.place(drives, clock, iceName(ices.value));
  });

  // ---- answers coming in ----
  const answers = createAnswers({
    onAnswer() {
      landmark = findLandmark();
      if (revealed && mode === 'answer') {
        tryHere();
        showAnswer(false);
        scene.stand(overview(), 0.6);
      }
      refreshActions();
    },
    onRange: () => revealed && mode === 'answer' && showAnswer(false),
  });
  const ask = () => answers.ask(road!, speeds.value, ices.value);

  /** The last street before the sign, as long as braking from there works too. People know where a street is better than how long 400 feet are. */
  function findLandmark(): Crossing | null {
    if (answers.now?.kind !== 'brake') return null;
    const { sign } = answers.now;
    const street = crossings.filter(({ s }) => s <= sign && s > sign - Math.max(45, EARLIER * speeds.value)).pop();
    return street && driveFor({ ...answers.question(), from: Math.max(0, street.s - speeds.value) }, street.s).saved ? street : null;
  }
  const landmarkWords = (): Landmark | null => landmark && { name: landmark.name, before: before(landmark.s) };

  /** Green plates with the names of the streets you pass on the way in. */
  function showStreets(shown: boolean): void {
    const ahead = crossings.filter(({ s }) => s < curveAt() - 8 && s > curveAt() - speeds.value * 14);
    const picked = landmark && revealed ? [landmark, ...ahead.filter((one) => one !== landmark)] : ahead.slice(-NAMES).reverse();
    streetPins.forEach((pin, i) => {
      pin.element.classList.toggle('start', revealed && !!landmark && picked[i] === landmark);
      pin.at = shown && picked[i] ? { s: picked[i].s, n: -2.6 } : null;
      if (picked[i]) pin.element.lastElementChild!.firstElementChild!.textContent = picked[i].name;
    });
  }

  /** A slider moved. */
  function change(): void {
    if (!road) return;
    if (mode === 'play') setMode(revealed ? 'answer' : 'guess');
    drove = null;
    ask();
    showFlag();
    if (mode === 'guess') scene.stand(overview(), 0.5);
    refreshActions();
  }

  // ---- the flag ----
  function showFlag(): void {
    const s = guess ?? hover;
    const waiting = mode === 'guess' || mode === 'answer';
    flagPin.at = s === null || !waiting ? null : { s, n: 0.6 };
    flagPin.element.classList.toggle('loose', guess === null);
    scene.setGuess(s !== null && mode !== 'wheel' ? s : null);
    if (s !== null) flag.say(mode === 'answer' && !drove ? 'You braked here' : drove ? 'Your flag' : "I'd start braking here", `${say.distance(before(s))} before the curve`, before(s));
    showStreets(waiting);
    curvePin.at = waiting ? { s: curveAt(), n: -1.7 } : null;
    const limit = mode === 'answer' && answers.now?.kind === 'brake';
    curvePlate.textContent = limit ? `Be slow by here: ${say.speed(answers.now!.slowTo)}` : 'Curve starts';
  }

  /** Slides a faint flag up the road once, which says more than words about what to do with it. */
  function beckon(): void {
    stopBeckoning?.();
    if (guess !== null || mode !== 'guess' || element.hidden) return;
    const [from, to] = [curveAt() - speeds.value * 6, curveAt() - 6];
    let part = 0;
    const stop = stage.onFrame((dt) => {
      part += dt / 1.9;
      if (part >= 1) stopBeckoning?.();
      else {
        hover = from + (to - from) * part * part * (3 - 2 * part);
        showFlag();
      }
      return part < 1;
    });
    stopBeckoning = () => {
      stop();
      stopBeckoning = null;
      hover = null;
      showFlag();
    };
  }

  const reach = (s: number) => Math.max(curveAt() - Math.min(curveAt() - 5, speeds.value * 24), Math.min(curveAt() - 1, s));
  let frameAsked = false;
  flag.listen(scene, canvas, {
    spot: () => guess,
    first: () => curveAt() - speeds.value * 1.5,
    free: () => mode === 'guess' || mode === 'answer',
    allows: (s) => s < curveAt() + 12 && s > 1,
    onHover(s) {
      if (s !== null) stopBeckoning?.();
      else if (stopBeckoning) return;
      hover = s === null ? null : reach(s);
      showFlag();
    },
    onMove(s) {
      stopBeckoning?.();
      const planting = guess === null;
      guess = reach(s);
      hover = null;
      showFlag();
      if (planting) setMode(mode);
      if (mode !== 'answer' || frameAsked) return;
      // The cars follow the flag, once for each picture.
      frameAsked = true;
      requestAnimationFrame(() => {
        frameAsked = false;
        if (mode !== 'answer') return;
        drove = null;
        tryHere();
        showAnswer(false);
      });
    },
    onDrop() {
      refreshActions();
      if (guess !== null) scene.stand(overview(), 0.7);
    },
    onPuzzled() {
      tell([title.textContent!, `${coarse.matches ? 'Tap' : 'Click'} the road where you'd start braking.`]);
      beckon();
    },
    onGo: () => mode === 'guess' && !answers.stale && play(),
  });

  // ---- the three cars ----
  function drivesFrom(from: number): Drive[] {
    const q = { ...answers.question(), from };
    return [ices.value, PACKED, DRY].map((surface) => driveFor(q, guess!, surface));
  }

  function play(): void {
    if (!answers.now || !road || guess === null) return;
    // A couple of calm seconds, then the flag.
    drives = drivesFrom(Math.max(0, guess - speeds.value * 2));
    drove = null;
    setMode('play');
    clock = 0;
    const { pace, over: end } = timing(drives, guess, road.curve);
    over = end;
    scene.setDrives(drives, true);
    scene.showCars(0, 0);
    scene.cut(pursuit(scene, isTall(), drives[0].saved));
    stopLoop = stage.onFrame((dt) => {
      clock += dt * pace(clock);
      scene.showCars(clock, guess!);
      if (clock < over) return true;
      settle();
      return false;
    });
  }

  function stopPlay(): void {
    stopLoop?.();
    stopLoop = null;
    plates.hide();
  }

  /** Works out where the three cars end up for the flag and the sliders as they are, without playing it. */
  function tryHere(): void {
    if (!answers.now || guess === null) return;
    drives = drivesFrom(Math.max(0, guess - speeds.value));
    over = timing(drives, guess, road!.curve).over;
  }

  // ---- the answer ----
  /** The cars have stopped, or you have. Pull back and show where braking had to start. */
  function settle(): void {
    const first = !revealed;
    revealed = true;
    if (!drove && !drives.length) tryHere();
    setMode('answer');
    showAnswer(first || mode === 'answer');
    scene.stand(overview(), 1.7);
    if (first) options.onAnswered();
  }

  const signText = (sign: number): SignText => ({
    arrow: arrow!, speed: say.speedNumber(answers.now!.slowTo), unit: say.speedUnit().toUpperCase(), distance: say.distance(before(sign)).toUpperCase(),
  });

  let lastFace = '';
  function showAnswer(fresh: boolean): void {
    if (!answers.now || !road) return;
    showFlag();
    // Their lines start at the curve, so the painted road before it stays easy to read.
    scene.setDrives(drove ? [drove.drive] : drives, false);
    scene.showCars(drove ? drove.drive.frames * drove.drive.dt : over, curveAt() - 2);
    if (answers.now.kind === 'brake') {
      const { sign, last } = answers.now;
      scene.setAnswer({ sign, last, ...answers.range }, fresh);
      answerPin.at = { s: sign, n: 0.6 };
      const text = signText(sign);
      const face = `${text.speed}${text.unit}${text.distance}`;
      if (face !== lastFace) {
        lastFace = face;
        void signFont().then(() => {
          if (face !== lastFace) return;
          answerPin.element.lastElementChild!.replaceChildren(paintSign(440, text));
          scene.setSign(paintFaces(text), sign);
        });
      }
    } else {
      scene.setAnswer(null);
      scene.setSign(null, 0);
      answerPin.at = null;
      lastFace = '';
    }
    if (fresh) {
      answerPin.element.classList.remove('planted');
      requestAnimationFrame(() => answerPin.element.classList.add('planted'));
    }
    brakedPin.at = drove && drove.braked !== null ? { s: drove.braked, n: -1.7 } : null;
    const friend = visit?.friend;
    friendPin.at = friend ? { s: curveAt() - friend.guess, n: -1.7 } : null;
    if (friend) friendPlate.textContent = `${friend.from || 'Your friend'} braked here`;
    sayAnswer();
  }

  function sayAnswer(): void {
    if (mode !== 'answer' || !answers.now || !visit) return;
    const { last, sign } = answers.now;
    if (drove) tell(wheelVerdict(drove, drove.braked === null ? null : curveAt() - drove.braked, last && before(last)));
    else {
      tell(verdict({
        visit, answer: answers.now, speed: speeds.value, grip: ices.value, braked: before(guess!), last: last && before(last), sign: sign && before(sign),
        landmark: landmarkWords(), snowHeld: !!drives[1]?.saved, dryHeld: !!drives[2]?.saved,
      }));
    }
  }

  function tell([big, small]: Words): void {
    title.textContent = big;
    more.textContent = small;
    more.hidden = !small;
    measure();
  }

  // ---- modes ----
  function setMode(next: Mode): void {
    mode = next;
    element.dataset.mode = next;
    scene.driving(next === 'wheel');
    scene.showSign(next === 'wheel');
    if (next !== 'play') stopPlay();
    if (next !== 'wheel') turn.stop();
    if (next === 'guess') {
      scene.hideCars();
      scene.setAnswer(null);
      const { friend } = visit!;
      tell([
        friend ? `${friend.from || 'A friend'} braked somewhere on this road. Where would you?` : 'Where would you start braking?',
        guess === null ? 'Put your flag on the road.' : 'Three cars will brake there: one on ice, one on packed snow, one on a dry road.',
      ]);
      answerPin.at = friendPin.at = brakedPin.at = null;
    } else if (next !== 'answer') {
      answerPin.at = friendPin.at = brakedPin.at = null;
      tell(next === 'wheel' ? ['You have the wheel', say.speed(speeds.value)] : ['', '']);
    }
    showFlag();
    refreshActions();
  }

  function drive(): void {
    if (!road) return;
    setMode('wheel');
    turn.start(road, { speed: speeds.value, grip: ices.value }, Math.max(0, (answers.now?.sign ?? curveAt()) - speeds.value * LEAD_IN));
  }

  function refreshActions(): void {
    // Taking away the button someone is dragging from would end the drag.
    if (flag.held && flag.tag.isConnected) return;
    const main = (text: string, press: () => void, off = false) => {
      const made = button(text, 'main', press);
      made.disabled = off;
      return made;
    };
    const buttons: HTMLButtonElement[] = [];
    if (mode === 'guess') buttons.push(guess === null ? flag.tag : main('Brake there', play, answers.stale));
    else if (mode === 'play') buttons.push(button('Skip', 'plain', settle));
    else if (mode === 'wheel') buttons.push(button('Stop', 'plain', settle));
    else {
      const next = options.next();
      if (answers.now?.kind === 'brake') buttons.push(main('Get your sign', order, answers.stale), button(drove ? 'Drive it again' : 'Take the wheel', 'plain', drive));
      else buttons.push(main('Take the wheel', drive));
      if (next) buttons.push(button('Next curve', 'plain', next));
      if (!drove) buttons.unshift(button(icon('play'), 'round replay', play, 'Watch the three cars again'));
    }
    if (buttons.length === actions.children.length && buttons.every((one, i) => one.textContent === actions.children[i].textContent && one.disabled === (actions.children[i] as HTMLButtonElement).disabled)) return;
    // Keep the focus where it was if the same button is still there.
    const focused = actions.contains(document.activeElement) ? document.activeElement!.textContent : null;
    actions.replaceChildren(...buttons);
    if (focused !== null) (buttons.find((b) => b.textContent === focused) ?? buttons[0])?.focus({ preventScroll: true });
  }

  function order(): void {
    if (answers.now?.kind !== 'brake' || !visit || !road || guess === null) return;
    const { sign, last } = answers.now;
    const path = [];
    for (let s = Math.min(sign, landmark?.s ?? sign) - 50; s < road.curve.end + 60; s += 4) path.push(pointOn(road, s));
    options.onSign({
      curve: visit.curve, place: visit.place ?? '', text: signText(sign), speed: speeds.value, grip: ices.value,
      guess: before(guess), braking: before(sign), last: before(last), landmark: landmarkWords(), onWet: answers.onWet, path, sign: pointOn(road, sign),
    });
  }

  /** Resolves once the stage has drawn its next picture. */
  const drawn = () => new Promise<void>((done) => {
    const stop = stage.onDrawn(() => {
      stop();
      done();
    });
    stage.redraw();
  });

  async function rehearse(): Promise<void> {
    if (!road) return;
    const s = curveAt();
    const trial = { road, speed: 16, grip: 0.12, slowTo: 8, from: s - 60 };
    scene.setDrives([0.12, PACKED, DRY].map((surface) => driveFor(trial, s - 50, surface)), true);
    scene.setAnswer({ sign: s - 90, last: s - 60, lastWay: s - 30, hopeless: s - 20 });
    scene.cut(pursuit(scene, isTall(), false));
    for (const moment of [0.6, 1.2, 2.6]) {
      scene.showCars(moment, 0);
      await drawn();
    }
    scene.hideCars();
    scene.setAnswer(null);
    scene.stand(overview(), 0);
    stage.view.settle();
    await drawn();
  }

  window.addEventListener('keydown', (event) => {
    if (element.hidden || document.querySelector('dialog[open]') || event.key !== 'Escape') return;
    if (mode === 'wheel' || mode === 'play') settle();
    else options.onBack();
  });
  let width = innerWidth;
  window.addEventListener('resize', () => {
    if (element.hidden || !road || mode === 'play' || mode === 'wheel' || (innerWidth === width && coarse.matches)) return;
    width = innerWidth;
    measure();
    scene.stand(overview(), 0.4);
  });
  say.units.listeners.add(() => {
    speeds.refresh();
    if (!road || element.hidden) return;
    lastFace = '';
    change();
  });

  return {
    element,
    get evidence() {
      if (!road || !answers.now) return null;
      return {
        road, speed: speeds.value, grip: ices.value, answer: answers.now, last: answers.last,
        lastWay: answers.range.lastWay === null ? null : before(answers.range.lastWay), hopeless: answers.range.hopeless === null ? null : before(answers.range.hopeless),
      };
    },
    get open() {
      return !element.hidden;
    },
    prepare(next) {
      visit = next;
      stopBeckoning?.();
      stopPlay();
      const { curve, land } = next;
      const real = toRoad(curve);
      road = approachTo(real);
      const { start, end } = road.curve;
      const lead = Math.max(22, Math.min(70, (end - start) * 0.45));
      arrow = arrowFor(Array.from({ length: Math.floor((end - start + lead * 1.55) / 2) }, (_, i) => pointOn(road!, start - lead + i * 2)));
      [speeds.value, ices.value] = [next.speed, aGrip(next.grip)];
      roadName.textContent = curve.name;
      roadPlace.textContent = [next.place, curve.place].filter(Boolean).join(', ');
      [guess, hover, drove, drives, revealed, lastFace] = [null, null, null, [], false, ''];
      const shape = JSON.stringify([curve.name, curve.points]);
      const load = async (drawn: Road): Promise<boolean> => {
        crossings = [];
        asking?.abort();
        asking = new AbortController();
        const build = (around: Promise<Neighbourhood | null>) => scene.load(drawn, land && curve.at ? woodsAround(land, curve.at) : null, Math.round(curve.radius * 10), around);
        let late = false;
        const around = fetchNeighbourhood(curve, real, drawn, asking.signal).then(async (found) => {
          if (visit !== next || !found) return null;
          // Too late to wait for, but still good for someone who hasn't done anything yet.
          if (late && (mode !== 'guess' || guess !== null || !(await build(Promise.resolve(found))))) return null;
          crossings = found.crossings;
          landmark = findLandmark();
          if (late) scene.stand(overview(), 0);
          showFlag();
          return found;
        });
        return build(Promise.race([around, new Promise<null>((give) => setTimeout(() => {
          late = true;
          give(null);
        }, PATIENCE))]));
      };
      const ready = shape === built ? Promise.resolve(true) : load(road);
      if (shape !== built) built = '';
      // Raising the mountains takes a moment, so they stay for someone coming back to the same curve.
      if (landed !== shape) scene.setLand(land ?? null, curve.at);
      landed = land ? shape : '';
      element.hidden = false;
      element.classList.add('behind');
      setMode('guess');
      scene.setSign(null, 0);
      ask();
      const stand = overview();
      void ready.then((done) => {
        if (!done || visit !== next) return;
        built = shape;
        showFlag();
        scene.stand(stand, 0);
        stage.view.settle();
      });
      if (!land && curve.at && navigator.onLine !== false) void fetchLand(curve.at).then((found) => found && visit === next && scene.setLand(found, curve.at));
      return { stand, ready };
    },
    rehearse: () => (rehearsal ??= rehearse()),
    show(arriving) {
      element.classList.remove('behind');
      if (arriving) scene.follow(arriving);
      title.focus({ preventScroll: true });
      if (!revealed && !matchMedia('(prefers-reduced-motion: reduce)').matches) setTimeout(beckon, arriving ? 1300 : 500);
    },
    hide() {
      stopBeckoning?.();
      stopPlay();
      turn.stop();
      scene.hideCars();
      element.hidden = true;
    },
  };
}
