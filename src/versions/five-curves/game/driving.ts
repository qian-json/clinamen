import { CAR, cruiseGas, F, startState, STRIDE, takeWheel, type CarState, type Player } from '../../../core/sim';
import type { Cues } from './cues';
import { alongLane, slowEnough, steadyFoot } from './person';
import { judge, type Round, type Truth } from './round';
import type { Wheel } from './wheel';
import { speed } from './words';
import type { Sound } from '../page/sound';
import type { Tags } from '../page/tags';
import { LEFT, RIGHT } from '../scene/road';
import { chase, survey } from '../scene/shots';
import type { Stage } from '../scene/stage';

/** Whoever takes the wheel gets this many seconds before the bar, more when there's no bar to see, and this long to look first. */
const HEAD_START = 2.4, LONGER = 3.8, LOOK = 0.9;
/**
 * It's decided once the car has gone round at a speed the bend holds for this long, or simply stayed in its lane for
 * longer. Who braked early is slow enough long before the bend, and doesn't have to wait for it.
 */
const SETTLED = 0.8, LONG_ENOUGH = 3.5, PATIENCE = 3;

/** How a drive went. */
export interface Drove {
  held: boolean;
  /** Their own steering took the car out of its lane. */
  steered: boolean;
  /** Where the brake went on, in metres past the bar. Null when it never did. */
  past: number | null;
  /** Seconds of road between the bar and the brake. */
  later: number;
  /** Speed at the last chance. */
  atLast: number;
}
export interface Told {
  /** They've done something, so the instructions can go. */
  touched(): void;
  done(drove: Drove): void;
}

/** Somebody at the wheel: the same car and the same rules, with their hands on it. */
export function makeDriving(stage: Stage, cues: Cues, tags: Tags, sound: Sound, wheel: Wheel) {
  let player: Player | null = null, round: Round, truth: Truth, told: Told, foot: ReturnType<typeof steadyFoot>;
  let last = 0, holds = 0, atLast = 0, bar = 0, braked: number | null = null, wait = 0, sinceTracks = 0, inBend = 0, slowInBend = 0, slowFor = 0, settled = false, slowing = false;
  const icy = () => round.curve.setup.grip < 0.2, sky = (text: string) => stage.words.say(text, true, true);

  function drawTracks() {
    stage.tracks.set(player!.record(), icy() ? 'roadShade' : 'snowShade');
    // These tracks count from when the wheel was taken.
    stage.tracks.until(1e6);
  }
  function stop() {
    player = null;
    wheel.stop();
  }
  /** The car is off the road for everybody to see, and not only out of its lane. */
  const offRoad = ({ n }: CarState) => {
    const out = round.curve.mirrored ? -n : n;
    return out - CAR.width / 2 < RIGHT || out + CAR.width / 2 > LEFT;
  };
  /** It's decided. The car rolls on while the sky says so. */
  function settle(mine: Player, held: boolean) {
    settled = true;
    const steered = !held && wheel.steering, v = round.curve.setup.speed, past = braked === null ? null : braked - bar;
    wheel.stop();
    if (held) stage.words.say('You|held it');
    else {
      cues.after(0.6, () => {
        sound.thud();
        stage.bump();
      });
      cues.after(1.3, () => stage.words.say(offRoad(mine.state) ? 'Off|the road' : 'Out of|your lane'));
    }
    cues.after(held ? 1.1 : 2, () => player === mine && told.done({ held, steered, past, later: (past ?? 0) / v, atLast }));
  }

  return {
    /** `painted` says whether the marks are on the road, or whether they have to find the spot themselves. */
    start(next: Round, known: Truth, painted: boolean, then: Told) {
      [round, truth, told] = [next, known, then];
      const { curve } = round, { road, setup, from } = curve, { chance, lost, hands, handsEnd } = judge(round, truth, 0), at = Math.max(0, hands - (painted ? HEAD_START : LONGER) * setup.speed), start = startState(road, setup, at);
      start.t = (at - from) / setup.speed;
      player = takeWheel(road, start, setup);
      foot = steadyFoot(road, setup.grip);
      holds = slowEnough(road, setup.grip);
      last = truth.t === null ? 0 : chance;
      bar = hands;
      braked = null;
      atLast = start.u;
      wait = LOOK;
      inBend = slowInBend = slowFor = 0;
      settled = slowing = false;
      stage.setDrive(null, road, icy());
      stage.setTime(start.t);
      stage.pose(start);
      sky(speed(start.u));
      stage.shoot(chase(stage.print!.line, player.state, stage.size));
      stage.print!.surface.paint(painted ? {
        aim: { from: hands, until: handsEnd, ink: 'hands', shown: 1 }, you: 0, grow: 0,
        other: truth.t === null ? undefined : { from: chance, until: lost, ink: 'chance', shown: 1 },
      } : undefined);
      wheel.start();
      stage.wake();
    },
    stop,
    /** Moves everything on. False when there's nothing left to move. */
    step(dt: number): boolean {
      if (!player) return false;
      if ((wait -= dt) > 0) return true;
      const { state } = player, { road, setup: { grip } } = round.curve, here = Math.max(0, Math.min(road.n - 1, Math.round(state.s / road.ds))), lean = state.psi - road.psi[here];
      const lost = player.outcome === 'lost', { brake, gas, enough } = foot(state.u, state.s), braking = settled ? !enough : wheel.braking;
      if (braking && !settled && braked === null) braked = state.s;
      const steer = alongLane(road, state.s, state.n, Math.max(1, state.u), state.v, state.r, Math.atan2(Math.sin(lean), Math.cos(lean))) + wheel.turn(state.u, grip, road.kappa[Math.min(road.n - 1, here + 5)], dt);
      // With no pedal pressed the car keeps its speed, so slowing down is always something they did.
      player.drive({ steer, brake: braking ? Math.max(brake, lost ? 0.08 : 0) : 0, gas: lost ? 0 : braking ? gas : cruiseGas(state.u) }, dt);
      stage.pose(state);
      stage.setTime(state.t);
      stage.puffs.add(rowOf(state), state.t, road);
      sound.road(state.u, Math.abs(state.v));
      if ((sinceTracks += dt) > 0.15) {
        sinceTracks = 0;
        drawTracks();
      }
      if (settled) return !player.over;

      if (state.s < last) atLast = state.u;
      if (wheel.touched) told.touched();
      const slow = state.u <= holds;
      if (slow && !slowing) stage.words.say('Slow|enough');
      else if (!slow) sky(speed(state.u));
      slowing = slow;
      slowFor = slow ? slowFor + dt : 0;
      if (state.s > road.curve.start && Math.abs(state.n) < 0.7) {
        inBend += dt;
        if (slow) slowInBend += dt;
      }
      if (player.outcome === 'lost') settle(player, false);
      else if (player.outcome === 'saved' || slowInBend > SETTLED || inBend > LONG_ENOUGH || slowFor > PATIENCE) settle(player, true);
      return true;
    },
    /** After a drive with no bar: where it would have been, where the brake went on, and the car back on that spot. */
    compare(drove: Drove) {
      if (!player) return;
      const { line, surface } = stage.print!, { start } = round.curve.road.curve, { hands, handsEnd } = judge(round, truth, 0), spot = braked ?? start, at = line.at(spot, 0);
      stop();
      sound.road(0, 0);
      stage.setDrive(null, round.curve.road, icy());
      stage.pose({ ...startState(round.curve.road, round.curve.setup, Math.max(0, spot)), ...at, s: spot, n: 0 });
      const paint = { aim: { from: hands, until: handsEnd, ink: 'hands' as const, shown: 1 }, you: spot, grow: 0, bend: { at: start, shown: 1 } };
      surface.paint(paint);
      stage.shoot(survey(line, Math.min(hands, spot), start, round.curve.road.curve.left ? -0.8 : 0.8, stage.size, 0.22), 1.3);
      cues.after(0.5, () => {
        tags.add({ s: hands, n: 3.4, text: 'The bar', look: 'hands' });
        if (braked !== null) tags.add({ s: spot, n: -2.6, text: 'You braked', look: 'you' });
        tags.add({ s: start, n: 3.4, text: 'Curve starts', look: 'plain' });
        sound.paint();
      });
      if (drove.past !== null) cues.slideAfter(1, 0.7, (k) => {
        paint.grow = 1 - (1 - k) ** 3;
        surface.paint(paint);
      });
    },
  };
}

const row = new Float64Array(STRIDE);
/** One live moment in the order of a drive's frames. */
function rowOf(c: CarState): Float64Array {
  row[F.x] = c.x;
  row[F.y] = c.y;
  row[F.psi] = c.psi;
  row[F.u] = c.u;
  row[F.v] = c.v;
  row[F.brake] = c.brake;
  row[F.n] = c.n;
  return row;
}
