/**
 * The cars people can look up, read from list.bin the first time somebody types. After gzip it is text:
 * "=Make", then a line for each name with its place in the order of suggestions, and for each run of
 * years that car's shape, first year, years more, and its size in centimetres and tens of kilograms.
 */
import type { BodyShape } from '.';
import url from './list.bin?url';

/** One car as sold over some years, with sizes as the data has them. */
export interface Run {
  from: number;
  to: number;
  shape: BodyShape;
  electric: boolean;
  length: number;
  width: number;
  tall: number;
  wheelbase: number;
  mass: number;
  /** Percent on the front wheels, 0 when unknown. */
  front: number;
}
export interface Listed { make: string; name: string; rank: number; runs: Run[] }

const SHAPES: BodyShape[] = ['hatch', 'sedan', 'suv', 'pickup', 'van'];
let list: Promise<Listed[]> | undefined;

export function loadList(): Promise<Listed[]> {
  return (list ??= read().catch((problem) => {
    // Let the next search try again.
    list = undefined;
    throw problem;
  }));
}

async function read() {
  const answer = await fetch(url);
  if (!answer.ok || !answer.body) throw new Error(`Could not load the list of cars (${answer.status})`);
  return parse(await new Response(answer.body.pipeThrough(new DecompressionStream('gzip'))).text());
}

export function parse(text: string): Listed[] {
  const cars: Listed[] = [];
  let make = '';
  for (const line of text.split('\n')) {
    if (line.startsWith('=')) {
      make = line.slice(1);
      continue;
    }
    const [name, rank, ...runs] = line.split('|');
    cars.push({
      make, name, rank: Number(rank),
      runs: runs.map((run) => {
        const [kind, from, more, length, width, tall, wheelbase, mass, front] = run.split(' ').map(Number);
        return {
          from: 2000 + from, to: 2000 + from + more, shape: SHAPES[kind % SHAPES.length], electric: kind >= SHAPES.length,
          length, width, tall, wheelbase, mass: mass * 10, front,
        };
      }),
    });
  }
  return cars;
}
