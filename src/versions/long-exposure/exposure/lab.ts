/** The darkroom staff: a few workers that develop photographs, the newest wish first. */
import type { LastChance } from '../../../core/sim';
import { rowSize, timingFor } from './develop';
import { driveOf } from './facts';
import type { Answer, Ask } from './exposure.worker';
import type { Exposure, Fans, Grid, Scene } from './types';

export interface Lab {
  /** One photograph. Null when a newer one was asked for meanwhile. `spare` ones wait until nobody else needs the workers. */
  develop(scene: Scene, options: { rough?: boolean; spare?: boolean }): Promise<Exposure | null>;
  /** Forget the spare ones still waiting. */
  clearSpares(): void;
}

interface Job {
  ask: Ask;
  spare: boolean;
  wanted(): boolean;
  done(answer: Answer | null): void;
}

export function openLab(grid: Grid, hands = Math.min(3, Math.max(1, (navigator.hardwareConcurrency ?? 4) - 2))): Lab {
  const idle = Array.from({ length: hands }, () => new Worker(new URL('./exposure.worker.ts', import.meta.url), { type: 'module' }));
  const queue: Job[] = [];
  let newest = 0, batch = 0;

  function next(): void {
    while (idle.length && queue.length) {
      const first = queue.findIndex((job) => !job.spare);
      const [job] = queue.splice(Math.max(0, first), 1);
      if (!job.wanted()) {
        job.done(null);
        continue;
      }
      const worker = idle.pop()!;
      worker.onmessage = ({ data }: MessageEvent<Answer>) => {
        idle.push(worker);
        job.done(data);
        next();
      };
      worker.postMessage(job.ask);
    }
  }
  const run = <A extends Answer>(ask: Ask, spare: boolean, wanted: () => boolean): Promise<A | null> =>
    new Promise((done) => {
      queue.push({ ask, spare, wanted, done: done as Job['done'] });
      next();
    });

  return {
    async develop(scene, { rough = false, spare = false }) {
      const mine = spare ? batch : ++newest;
      const wanted = () => (spare ? mine === batch : mine === newest);
      const drive = driveOf(scene);
      const chance = await run<LastChance>({ kind: 'chance', scene, drive, rough }, spare, wanted);
      if (!chance || !wanted()) return null;
      const story = { drive, chance }, timing = timingFor(scene, story, grid);
      // A spare one stays with one worker, so the others can take the next.
      const pieces = spare ? 1 : hands, size = rowSize(grid) * grid.tries;
      const fans: Fans = { lines: new Float32Array(size * grid.moments), ordinary: new Uint8Array(grid.moments), perfect: new Uint8Array(grid.moments) };
      const parts = await Promise.all(Array.from({ length: pieces }, async (_, i) => {
        const first = Math.round((grid.moments * i) / pieces), last = Math.round((grid.moments * (i + 1)) / pieces);
        const part = await run<Fans>({ kind: 'fans', scene, story, timing, grid, first, last }, spare, wanted);
        if (!part) return false;
        fans.lines.set(part.lines, first * size);
        fans.ordinary.set(part.ordinary, first);
        fans.perfect.set(part.perfect, first);
        return true;
      }));
      if (!parts.every(Boolean) || !wanted()) return null;
      return { ...scene, ...story, ...fans, grid, timing, rough };
    },
    clearSpares() {
      batch++;
      for (let i = queue.length - 1; i >= 0; i--) if (queue[i].spare) queue.splice(i, 1)[0].done(null);
    },
  };
}
