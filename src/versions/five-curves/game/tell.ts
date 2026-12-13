import { curveSpeedLimit } from '../../../core/sim';
import type { Round, Verdict } from './round';
import { distance, fromCurve, shortDistance, speed, surface } from './words';

/** What the paper says about a press, in one line and a bit. */
export function tell({ curve }: Round, v: Verdict): { head: string; body: string } {
  const { start, radius } = curve.road.curve, { setup } = curve;
  if (v.kind === 'hopeless') return { head: 'There was no last chance.', body: 'At this speed the car was lost before this road even started.' };
  if (curve.asks === 'hands') {
    const why = `This bend holds about ${speed(curveSpeedLimit(radius, setup.grip))} on ${surface(setup.grip).toLowerCase()}. You came in at ${speed(setup.speed)}.`, spot = `Real hands start ${fromCurve(v.hands, start)}.`;
    if (v.never) return { head: spot, body: why };
    if (v.kind === 'late') return { head: `${distance(v.you - v.handsEnd)} too late for real hands.`, body: `${spot} ${why}` };
    if (v.kind === 'early') return { head: `It holds, with ${distance(v.hands - v.you)} to spare.`, body: `${spot} ${why}` };
    return { head: 'That’s where you’d want to be.', body: `Real hands start ${distance(start - v.handsEnd)} to ${distance(start - v.hands)} before the curve, depending on the driver. ${why}` };
  }
  const chance = fromCurve(v.chance, start);
  if (v.never) return { head: `The last chance was ${chance}.`, body: `It slipped by ${distance(v.you - v.lost)} before the car left its lane.` };
  if (v.kind === 'late') return { head: `You pressed ${distance(v.you - v.lost)} too late.`, body: `The last way out was ${chance}. From where you pressed, not even a perfect car with this grip stays in its lane.` };
  // Far up the road there was time left, but only for a perfect driver. That mustn't sound like an invitation.
  if (v.kind === 'early' && v.made) return { head: 'In time, even for real hands.', body: `The last way out was ${chance}, ${distance(v.chance - v.you)} after your press. Only a perfect driver could have used that road.` };
  if (v.kind === 'early') return { head: `A perfect driver still had ${distance(v.chance - v.you)}.`, body: `The last way out was ${chance}. With real hands, this press was already too late.` };
  const late = v.press > 0 && v.you > v.chance + 0.3;
  return {
    head: 'Nobody can call it closer.',
    body: late
      ? `We let it go from the bar, ${distance(v.you - v.chance)} before you, and it holds. Between the bar and the end of the stripes, nobody can say for sure.`
      : `You pressed on the last way out we found, ${chance}. It holds.`,
  };
}

/** For the sky, how far before the bend to start. After the line break, shorter for a tall screen. */
export const startSky = (ahead: number): string => `Start ${distance(ahead)} before the bend\nStart ${shortDistance(ahead)}|before the bend`;

/** What real hands need, once the camera gets there. Explained in full only the `first` time. */
export function tellHands({ curve }: Round, v: Verdict, first: boolean): { sky: string; head: string; body: string } {
  const ahead = curve.road.curve.start - v.hands, sooner = `That’s ${distance(v.chance - v.hands)} before the last chance.`;
  return {
    sky: startSky(ahead),
    head: first ? 'That’s where real hands have to decide.' : 'Real hands have to decide here.',
    body: v.made ? `${sooner} You pressed in time for that.` : first ? `${sooner} It takes a moment to react, and then room to brake.` : sooner,
  };
}
