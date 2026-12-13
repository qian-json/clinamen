/** Asks for answers one at a time and only passes on the newest. */
import type { Road, UnitSystem } from '../../../core/sim';
import type { Ask, Reply } from './answer.worker';
import { answerFor, type Answer } from './brakeAt';

export interface Asker {
  /** The answer, or null when something newer was asked in the meantime. */
  ask(road: Road, speed: number, grip: number, units: UnitSystem): Promise<Answer | null>;
}

export function createAsker(): Asker {
  let sent: Road | null = null;
  let id = 0;
  let waiting: { give(answer: Answer | null): void; here(): Answer } | null = null;
  /** The worker never started, as when the network went away just before. Then the page works things out itself. */
  let broken = false;

  const answered = (answer: Answer | null) => {
    waiting?.give(answer);
    waiting = null;
  };
  const worker = new Worker(new URL('./answer.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<Reply>) => data.id === id && answered(data);
  worker.onerror = () => {
    broken = true;
    if (waiting) answered(waiting.here());
  };

  return {
    ask(road, speed, grip, units) {
      answered(null);
      const here = () => answerFor(road, speed, grip, units);
      const answer = new Promise<Answer | null>((give) => (waiting = { give, here }));
      const mine = ++id;
      if (broken) setTimeout(() => mine === id && answered(here()));
      else worker.postMessage({ id, speed, grip, units, ...(road === sent ? {} : { road }) } satisfies Ask);
      sent = road;
      return answer;
    },
  };
}
