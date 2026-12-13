/** Taking the wheel: a mouse, a keyboard, or two thumbs, from just behind the little car. */
import { CAR, cruiseGas, curveSpeedLimit, G, mpsToMph, takeWheel, type Player } from '../../../core/sim';
import { peakSlip } from '../../../core/sim/car';
import type { Frame } from '../model/framing';
import { HALF } from '../model/land';
import type { Model } from '../model/model';
import { onBlock, onPieces } from '../model/place';
import type { Story } from '../play/types';
import { feet } from '../play/units';
import { advice, tell, tooFast } from '../play/why';
import { liftShot } from './shots';
import type { Tour } from './tour';

export interface Wheel {
  open(): void;
  /** The window turned, and the road on the table with it. Start the drive over. */
  restart(): void;
  /** Runs when somebody comes back with at least one drive. */
  onBack(run: () => void): void;
}

/**
 * Full lock is a bit more than the curve and the ice can use, and a full pedal a bit more than the ice can
 * hold. So there's room to press gently, and still room to overdo it. How we know says so.
 */
const LOCK = 2.2;
const PEDAL = 1.25;
/**
 * The brake lets go by itself at this share of the speed the curve holds. So nobody gets round by stopping on
 * the straight, and what's left to decide is where to start slowing.
 */
const ENOUGH = 0.82;
/**
 * A light hand that steadies the car, so it doesn't weave: front wheel angle for each radian off the road's own
 * direction and for each metre off the middle of the lane, and the most it adds, as a share of full lock. It
 * doesn't know about the curve ahead, so nobody gets round without steering.
 */
const STEADY = { turn: 0.3, aside: 0.02, most: 0.35 };
/** Seconds the car rolls on after it got round, and seconds its nose takes to dig into the snow. */
const [ROLL, DIG] = [0.9, 0.6];
/** What holding a key or the mouse button comes to, and how quickly keys move the hands. */
const FIRM = 0.5;
const KEY_PACE = 2.1;
const DEG = Math.PI / 180;

const WHEEL_PICTURE = `<svg viewBox="0 0 120 120" aria-hidden="true"><g class="rim"><circle cx="60" cy="60" r="48" fill="none" stroke="#14212b" stroke-width="13"/><circle cx="60" cy="60" r="48" fill="none" stroke="#33475a" stroke-width="3"/><path d="M14 56q46-9 92 0v9q-30 3-36 41h-20q-6-38-36-41z" fill="#b9cbd7"/><path d="M60 5.5v13" stroke="#d3201f" stroke-width="6"/><circle cx="60" cy="66" r="11" fill="#d3201f"/></g></svg>`;

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

export function createWheel(model: Model, story: Story, tour: Tour): Wheel {
  const host = document.getElementById('wheel')!;
  host.innerHTML = `
    <div class="line" role="status"><p class="big"></p><p class="small"></p></div>
    <button type="button" class="plain leave">Leave</button>
    <div class="dash">${WHEEL_PICTURE}<p class="pace"><span></span><small>mph</small><i></i></p></div>
    <div class="brake" aria-hidden="true"><b></b><span>Brake</span></div>
    <div class="after"><button type="button" class="main again">Try again</button><button type="button" class="plain done">Back to the model</button></div>`;
  const find = <T extends Element>(selector: string) => host.querySelector<T>(selector)!;
  const [big, small, rim, pace, holds, pad, press, after] = [find<HTMLElement>('.big'), find<HTMLElement>('.small'), find<SVGGElement>('.rim'), find<HTMLElement>('.pace span'), find<HTMLElement>('.pace i'), find<HTMLElement>('.brake'), find<HTMLElement>('.brake b'), find<HTMLElement>('.after')];
  rim.style.transformOrigin = '60px 60px';

  const keys = new Set<string>();
  const watchers: (() => void)[] = [];
  let player: Player | null = null;
  let open = false;
  let going = false;
  let finished = false;
  let drove = false;
  let hand = 0;
  let mouse: number | null = null;
  let anchor = 0;
  /** The brake pedal, 0 to 1, where the foot wants it, and the hardest it was pressed in the curve. */
  let pedal = 0;
  let foot: { id: number; y: number; wants: number; mouse: boolean } | null = null;
  let pressed = 0;
  /** Whether the brake was touched at all. Before that, the gas holds the speed they came with. */
  let braked = false;
  let thumb: { id: number; x: number; from: number } | null = null;
  let outSince = 0;
  /** Seconds since it got round. */
  let round = 0;
  let heading = 0;
  let opener: HTMLElement | null = null;

  const down = (...names: string[]): boolean => names.some((name) => keys.has(name));
  const limit = () => curveSpeedLimit(story.road.curve.radius, story.setup.grip);

  function behind(x: number, y: number, psi: number): Frame {
    const tall = innerHeight > innerWidth;
    return { x: x + Math.cos(psi) * 6, y: y + Math.sin(psi) * 6, height: 0.6, turn: Math.PI / 2 - psi, tilt: 13 * DEG, away: tall ? 23 : 19, view: tall ? 42 : 36, sharp: 11, left: 0.5, top: tall ? 0.45 : 0.52 };
  }

  function start(): void {
    const { road, setup, state } = story.lend();
    player = takeWheel(road, state, setup);
    [going, finished, hand, pedal, pressed, braked, outSince, round] = [false, false, 0, 0, 0, false, 0, 0];
    mouse = thumb = foot = null;
    heading = state.psi;
    after.hidden = true;
    host.classList.remove('calm', 'done', 'going');
    const touch = matchMedia('(pointer: coarse)').matches;
    host.classList.toggle('touch', touch);
    const last = story.runs.at(-1);
    big.textContent = last ? advice(last.cause, last.braked) : 'Get it round the curve. Brake when you think you need to.';
    small.textContent = touch ? 'Touch to go. Steer with your left thumb, and push the brake down with your right.' : 'Press an arrow key to go: left and right steer, down brakes, space stamps on it. Or click, steer with the mouse, and hold the button to brake.';
    model.setDrive(player.record());
    model.setCar(state, 1);
    model.setFrame(behind(state.x, state.y, state.psi), 4);
    show();
  }

  function show(): void {
    if (!player) return;
    const speed = Math.hypot(player.state.u, player.state.v);
    rim.style.transform = `rotate(${(-hand * 130).toFixed(1)}deg)`;
    pace.textContent = String(Math.round(mpsToMph(speed)));
    const fast = speed > limit() * 1.02;
    host.classList.toggle('fast', fast);
    host.classList.toggle('lost', player.outcome === 'lost');
    holds.textContent = fast ? `${Math.round(mpsToMph(limit()))} is all this curve holds` : 'Slow enough. Now steer.';
    press.style.transform = `scaleY(${pedal.toFixed(3)})`;
  }

  function go(): void {
    if (going || finished) return;
    going = true;
    host.classList.add('going');
    model.wake();
  }

  function finish(end: 'round' | 'stopped' | 'lost'): void {
    if (!player || finished) return;
    finished = drove = true;
    host.classList.add('calm', 'done');
    host.classList.remove('going');
    after.hidden = false;
    const drive = player.record();
    const told = tell(drive, story.road, story.setup, end, pressed, model.block.other);
    // The edge of the table can come before the end of the curve, so the recording can't always tell that it got round.
    story.addRun({ drive: { ...drive, saved: told.cause === 'kept' }, cause: told.cause, braked: told.braked });
    model.setFrame(liftShot(model), 1.7);
    const perfect = story.stage === 'all' && story.answer?.t != null ? story.before(story.answer.t) : null;
    const until = tooFast(told.cause) && perfect !== null && told.braked !== null && told.braked > perfect ? ` A perfect driver had until ${feet(perfect)}.` : '';
    big.textContent = told.big;
    small.textContent = told.why + until;
    find<HTMLButtonElement>('.again').focus({ preventScroll: true });
  }

  function leave(): void {
    if (!open) return;
    open = going = false;
    player = null;
    keys.clear();
    host.hidden = true;
    document.documentElement.classList.remove('driving');
    story.takeBack();
    if (drove) for (const run of watchers) run();
    tour.pause(false);
    if (drove) return void opener?.focus({ preventScroll: true });
    story.wait(tour.stop === 'drive');
    opener?.focus({ preventScroll: true });
  }

  model.onFrame((seconds) => {
    if (!open || !player || !going) return false;
    // Keys move the hands, a mouse or a thumb says where they are.
    const [left, right] = [down('ArrowLeft', 'KeyA'), down('ArrowRight', 'KeyD')];
    if (left !== right) hand = clamp(hand + (left ? 1 : -1) * KEY_PACE * seconds, -1, 1);
    else if (mouse !== null) hand += (mouse - hand) * Math.min(1, seconds * 14);
    else if (!thumb) hand *= Math.exp(-seconds * 5);

    const { state } = player;
    // On a road that holds the speed they came with, the brake is just a brake.
    const enough = player.outcome === 'driving' && story.setup.speed > limit() && state.u < limit() * ENOUGH;
    const wants = enough ? 0 : down('Space') ? 1 : down('ArrowDown', 'KeyS') ? FIRM : foot?.wants ?? 0;
    pedal += clamp(wants - pedal, -seconds / 0.12, seconds / 0.4);
    const { speed, grip } = story.setup;
    if (pedal > 0.05 && player.outcome === 'driving') {
      braked = true;
      if (state.s > story.road.curve.start) pressed = Math.max(pressed, pedal);
    }
    const lock = CAR.wheelbase * Math.abs(1 / story.road.curve.radius) + peakSlip(grip) * LOCK;
    const { psi, ds, n } = story.road;
    const off = state.psi - psi[Math.min(n - 1, Math.round(state.s / ds))];
    const steady = clamp(-STEADY.turn * Math.atan2(Math.sin(off), Math.cos(off)) - STEADY.aside * state.n, -STEADY.most * lock, STEADY.most * lock);
    const gas = pedal > 0.02 ? 0 : down('ArrowUp', 'KeyW') ? 0.3 : cruiseGas(braked ? Math.max(1, state.u) : speed);
    player.drive({ steer: steady + hand * (0.5 + 0.5 * Math.abs(hand)) * lock, brake: pedal * PEDAL * ((grip * G) / CAR.fullBrake), gas }, finished ? seconds * Math.max(0, 1 - round / ROLL) : seconds);

    const record = player.record();
    model.setDrive(record);
    const inSnow = player.outcome === 'lost' && state.n * model.block.other < -HALF;
    model.setCar(state, record.frames, inSnow ? Math.min(1, outSince / DIG) : 0);
    const way = state.u > 1 ? state.psi + Math.atan2(state.v, state.u) * 0.6 : heading;
    heading += (way - heading) * Math.min(1, seconds * 3.5);
    // Once it's lost there's nothing left to steer, so the camera starts to rise while the car is still ploughing on.
    if (player.outcome === 'driving') model.setFrame(behind(state.x, state.y, heading), 11);
    else if (!finished) model.setFrame(liftShot(model), 1.7);
    show();

    const gone = !onBlock(model.block, state.x, state.y, 1.2) && !onPieces(model.block, model.laid.joined, state.s, state.n, 1.2);
    if (player.outcome === 'lost') {
      outSince += seconds;
      if (player.over || gone || Math.hypot(state.u, state.v) < 0.4 || outSince > 4) finish('lost');
      if (finished) going = false;
      return true;
    }
    const stopped = player.over && state.u < 0.1;
    if (stopped) finish('stopped');
    else if (player.outcome === 'saved' || player.over || gone) finish('round');
    if (finished) round += seconds;
    if (stopped || gone || round > ROLL) going = false;
    return true;
  });

  /** A thumb on the brake: the farther down the pad, the harder. */
  const onPad = (y: number): number => {
    const { top, height } = pad.getBoundingClientRect();
    return clamp(0.3 + ((y - top) / height) * 0.8, 0.3, 1);
  };

  host.addEventListener('pointerdown', (event) => {
    if ((event.target as Element).closest('.leave, .after') || finished) return;
    event.preventDefault();
    if (event.pointerType === 'mouse') {
      // The first click only sets off. After that, holding the button brakes.
      if (going) foot = { id: event.pointerId, y: event.clientY, wants: FIRM, mouse: true };
      else [mouse, anchor] = [0, event.clientX];
    } else if ((event.target as Element).closest('.brake')) {
      foot = { id: event.pointerId, y: event.clientY, wants: onPad(event.clientY), mouse: false };
    } else {
      thumb ??= { id: event.pointerId, x: event.clientX, from: hand };
    }
    go();
  });
  host.addEventListener('pointermove', (event) => {
    if (foot?.id === event.pointerId) foot.wants = foot.mouse ? clamp(FIRM + (event.clientY - foot.y) / 220, 0.25, 1) : onPad(event.clientY);
    if (event.pointerType === 'mouse') {
      if (going && mouse !== null) mouse = clamp((anchor - event.clientX) / (innerWidth * 0.24), -1, 1);
    } else if (thumb?.id === event.pointerId) {
      hand = clamp(thumb.from + (thumb.x - event.clientX) / 84, -1, 1);
      show();
    }
  });
  const up = (event: PointerEvent) => {
    if (event.pointerId === foot?.id) foot = null;
    if (event.pointerId === thumb?.id) thumb = null;
  };
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
  host.addEventListener('contextmenu', (event) => event.preventDefault());

  document.addEventListener('keydown', (event) => {
    if (!open) return;
    if (event.code === 'Escape') return leave();
    if (event.code === 'KeyR') return start();
    if (!/^(Arrow|Key[WASD]$|Space)/.test(event.code) || (finished && event.code === 'Space')) return;
    event.preventDefault();
    if (finished) return;
    keys.add(event.code);
    if (event.code !== 'ArrowUp' || !going) mouse = null;
    go();
  });
  document.addEventListener('keyup', (event) => void keys.delete(event.code));
  addEventListener('blur', () => keys.clear());
  find('.leave').addEventListener('click', leave);
  find('.done').addEventListener('click', leave);
  find('.again').addEventListener('click', start);

  return {
    open() {
      if (open) return;
      open = true;
      drove = false;
      opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      tour.pause(true);
      host.hidden = false;
      document.documentElement.classList.add('driving');
      start();
    },
    restart() {
      if (open) start();
    },
    onBack: (run) => void watchers.push(run),
  };
}
