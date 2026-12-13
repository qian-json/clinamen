import { CAR, cruiseGas, F, G, ordinaryDriver, type Hands, type Road } from '../../../core/sim';
import { FRONT_SLIP, peakSlip, REAR_SLIP } from '../../../core/sim/car';
import { nearestIndex } from '../../../core/sim/track';

/** What the person in the seat is doing. Steering runs from -1, right, to 1, left. The pedals from 0 to 1. */
export interface Controls {
  steer: number;
  brake: number;
  gas: number;
  /** False until they touch anything. Until then the car drives itself, like an ordinary driver would. */
  taken: boolean;
  /** The speed the car keeps by itself, m/s. Null once they've braked. */
  cruise: number | null;
}

/** Room kept to the edge of the lane at full steering, in metres. */
const SPARE = 0.15;
/** How soon the car heads for where you aim it, per second, and how fast sideways it may go, in m/s. */
const EAGER = 2.9, SIDEWAYS = 0.6;
/** How quickly the path, the way the nose points and the turning itself are put right, each per second. */
const PATH = 2.5, NOSE = 2.5, TURN = 7;
/** Share of the grip that full braking takes. The anti-lock brakes shudder just past it. */
const FOOT = 0.9;

/** Slip that gives a share of the sideways grip, where 1.73 is the most a tire has. The car's tire curve, backwards. */
function slipFor(share: number): number {
  const f = Math.abs(share), f2 = f * f, y = f * (0.667 + 0.21 * f2 + 0.855 * f2 ** 4);
  return share < 0 ? -y : y;
}

/**
 * Your hands on the wheel, with a little help, because a mouse or a thumb is far blunter than two hands.
 * With no input the car follows the middle of the lane. Steering picks a spot to one side of that, almost to
 * the edge and no further, so only running out of grip takes you off the road. The help never knows the
 * answer, it only does what a calm driver's hands and foot do:
 * - it starts straightening up early enough to stop sideways where you aimed
 * - it catches the tail when it steps out, by steering for where the nose should point and not only for the path
 * - it doesn't wind on more wheel than the front tires can use
 * - while you brake and turn at once, it eases the pedal so some grip is left for turning
 */
export function yourHands(road: Road, grip: number, controls: Controls): Hands {
  let self = ordinaryDriver(road, controls.cruise ?? 0), speed = controls.cruise;
  const most = G * grip, reach = road.lane / 2 - CAR.width / 2 - SPARE, tire = peakSlip(grip) / Math.sqrt(3);
  let wanted = Number.NaN, spot = 0;

  return (c, chi, time, dt, ask) => {
    if (!controls.taken) {
      if (speed !== controls.cruise) self = ordinaryDriver(road, (speed = controls.cruise) ?? 0);
      return self(c, chi, time, dt, ask);
    }
    const u = Math.max(c[F.u], 1), drift = chi + c[F.v] / u;
    const bend = (road.kappa[nearestIndex(road, c[F.s] + 0.3 * u)] + road.kappa[nearestIndex(road, c[F.s] + 0.65 * u)]) / 2, round = u * u * bend;

    // Where to be, and how fast to go there and still stop sideways in time.
    const aside = u * drift, spare = Math.max(0.25 * most, 0.5 * most - Math.abs(round));
    // Cutting in early on the inside of a bend needs room too.
    const inside = controls.steer * bend > 0 ? 0.35 * Math.min(1, Math.abs(bend) * 60) : 0;
    spot += ((controls.steer * (reach - inside) - spot) * dt) / 0.04;
    const rest = c[F.n] + 0.25 * aside + (aside * Math.abs(aside)) / (2 * spare);
    const aim = Math.max(-SIDEWAYS, Math.min(SIDEWAYS, EAGER * (spot - rest)));

    // The push sideways that takes, in m/s², and the foot easing off the brake to leave grip for it.
    const change = PATH * (aim - aside), room = Math.max(0.15 * most, 0.9 * most - Math.abs(round));
    const push = Math.max(-most, Math.min(most, round + Math.max(-room, Math.min(room, change))));
    const turning = Math.min(1, Math.abs(round + change) / most);
    const left = Math.sqrt(1 - Math.min(1, 1.2 * turning) ** 2), slow = controls.brake * left * FOOT;

    // The rear tires only push once the nose points into the turn, so the front ones see to that as well.
    const lean = CAR.toRear * bend - slipFor(push / most) * tire * REAR_SLIP;
    const off = push / u - NOSE * (lean - c[F.v] / u) - c[F.r];
    const front = Math.max(-1, Math.min(1, push / most / Math.sqrt(1 - slow * slow) + (TURN * off) / most));
    const travel = (c[F.v] + CAR.toFront * c[F.r]) / u, target = travel + slipFor(front) * tire * FRONT_SLIP;
    if (Number.isNaN(wanted)) wanted = c[F.steer];
    wanted += ((target - wanted) * dt) / 0.023;
    ask.steer = Math.max(-0.5, Math.min(0.5, wanted));

    ask.brake = (slow * most) / CAR.fullBrake;
    if (controls.brake > 0) ask.gas = 0;
    else if (controls.gas > 0) ask.gas = controls.gas * Math.min(1, (0.6 * left * most * CAR.mass) / CAR.driveForce);
    else if (controls.cruise) ask.gas = Math.max(0, cruiseGas(controls.cruise) + 0.25 * (controls.cruise - c[F.u]));
    // Foot off everything: just enough gas that the engine doesn't drag on the front tires mid-turn.
    else ask.gas = turning > 0.4 ? 0.07 : 0.02;
  };
}
