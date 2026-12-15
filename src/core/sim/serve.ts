import { hopeless } from './bound';
import { lastChanceInSteps } from './search';
import { ignoring, roughSlowDown, slowDownInSteps } from './slowDown';
import type { Drive, Ending, Hopeless, LastChance, Road, Setup, SlowDown } from './types';

/** Every question the worker can answer: what goes in and what comes back. */
export interface Questions {
  slowDown: { ask: { setup: Setup }; answer: SlowDown };
  ignoring: { ask: { setups: Setup[]; from?: number }; answer: Ending[] };
  hopeless: { ask: { drive: Drive; setup: Setup }; answer: Hopeless };
  lastChance: { ask: { drive: Drive; setup: Setup }; answer: LastChance };
  rough: { ask: { setups: Setup[] }; answer: SlowDown[] };
}
export type Kind = keyof Questions;

export type ToWorker =
  | { type: 'ask'; id: number; kind: Kind; roadId: number; ask: Questions[Kind]['ask'] }
  | { type: 'road'; roadId: number; road: Road }
  | { type: 'forget'; roadId: number }
  | { type: 'drop'; id: number };

export type FromWorker = { hello: true } | { id: number; answer: Questions[Kind]['answer'] | null } | { id: number; error: string };

/** The bits of a worker or a message port that we use. */
export interface Port {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent) => void) | null;
}

/**
 * Answer questions that arrive on a port. Long jobs are done in small steps. Between steps the worker
 * reads its messages, so a "drop" stops the job within one step.
 */
export function serve(port: Port): void {
  const roads = new Map<number, Road>();
  const dropped = new Set<number>();

  port.onmessage = ({ data }: MessageEvent<ToWorker>) => {
    if (data.type === 'road') roads.set(data.roadId, data.road);
    else if (data.type === 'forget') roads.delete(data.roadId);
    else if (data.type === 'drop') dropped.add(data.id);
    else void reply(data);
  };
  // Says the code has loaded, so whoever is waiting knows an answer is coming, however slow.
  port.postMessage({ hello: true } satisfies FromWorker);

  async function reply({ id, kind, roadId, ask }: Extract<ToWorker, { type: 'ask' }>): Promise<void> {
    try {
      const road = roads.get(roadId);
      if (!road) throw new Error('That road was never sent.');
      const answer = await finish(steps(road, kind, ask), () => dropped.has(id));
      port.postMessage({ id, answer } satisfies FromWorker, buffersIn(answer));
    } catch (error) {
      port.postMessage({ id, error: error instanceof Error ? error.message : String(error) } satisfies FromWorker);
    }
    dropped.delete(id);
  }
}

function* steps(road: Road, kind: Kind, ask: unknown): Generator<void, Questions[Kind]['answer'], void> {
  switch (kind) {
    case 'slowDown': {
      const { setup } = ask as Questions['slowDown']['ask'];
      return yield* slowDownInSteps(road, setup);
    }
    case 'ignoring': {
      const { setups, from } = ask as Questions['ignoring']['ask'];
      return setups.map((setup) => ignoring(road, setup, from));
    }
    case 'hopeless': {
      const { drive, setup } = ask as Questions['hopeless']['ask'];
      return hopeless(road, drive, setup);
    }
    case 'lastChance': {
      const { drive, setup } = ask as Questions['lastChance']['ask'];
      return yield* lastChanceInSteps(road, drive, setup);
    }
    case 'rough': {
      const answers: SlowDown[] = [];
      for (const setup of (ask as Questions['rough']['ask']).setups) {
        answers.push(roughSlowDown(road, setup));
        yield;
      }
      return answers;
    }
  }
}

async function finish<T>(job: Generator<void, T, void>, isDropped: () => boolean): Promise<T | null> {
  for (;;) {
    const { done, value } = job.next();
    if (done) return value;
    await nextTurn();
    if (isDropped()) return null;
  }
}

/** Let waiting messages in. A message to ourselves comes back faster than a timer would. */
let turns: MessageChannel | null = null;
const waiting: (() => void)[] = [];
function nextTurn(): Promise<void> {
  if (!turns) {
    turns = new MessageChannel();
    turns.port1.onmessage = () => waiting.shift()?.();
  }
  const { port2 } = turns;
  return new Promise((resolve) => {
    waiting.push(resolve);
    port2.postMessage(0);
  });
}

/** A recorded drive is handed over rather than copied. */
const buffersIn = (answer: Questions[Kind]['answer'] | null): Transferable[] =>
  answer && !Array.isArray(answer) && 'way' in answer && answer.way ? [answer.way.data.buffer] : [];
