import { serve, type FromWorker, type Kind, type Port, type Questions, type ToWorker } from './serve';
import { keepRough, knowsRough } from './slowDown';
import type { Drive, Ending, Hopeless, LastChance, Road, Setup, SlowDown } from './types';

/**
 * The engine, off the main thread. Each call gives a promise. The newest question of each kind wins: an older one gives
 * `null` right away, whether it was waiting or running. So while a knob turns, just ask every time and skip the nulls.
 *
 * If the worker can't start or never says a word, the same work is done on the page instead. Slower to scroll, but
 * nobody is left waiting for an answer that isn't coming.
 */
export interface Sim {
  /** Where an ordinary driver should start to slow down for the road's curve. `roughSlowDown` gives nearly the same at once. */
  slowDown(road: Road, setup: Setup): Promise<SlowDown | null>;
  /**
   * How it ends for someone who holds their speed and never slows on purpose, once for each setup, in the same order.
   * Ask for all five surfaces at once to say "on snow you'd have crashed". `from` is where they set off, in metres along
   * the road, and five and a half seconds before the curve when left out.
   */
  ignoring(road: Road, setups: Setup[], from?: number): Promise<Ending[] | null>;
  /** From when on nobody could have kept the car in its lane, for a drive that left it. Takes tens of milliseconds. */
  hopeless(road: Road, drive: Drive, setup: Setup): Promise<Hopeless | null>;
  /** The same moment, plus the last one that had a way out, with that way. A long search: ask only when you show it. */
  lastChance(road: Road, drive: Drive, setup: Setup): Promise<LastChance | null>;
  /**
   * Works out `roughSlowDown` for all of these off the page, and keeps the answers, so asking for any of them later is
   * instant. For the speeds a knob is likely to be turned to. Resolves once they're kept, or when it was asked again.
   */
  roughAhead(road: Road, setups: Setup[]): Promise<void>;
  dispose(): void;
}

type WorkerLike = Port & { terminate?(): void; onerror?: unknown };

interface Job {
  id: number;
  kind: Kind;
  road: Road;
  ask: Questions[Kind]['ask'];
  resolve(answer: never): void;
  reject(error: Error): void;
}

const startWorker = (): WorkerLike =>
  new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;

/** Longest wait for a worker's first word, milliseconds. A slow phone on a slow network needs a couple of seconds. */
const PATIENCE = 5000;

/** The worker's code, running here on the page. */
function onThisPage(): WorkerLike {
  const { port1, port2 } = new MessageChannel();
  serve(port2 as unknown as Port);
  return {
    postMessage: (message) => port1.postMessage(message),
    get onmessage() {
      return port1.onmessage as Port['onmessage'];
    },
    set onmessage(listen) {
      port1.onmessage = listen;
    },
    terminate() {
      port1.close();
      port2.close();
    },
  };
}

export function createSim(start: () => WorkerLike = startWorker, patience = PATIENCE): Sim {
  // A worker each, opened when first needed, so a long search never holds up the rest.
  const quick = createLane(start, patience);
  const slow = createLane(start, patience);

  return {
    slowDown: (road, setup) => quick.ask('slowDown', road, { setup }),
    ignoring: (road, setups, from) => quick.ask('ignoring', road, { setups, from }),
    hopeless: (road, drive, setup) => quick.ask('hopeless', road, { drive, setup }),
    lastChance: (road, drive, setup) => slow.ask('lastChance', road, { drive, setup }),
    async roughAhead(road, setups) {
      const asked = setups.filter((setup) => !knowsRough(road, setup));
      if (!asked.length) return;
      const answers = await slow.ask('rough', road, { setups: asked });
      answers?.forEach((answer, i) => keepRough(road, asked[i], answer));
    },
    dispose() {
      for (const lane of [quick, slow]) lane.dispose();
    },
  };
}

/** Roads the worker keeps, so a road is sent once and not with every question. */
const ROADS_KEPT = 8;

/**
 * One worker that does one job at a time, with at most one job of each kind waiting. A new question stops a running one
 * of the same kind.
 */
function createLane(start: () => WorkerLike, patience: number) {
  let worker: WorkerLike | null = null;
  let waking: ReturnType<typeof setTimeout> | undefined;
  /** True once a worker has let us down. From then on this lane's work happens on the page. */
  let here = false;
  let running: Job | null = null;
  let nextId = 1;
  const queue: Job[] = [];
  const roadIds = new Map<Road, number>();

  const send = (message: ToWorker): void => worker?.postMessage(message);

  function open(): void {
    let mine: WorkerLike;
    try {
      mine = here ? onThisPage() : start();
    } catch {
      here = true;
      mine = onThisPage();
    }
    worker = mine;
    mine.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      clearTimeout(waking);
      const job = running;
      if ('hello' in data || !job || job.id !== data.id) return;
      running = null;
      if ('error' in data) job.reject(new Error(data.error));
      else job.resolve(data.answer as never);
      runNext();
    };
    if (here) return;
    const giveUp = (): void => {
      if (worker === mine) moveHere();
    };
    mine.onerror = giveUp;
    waking = setTimeout(giveUp, patience);
  }

  /** The worker isn't coming, so do what it was asked to do on the page. */
  function moveHere(): void {
    here = true;
    queue.push(...close());
    if (queue.length === 0) return;
    open();
    runNext();
  }

  /** Let go of the worker. Returns the jobs it never finished. */
  function close(): Job[] {
    const unfinished = running ? [running, ...queue] : [...queue];
    clearTimeout(waking);
    running = null;
    queue.length = 0;
    roadIds.clear();
    worker?.terminate?.();
    worker = null;
    return unfinished;
  }

  function runNext(): void {
    const job = queue.shift();
    if (!job) return;
    running = job;
    send({ type: 'ask', id: job.id, kind: job.kind, roadId: share(job.road), ask: job.ask });
  }

  function share(road: Road): number {
    let id = roadIds.get(road);
    if (id === undefined) {
      id = nextId++;
      send({ type: 'road', roadId: id, road });
      if (roadIds.size >= ROADS_KEPT) {
        const [oldest, oldId] = roadIds.entries().next().value!;
        roadIds.delete(oldest);
        send({ type: 'forget', roadId: oldId });
      }
    } else {
      roadIds.delete(road);
    }
    // Most recently used goes last.
    roadIds.set(road, id);
    return id;
  }

  return {
    ask<K extends Kind>(kind: K, road: Road, question: Questions[K]['ask']): Promise<Questions[K]['answer'] | null> {
      if (!worker) open();
      const waiting = queue.findIndex((job) => job.kind === kind);
      if (waiting >= 0) queue.splice(waiting, 1)[0].resolve(null as never);
      if (running?.kind === kind) {
        send({ type: 'drop', id: running.id });
        running.resolve(null as never);
      }
      return new Promise((resolve, reject) => {
        queue.push({ id: nextId++, kind, road, ask: question, resolve, reject });
        if (!running) runNext();
      });
    },
    dispose() {
      for (const job of close()) job.resolve(null as never);
    },
  };
}
