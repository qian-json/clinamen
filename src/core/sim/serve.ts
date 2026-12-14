import { brakeBy, type BrakeBy, type BrakeOptions } from './brakeBy';
import { startState } from './drive';
import { driveWith, ordinaryDriver } from './driver';
import { futures } from './futures';
import { findWayOut, lastChance, lastChanceInSteps, ROUGH } from './search';
import { slowDownInSteps } from './slowDown';
import type { CarState, Chance, Drive, KnownWay, LastChance, Road, Setup, SlowDown } from './types';

/** Every question the worker can answer: what goes in and what comes back. */
export interface Questions {
  crash: { ask: { setup: Setup; from: number }; answer: Drive };
  slowDown: { ask: { setup: Setup }; answer: SlowDown };
  lastChance: { ask: { drive: Drive; setup: Setup }; answer: LastChance };
  roughChance: { ask: { drive: Drive; setup: Setup }; answer: LastChance };
  findWayOut: { ask: { state: CarState; setup: Setup }; answer: Chance };
  futures: { ask: { state: CarState; setup: Setup; count: number; known?: readonly KnownWay[] }; answer: Drive[] };
  brakeMap: { ask: { speeds: number[]; grip: number; options: BrakeOptions }; answer: BrakeBy[] };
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
    case 'crash': {
      const { setup, from } = ask as Questions['crash']['ask'];
      return driveWith(road, startState(road, setup, from), setup, ordinaryDriver);
    }
    case 'slowDown': {
      const { setup } = ask as Questions['slowDown']['ask'];
      return yield* slowDownInSteps(road, setup);
    }
    case 'lastChance': {
      const { drive, setup } = ask as Questions['lastChance']['ask'];
      return yield* lastChanceInSteps(road, drive, setup);
    }
    case 'roughChance': {
      const { drive, setup } = ask as Questions['roughChance']['ask'];
      return lastChance(road, drive, setup, ROUGH);
    }
    case 'findWayOut': {
      const { state, setup } = ask as Questions['findWayOut']['ask'];
      return findWayOut(road, state, setup);
    }
    case 'futures': {
      const { state, setup, count, known } = ask as Questions['futures']['ask'];
      return futures(road, state, setup, count, known);
    }
    case 'brakeMap': {
      const { speeds, grip, options } = ask as Questions['brakeMap']['ask'];
      const map: BrakeBy[] = [];
      for (const speed of speeds) {
        map.push(brakeBy(road, speed, grip, options));
        yield;
      }
      return map;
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

/** Recorded drives are handed over rather than copied. */
function buffersIn(answer: Questions[Kind]['answer'] | null): Transferable[] {
  if (!answer) return [];
  if (Array.isArray(answer)) return answer.flatMap((item) => ('data' in item ? [item.data.buffer] : []));
  if ('data' in answer) return [answer.data.buffer];
  if (!('way' in answer)) return [];
  return answer.way ? [answer.way.data.buffer] : [];
}
