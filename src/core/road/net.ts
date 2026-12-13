/** Fetching with time limits, and failures that can be shown to a person as they are. */

export type Trouble = 'offline' | 'slow' | 'busy' | 'down' | 'nothing' | 'stopped';

const WORDS: Record<Trouble, string> = {
  offline: "You're offline, so the map can't load. The built-in curves still work.",
  slow: 'The map is taking too long to answer. Try again, or use one of the built-in curves.',
  busy: 'The map service is busy right now. Wait a few seconds and try again.',
  down: "The map service isn't answering. Try again later, or use one of the built-in curves.",
  nothing: "There's no road close to that spot. Zoom in and tap right on a road.",
  stopped: 'Stopped.',
};

/** `message` is written for the person using the page. `reason` is for your code. */
export class RoadError extends Error {
  constructor(readonly reason: Trouble, message = WORDS[reason]) {
    super(message);
    this.name = 'RoadError';
  }
}

/** True when a newer request replaced this one, so there is nothing to show. */
export const wasStopped = (error: unknown) => error instanceof RoadError && error.reason === 'stopped';

export interface FetchOptions {
  signal?: AbortSignal;
  /** Milliseconds each try waits for the server to start answering. */
  timeout?: number;
  tries?: number;
}

/** Once an answer has started, a slow connection gets this long to finish it. */
const DOWNLOAD = 20_000;
/** A server that says "too many" is left alone for this long. */
const REST = 20_000;
const resting = new Map<string, number>();

export const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Fetches and reads a response. Tries again after a hiccup, but not after a clear "no". */
export async function fetchBytes(url: string, { signal, timeout = 5000, tries = 2 }: FetchOptions = {}): Promise<Uint8Array> {
  const { host } = new URL(url);
  let trouble: Trouble = 'down';
  for (let attempt = 0; attempt < tries; attempt++) {
    if (signal?.aborted) throw new RoadError('stopped');
    if (attempt) await pause(400 * attempt);
    if (Date.now() < (resting.get(host) ?? 0)) throw new RoadError('busy');
    const stopper = new AbortController();
    const stop = () => stopper.abort();
    let late = false;
    const giveUp = () => {
      late = true;
      stop();
    };
    let clock = setTimeout(giveUp, timeout);
    signal?.addEventListener('abort', stop, { once: true });
    try {
      const response = await fetch(url, { signal: stopper.signal });
      clearTimeout(clock);
      clock = setTimeout(giveUp, DOWNLOAD);
      if (response.ok) return new Uint8Array(await response.arrayBuffer());
      // A missing tile means there's nothing there, like the middle of a sea.
      if (response.status === 404 || response.status === 410) return new Uint8Array();
      trouble = response.status === 429 || response.status === 503 || response.status === 504 ? 'busy' : 'down';
      if (response.status === 429) resting.set(host, Date.now() + REST);
      if (response.status < 500) break;
    } catch {
      if (signal?.aborted) throw new RoadError('stopped');
      trouble = late ? 'slow' : globalThis.navigator?.onLine === false ? 'offline' : 'down';
      if (trouble === 'offline') break;
    } finally {
      clearTimeout(clock);
      signal?.removeEventListener('abort', stop);
    }
  }
  throw new RoadError(trouble);
}

export async function fetchJson(url: string, options?: FetchOptions): Promise<unknown> {
  const bytes = await fetchBytes(url, options);
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new RoadError('down');
  }
}

/** Lets one caller walk away from shared work without stopping it for everyone else. */
export function unlessStopped<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const stop = () => reject(new RoadError('stopped'));
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

/** Gives a whole job one time limit, however many requests it takes. Past it, the job is stopped and counts as slow. */
export async function timeLimit<T>(ms: number, signal: AbortSignal | undefined, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const stopper = new AbortController();
  const stop = () => stopper.abort();
  if (signal?.aborted) stop();
  let late = false;
  const clock = setTimeout(() => {
    late = true;
    stop();
  }, ms);
  signal?.addEventListener('abort', stop, { once: true });
  try {
    return await work(stopper.signal);
  } catch (error) {
    throw late && wasStopped(error) ? new RoadError('slow') : error;
  } finally {
    clearTimeout(clock);
    signal?.removeEventListener('abort', stop);
  }
}

/** Asks one server, and a second one too if the first fails or keeps quiet. The first good answer wins. */
export async function eitherOf<T>(first: () => Promise<T>, second: () => Promise<T>, patience: number): Promise<T> {
  let answered = false;
  const main = first().then((value) => {
    answered = true;
    return value;
  });
  const spare = Promise.race([pause(patience), main.then(() => {}, () => {})]).then(() => (answered ? main : second()));
  try {
    return await Promise.any([main, spare]);
  } catch (error) {
    // The first server's trouble says more than the spare's.
    throw (error as AggregateError).errors[0];
  }
}
