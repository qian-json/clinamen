/** Every bundled road, in four windows, at three grips, from both sides: no two pieces of text may touch. */
import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { builtInCurves } from '../../../core/road';
import { lastChance, ROUGH, type Setup } from '../../../core/sim';
import { drawFans, timingFor } from '../exposure/develop';
import { driveOf } from '../exposure/facts';
import type { Exposure, Grid } from '../exposure/types';
import { touch, type Box, type Put } from '../page/arrange';
import type { Page, TagName } from '../page/page';
import { aim } from '../picture/eye';
import type { Frame } from '../picture/fit';
import type { Slide, Studio } from '../picture/studio';
import { hangTags } from './labels';
import { FIRST, livelySpeed, madeUp, realPlace, sceneOf, type Place } from './place';
import { makeShow } from './show';
import type { Visit } from './types';

const GRID: Grid = { moments: 16, tries: 10, points: 24 };
const GRIPS = [0.08, 0.12, 0.2], SIZES = [[1440, 900], [1280, 720], [390, 844], [844, 390]] as const;

function photograph(place: Place, setup: Setup): Exposure {
  const scene = sceneOf(place, setup), drive = driveOf(scene), chance = lastChance(scene.road, drive, setup, ROUGH), timing = timingFor(scene, { drive, chance }, GRID);
  return { ...scene, drive, chance, timing, grid: GRID, rough: true, ...drawFans(scene, { drive, chance }, timing, GRID, 0, GRID.moments) };
}

/** Roughly what the page measures in a window of this size: three lines of headline, the sentence under it, the buttons, the menu and the strips. */
function layout(width: number, height: number): { words(left: boolean): Box[]; frame(left: boolean): Frame; rest: Box[] } {
  const tall = width < height, low = height < 460, edge = Math.max(20, Math.min(44, width * 0.028)), box = (left: number, top: number, wide: number, high: number): Box => ({ left, top, right: left + wide, bottom: top + high });
  const big = low ? 28 : tall ? Math.max(33, width * 0.1) : Math.max(38, Math.min(70, width * 0.045)), top = tall ? 64 : low ? 22 : edge * 2.6, column = Math.min(496, width * 0.44);
  const strips = tall ? box(edge, height - 162, width - edge * 2, 70) : box(width - edge - 668, height - edge - 49, 668, 49), from = (left: boolean): number => (tall || left ? edge : width - edge - column);
  const words = (left: boolean): Box[] => {
    const x = from(left), under = top + big * 3.06;
    return [box(x, top, Math.min(big * 6.6, width - 2 * edge), big * 3.06), box(x, under + 12, Math.min(tall ? width - 2 * edge : 432, column + (tall ? 400 : 0)), 74), ...(tall ? [box(edge, height - 76, width - 2 * edge, 52)] : [box(x, under + 108, 270, 52)])];
  };
  return {
    words, rest: [strips, box(width - edge - (tall ? 190 : 390), 18, tall ? 190 : 390, 40)],
    frame: (left) => ({
      room: { left: width * 0.03, right: width * 0.94, top: 88, bottom: strips.top - 40 },
      blocks: [tall ? box(0, 0, width, top + big * 3.06 + 100) : left ? box(0, 0, edge + 460, words(left)[2].bottom + 26) : box(width - edge - column - 26, 0, width, words(left)[2].bottom + 26)],
    }),
  };
}

/** The real labels on a page that only writes down where they went. */
function hung(exposure: Exposure, width: number, height: number, turn: number): { put: Map<TagName, Box>; words: Box[] } {
  const { words, frame, rest } = layout(width, height), camera = new PerspectiveCamera(), spot = new Vector3(), put = new Map<TagName, Box>();
  const studio = {
    width, height, view: { at: new Vector3(), turn: 0, tilt: 0.3, far: 60, wide: 40, aside: 0, above: 0 }, dials: { climb: 7, lift: 0 }, redraw() {}, show() {},
    toPage(x: number, y: number, high: number, out: { x: number; y: number; w: number }) {
      spot.set(x, high, -y).applyMatrix4(camera.matrixWorldInverse);
      out.w = -spot.z;
      spot.applyMatrix4(camera.projectionMatrix);
      out.x = (spot.x * 0.5 + 0.5) * width;
      out.y = (0.5 - spot.y * 0.5) * height;
    },
  } as unknown as Studio;
  const show = makeShow(studio, () => true, frame), slide = { exposure } as Slide;
  show.cutTo(slide);
  show.turned.turn = turn;
  Object.assign(show.knobs, { lift: 1, band: 1, t: show.edge });
  for (let i = 0; i < 3; i++) show.apply(0.1, true);
  aim(camera, studio.view, width, height);
  const all = [...words(show.wordsLeft), ...rest];
  const tag = (name: TagName) => ({ hang: (_: string, { box }: Put) => void put.set(name, box), place() {}, hide() {}, element: {} as HTMLElement });
  const tags = Object.fromEntries((['car', 'guess', 'friend', 'person', 'last', 'skill', 'late', 'yours', 'start', 'ask'] as const).map((name) => [name, tag(name)])) as unknown as Page['tags'];
  const page = { tags, taken: () => all, widthOf: (text: string) => text.length * 7.6 } as unknown as Page;
  hangTags(studio, page, show).hang({ mode: 'look', guess: 20, friend: null, drove: null } as unknown as Visit, true);
  return { put, words: all };
}

const places: [string, number, (setup: Setup) => Place][] = [
  ['the made-up road', FIRST.speed, (setup) => madeUp(FIRST.radius, setup)],
  ...builtInCurves.map((curve): [string, number, (setup: Setup) => Place] => [curve.name, livelySpeed(curve.radius, FIRST.grip), (setup) => realPlace(curve, setup)]),
];

describe('names in the picture', () => {
  it.each(places)('keep off each other and off the words on %s', (_, speed, placeAt) => {
    for (const grip of GRIPS) {
      const exposure = photograph(placeAt({ speed, grip }), { speed, grip });
      if (exposure.chance.leavesAt === null || exposure.chance.t === null) continue;
      for (const [width, height] of SIZES) {
        for (const turn of [0, 1.3, Math.PI]) {
          const { put, words } = hung(exposure, width, height, turn), boxes = [...put.entries()], where = `grip ${grip}, ${width} by ${height}, turned ${turn.toFixed(1)}`;
          expect(put.has('last'), `the last line has a name: ${where}`).toBe(true);
          boxes.forEach(([name, box], i) => {
            for (const other of words) expect(touch(box, other), `${name} on the page: ${where}`).toBe(false);
            for (const [another, other] of boxes.slice(i + 1)) expect(touch(box, other), `${name} on ${another}: ${where}`).toBe(false);
          });
        }
      }
    }
  }, 20000);
});
