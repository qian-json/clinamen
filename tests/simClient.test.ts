import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSim, type Sim } from '../src/core/sim/client';
import { startState } from '../src/core/sim/drive';
import { driveWith, ordinaryDriver } from '../src/core/sim/driver';
import { makeCurve } from '../src/core/sim/road';
import { lastChance } from '../src/core/sim/search';
import { serve, type Port } from '../src/core/sim/serve';

// Slow is fine when the machine is busy. Wrong is not.
vi.setConfig({ testTimeout: 60_000 });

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

describe('the worker client', () => {
  it('answers the same as calling the engine directly', async () => {
    sim = createSim(start);
    const drive = await sim.crash(road, setup);
    const direct = driveWith(road, startState(road, setup), setup, ordinaryDriver);
    expect(drive).toEqual(direct);
    const chance = await sim.lastChance(road, drive!, setup);
    expect(chance).toEqual(lastChance(road, direct, setup));
    const fan = await sim.futures(road, startState(road, setup), setup, 30, chance!.ways);
    expect(fan).toHaveLength(30);
    expect((await sim.findWayOut(road, startState(road, setup), setup))!.savable).toBe(true);
    expect(await sim.brakeMap(road, [9, 14], 0.12)).toHaveLength(2);
  });

  it('drops old questions and always answers the newest', async () => {
    sim = createSim(start);
    const drive = driveWith(road, startState(road, setup), setup, ordinaryDriver);
    const asked = [1, 2, 3, 4].map(() => sim.lastChance(road, drive, setup));
    const answers = await Promise.all(asked);
    expect(answers.slice(0, 3)).toEqual([null, null, null]);
    expect(answers[3]!.t).toBeGreaterThan(1);
  });

  it('keeps answering quick questions during a drag', async () => {
    sim = createSim(start);
    const asked = Array.from({ length: 12 }, (_, i) =>
      sim.crash(makeCurve({ radius: 60 + i, angleDeg: 60, lead: 40, left: true }), setup),
    );
    const answers = await Promise.all(asked);
    expect(answers[0]).not.toBeNull();
    expect(answers[11]).not.toBeNull();
    expect(answers.slice(1, 11).every((a) => a === null)).toBe(true);
  });

  it('remembers only a few roads but can always go back to an old one', async () => {
    sim = createSim(start);
    const roads = Array.from({ length: 14 }, (_, i) => makeCurve({ radius: 50 + i, angleDeg: 60, lead: 40, left: true }));
    for (const each of roads) expect(await sim.crash(each, setup)).not.toBeNull();
    expect(await sim.crash(roads[0], setup)).not.toBeNull();
  });

  it('starts a fresh worker after one fails', async () => {
    let opened = 0;
    sim = createSim(() => {
      if (opened++ > 0) return start();
      const broken = { onmessage: null, onerror: () => {}, postMessage: () => setTimeout(() => broken.onerror()) };
      return broken;
    });
    await expect(sim.crash(road, setup)).rejects.toThrow('could not run');
    expect(await sim.crash(road, setup)).not.toBeNull();
    expect(opened).toBe(2);
  });

  it('answers a last chance without waiting for a brake map', async () => {
    let opened = 0;
    sim = createSim(() => (opened++, start()));
    const drive = driveWith(road, startState(road, setup), setup, ordinaryDriver);
    const map = sim.brakeMap(road, [12, 16, 20], 0.12);
    expect((await sim.lastChance(road, drive, setup))!.t).toBeGreaterThan(1);
    expect(await map).toHaveLength(3);
    expect(opened).toBe(2);
  });

  it('passes errors on, and lets go of everything on dispose', async () => {
    sim = createSim(start);
    await expect(sim.crash({} as never, setup)).rejects.toThrow();
    const waiting = sim.crash(road, setup);
    sim.dispose();
    expect(await waiting).toBeNull();
  });
});
