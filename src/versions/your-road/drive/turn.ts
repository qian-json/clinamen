/** Your turn: the car in your hands, from a few calm seconds before the sign until it's round the curve or off the road. */
import { cruiseGas, startState, takeWheel, type Ask, type Drive, type Player, type Road, type Setup } from '../../../core/sim';
import { shots, type Shot } from '../../../core/world';
import { blowing, morning } from './looks';
import type { RoadScene } from './scene';
import type { Wheel } from './wheel';

export interface Drove {
  stayed: boolean;
  /** Ended up well past the edge of the road. */
  deep: boolean;
  /** Where the brake was first touched, in metres along the road, or null when it never was. */
  braked: number | null;
  /** The whole drive, for the line it left. */
  drive: Drive;
}

export interface Turn {
  start(road: Road, setup: Setup, from: number): void;
  stop(): void;
}

export interface TurnOptions {
  /** The speed, whenever it changes enough to show. */
  onSpeed(mps: number): void;
  onEnd(result: Drove): void;
}

/** Off the brake the car rolls on at no less than this, in m/s, so nobody has to crawl to the curve. */
const CREEP = 3.5;
/** How much gas a careful foot adds on ice, on top of what holds the speed. */
const CAREFUL = 0.1;

/** Behind the car. When the tires let go it swings wide, tips in and draws back a little, so you see the slide as it starts. */
function behind(slide: () => number): Shot {
  const chase = shots.chase({ distance: 8.2, height: 2.7, ahead: 10 });
  let now = 0;
  let before = 0;
  return (out, car, seconds) => {
    now += (slide() - now) * (1 - Math.exp(-5 * Math.max(0, seconds - before)));
    before = seconds;
    chase(out, car, seconds);
    const [across, along] = [Math.sin(car.travel), Math.cos(car.travel)];
    out.eye.x += across * now * 7;
    out.eye.z += along * now * 7;
    out.eye.y -= Math.abs(now) * 1.8;
    out.fov += Math.abs(now) * 22;
  };
}

export function createTurn(scene: RoadScene, wheel: Wheel, { onSpeed, onEnd }: TurnOptions): Turn {
  const { stage } = scene;
  const asking: Ask = { steer: 0, brake: 0, gas: 0 };
  let leave: (() => void) | null = null;

  const turn: Turn = {
    start(road, setup, from) {
      turn.stop();
      const player: Player = takeWheel(road, startState(road, setup, from), setup);
      const { state } = player;
      let braked: number | null = null;
      let ended = 0;
      scene.hideCars();
      stage.cutAfter(-1);
      scene.showOne(state);
      stage.setLook(blowing, 0);
      scene.cut(behind(() => (state.u > 2 ? Math.max(-0.35, Math.min(0.35, Math.atan2(state.v, state.u))) : 0)));
      wheel.start(road);
      leave = stage.onFrame((dt) => {
        // Off the brake, the car holds the speed you came in with until you've slowed down once. Then the gas is yours.
        const wanted = wheel.going ? setup.speed : CREEP;
        if (braked === null) asking.gas = Math.max(0, Math.min(1, cruiseGas(setup.speed) + 0.25 * (setup.speed - state.u)));
        else asking.gas = state.u < wanted ? cruiseGas(state.u) + CAREFUL : 0.02;
        wheel.read(dt, state.u, asking);
        if (wheel.braking) braked ??= state.s;
        player.drive(asking, dt);
        stage.addMoment(state);
        scene.showOne(state);
        onSpeed(Math.hypot(state.u, state.v));
        const lost = player.outcome === 'lost';
        if (player.outcome !== 'driving' || player.over || state.s > road.curve.end + 25) ended += dt;
        if (ended < (lost ? 1.9 : 0.9)) return true;
        turn.stop();
        onEnd({ stayed: !lost, deep: Math.abs(state.n) > 2.6, braked, drive: player.record() });
        return false;
      });
    },
    stop() {
      if (leave) stage.setLook(morning, 0);
      leave?.();
      leave = null;
      wheel.stop();
    },
  };
  return turn;
}
