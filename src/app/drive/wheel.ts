/**
 * What hands and feet ask of the car, the same in the drive to one curve and in free drive: how far a full pull turns the
 * front wheels, and how hard the brake may press while the tyres are busy turning. Nothing here steers or brakes for
 * anyone. It only sets how far each control reaches.
 */
import { CAR, G, type Road } from '../../core/sim';

/** Share of the grip a full pull uses: nearly all of it at town speeds, less on the open road, where more only throws the back out. */
const share = (u: number) => 0.95 - 0.1 * Math.min(1, Math.max(0, (u - 13) / 7));

/** The sharpest bend between here and where the car is in `seconds`, 1 / metres. */
export function bendAhead(road: Road, s: number, u: number, seconds = 0.6): number {
  let bend = 0;
  const from = Math.max(0, Math.round(s / road.ds)), to = Math.min(road.n - 1, Math.round((s + seconds * Math.max(0, u)) / road.ds));
  for (let i = Math.min(from, road.n - 1); i <= to; i += 2) bend = Math.max(bend, Math.abs(road.kappa[i]));
  return bend;
}

/** Radians the front tyres slip at their best, which a bend needs on top of its shape, all of it by this radius, metres. */
const SLIP = 0.04, TIGHT = 300;

/**
 * How far the front wheels turn for a full pull, radians: enough to go round on that share of the grip, and in a bend never
 * less than the bend just ahead needs, tyre slip included, so the road can always be followed at a speed it allows. On a
 * straight there's nothing to follow, and more than the grip only slides the car.
 */
export function wheelRange(u: number, grip: number, bend: number): number {
  const needed = 1.25 * CAR.wheelbase * bend + SLIP * Math.min(1, bend * TIGHT);
  return Math.min(0.45, Math.max(needed, 0.01 + (share(u) * CAR.wheelbase * grip * G) / Math.max(9, u * u)));
}

/**
 * Like traction control: when the tyres are busy turning, the gas asks only for what they have to spare, 0.1 to 1. It
 * looks ahead, so a held pedal never leaves the front tyres nothing to steer with in the bend it's coming to. Busy is whichever is more: what the road ahead asks, or what the car is doing. `yaw` is how fast it turns.
 */
export function spareGas(u: number, yaw: number, bend: number, grip: number): number {
  const busy = Math.min(1, Math.max(1.1 * u * u * bend, Math.abs(u * yaw)) / (grip * G));
  return Math.max(0.1, Math.sqrt(1 - busy * busy) * (1 - 0.8 * Math.min(1, busy / 0.5)));
}

/**
 * Like ABS: the brake gets the grip that turning leaves, by how hard the car turns now or the road under it bends, and a
 * little less in a bend, because braking lifts weight off the rear tyres and swings the back out. `bend` is the road's
 * here, not ahead: slowing for a bend is what the brake is for.
 */
export function spareBrake(u: number, yaw: number, bend: number, grip: number): number {
  const busy = Math.min(1, Math.max(u * u * bend, Math.abs(u * yaw)) / (grip * G));
  return Math.max(0.1, Math.sqrt(1 - busy * busy) * (1 - 0.5 * Math.min(1, busy / 0.5)));
}
