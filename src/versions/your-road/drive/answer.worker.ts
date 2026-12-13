/** Finds the last braking spot off the main thread, so a slider never waits for it. */
import type { Road, UnitSystem } from '../../../core/sim';
import { answerFor, type Answer } from './brakeAt';

export interface Ask { id: number; road?: Road; speed: number; grip: number; units: UnitSystem }
export type Reply = Answer & { id: number };

let road: Road | null = null;
let next: Ask | null = null;

addEventListener('message', ({ data }: MessageEvent<Ask>) => {
  if (data.road) road = data.road;
  // Only the newest question is worth an answer.
  if (!next) setTimeout(work);
  next = data;
});

function work(): void {
  const ask = next;
  next = null;
  if (ask && road) postMessage({ id: ask.id, ...answerFor(road, ask.speed, ask.grip, ask.units) } satisfies Reply);
}
