import { lastChance, ROUGH } from '../../../core/sim';
import type { Drive, LastChance } from '../../../core/sim';
import { drawFans } from './develop';
import type { Fans, Grid, Scene, Story, Timing } from './types';

export type Ask =
  | { kind: 'chance'; scene: Scene; drive: Drive; rough: boolean }
  | { kind: 'fans'; scene: Scene; story: Story; timing: Timing; grid: Grid; first: number; last: number };
export type Answer = LastChance | Fans;

addEventListener('message', ({ data }: MessageEvent<Ask>) => {
  if (data.kind === 'chance') {
    const { road, setup } = data.scene;
    postMessage(lastChance(road, data.drive, setup, data.rough ? ROUGH : undefined));
    return;
  }
  const made = drawFans(data.scene, data.story, data.timing, data.grid, data.first, data.last);
  postMessage(made, [made.lines.buffer, made.ordinary.buffer, made.perfect.buffer]);
});
