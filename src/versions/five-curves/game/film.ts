import { splice, stateAt, type Drive } from '../../../core/sim';
import type { Asker } from './asker';
import { brakesAt, REACTS } from './person';
import type { Round, Truth, Verdict } from './round';

/** What plays after a press: a whole drive, and the moment to pick it up from. */
export interface Film { drive: Drive; from: number; saved: boolean }

/** The drive that answers a press. It never says one thing and shows another. */
export async function filmFor({ curve, drive, leaves }: Round, truth: Truth, { kind, press, never }: Verdict, asker: Asker): Promise<Film> {
  const crash: Film = { drive, from: press, saved: false };
  if (never) return crash;
  if (curve.asks === 'hands') {
    // Quick hands, braking steadily. Inside the stretch that's a hair before they'd be too late.
    const braked = brakesAt(curve, drive, Math.min((kind === 'late' ? press : Math.min(press, truth.hands.until)) + REACTS.quick, leaves ?? Infinity));
    return { drive: braked, from: press, saved: braked.saved };
  }
  if (kind === 'late' || kind === 'hopeless') return crash;
  if (kind === 'early') {
    const found = await asker.wayOut(curve.road, stateAt(drive, press / drive.dt), curve.setup);
    if (found?.way) return { drive: splice(drive, Math.round(press / drive.dt), found.way), from: press, saved: true };
  }
  // The last way out itself. After a press inside the stripes that's a hair back from where they pressed.
  return { drive: splice(drive, Math.round(truth.t! / drive.dt), truth.way!), from: Math.min(press, truth.t!), saved: true };
}
