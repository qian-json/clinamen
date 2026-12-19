import { afterEach, describe, expect, it, vi } from 'vitest';
import { hopeless } from '../src/core/sim/bound';
import { createSim, type Sim } from '../src/core/sim/client';
import { startState } from '../src/core/sim/drive';
import { driveWith, ordinaryDriver } from '../src/core/sim/driver';
import { makeCurve } from '../src/core/sim/road';
import { lastChance } from '../src/core/sim/search';
import { serve, type Port } from '../src/core/sim/serve';
import { ignoring, slowDown } from '../src/core/sim/slowDown';
import { gripOn } from '../src/core/sim/surfaces';
import type { Setup } from '../src/core/sim/types';
import { STARTERS } from '../src/core/cars';

// Slow is fine when the machine is busy. Wrong is not.
vi.setConfig({ testTimeout: 300_000 });

const road = makeCurve({ radius: 80, angleDeg: 90, lead: 40, left: true });
const setup = { speed: 12.96, grip: 0.12 };

/** The real worker code at the other end of a real message channel, just in the same thread. */
const open: MessageChannel[] = [];
const start = () => {
  const channel = new MessageChannel();
  open.push(channel);
  serve(channel.port2 as unknown as Port);
  return channel.port1 as unknown as Port;
};

let sim: Sim;
afterEach(() => {
  sim.dispose();
  for (const { port1, port2 } of open.splice(0)) {
    port1.close();
    port2.close();
  }
});

const drive = driveWith(road, startState(road, setup), setup, ordinaryDriver);
const snow: Setup = { speed: 20, grip: 0.28, surface: 'snow', car: STARTERS[2].spec };

describe('the worker client', () => {
  it('answers the same as calling the engine directly', async () => {
    sim = createSim(start);
    expect(await sim.slowDown(road, snow)).toEqual(slowDown(road, snow));
    expect(await sim.hopeless(road, drive, setup)).toEqual(hopeless(road, drive, setup));
    expect(await sim.lastChance(road, drive, setup)).toEqual(lastChance(road, drive, setup));
  });

  it('drops old questions and always answers the newest', async () => {
    sim = createSim(start);
    const chances = await Promise.all([1, 2, 3, 4].map(() => sim.lastChance(road, drive, setup)));
    expect(chances.slice(0, 3)).toEqual([null, null, null]);
    expect(chances[3]!.t).toBeGreaterThan(1);
    const signs = await Promise.all([18, 19, 20].map((speed) => sim.slowDown(road, { ...snow, speed })));
    expect(signs.slice(0, 2)).toEqual([null, null]);
    expect(signs[2]!.kind).toBe('slow');
  });

  it('remembers only a few roads but can always go back to an old one', async () => {
    sim = createSim(start);
    const roads = Array.from({ length: 14 }, (_, i) => makeCurve({ radius: 50 + i, angleDeg: 60, lead: 40, left: true }));
    for (const each of roads) expect(await sim.slowDown(each, snow)).not.toBeNull();
    expect(await sim.slowDown(roads[0], snow)).not.toBeNull();
  });

  it('answers on the page when the worker fails, never starts or never says a word', async () => {
    const silent = { onmessage: null, postMessage: () => {}, terminate: vi.fn() };
    const broken = { onmessage: null, onerror: () => {}, postMessage: () => setTimeout(() => broken.onerror()) };
    const refused = () => {
      throw new Error('Workers are not allowed here.');
    };
    for (const worker of [() => silent, () => broken, refused]) {
      const opened = vi.fn(worker);
      sim = createSim(opened, 40);
      const [sign, over] = await Promise.all([sim.slowDown(road, snow), sim.hopeless(road, drive, setup)]);
      expect(sign).toEqual(slowDown(road, snow));
      expect(over).toEqual(hopeless(road, drive, setup));
      // From then on it doesn't wait for a worker again.
      expect(await sim.slowDown(road, snow)).not.toBeNull();
      expect(opened).toHaveBeenCalledTimes(1);
      sim.dispose();
    }
    expect(silent.terminate).toHaveBeenCalled();
  });

  it('gives a slow worker its time once it has said hello', async () => {
    const worker = { onmessage: null as ((event: MessageEvent) => void) | null, postMessage: vi.fn(), terminate: vi.fn() };
    sim = createSim(() => worker, 30);
    const asked = sim.slowDown(road, snow);
    worker.onmessage!({ data: { hello: true } } as MessageEvent);
    await new Promise((next) => setTimeout(next, 120));
    expect(worker.terminate).not.toHaveBeenCalled();
    sim.dispose();
    expect(await asked).toBeNull();
  });

  it('gives a long search its own worker, and says how several surfaces end in one go', async () => {
    const opened = vi.fn(start);
    sim = createSim(opened);
    const surfaces = (['dry', 'rain', 'snow', 'ice'] as const).map((surface): Setup => ({ speed: 18, grip: gripOn(surface, 'allSeason'), surface }));
    const [search, ends] = await Promise.all([sim.lastChance(road, drive, setup), sim.ignoring(road, surfaces)]);
    expect(search!.t).toBeGreaterThan(1);
    expect(ends).toEqual(surfaces.map((each) => ignoring(road, each)));
    expect(ends![0]).toBe('round');
    expect(ends![3]).toBe('crash');
    expect(opened).toHaveBeenCalledTimes(2);
  });

  it('passes errors on, and lets go of everything on dispose', async () => {
    sim = createSim(start);
    await expect(sim.slowDown({} as never, setup)).rejects.toThrow();
    const waiting = sim.slowDown(road, setup);
    sim.dispose();
    expect(await waiting).toBeNull();
  });
});
