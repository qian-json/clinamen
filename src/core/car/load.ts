/** Fetches the two shape files. Every car on the page shares them. */
import { unpack, type Shapes } from './unpack';
import high from './shape-high.bin?url';
import low from './shape-low.bin?url';

const files = { high, low }, loading: Partial<Record<keyof typeof files, Promise<Shapes>>> = {};

export function loadShapes(level: keyof typeof files): Promise<Shapes> {
  return (loading[level] ??= get(files[level]).catch((problem) => {
    // Let the next car try again.
    delete loading[level];
    throw problem;
  }));
}

async function get(url: string) {
  const answer = await fetch(url);
  if (!answer.ok || !answer.body) throw new Error(`Could not load the car's shape (${answer.status})`);
  return unpack(answer.body);
}
