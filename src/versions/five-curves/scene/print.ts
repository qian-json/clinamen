import { Scene } from 'three';
import type { Road } from '../../../core/sim';
import { makeBackdrop } from './backdrop';
import { makeFlakes } from './flakes';
import type { Poster } from './inks';
import { makeLand } from './land';
import { makeLine, type Finished } from './line';
import { makeRoad } from './road';
import { makeRoadside } from './roadside';
import type { Shade } from './shade';
import { makeSky, type Frame } from './sky';
import { solidMaterial } from './solid';
import { plantTrees } from './trees';

export interface PrintOptions {
  road: Road;
  grip: number;
  /** Cars keep left here, so the other lane is on the right. */
  mirrored?: boolean;
  /** A one-way road has broken lines instead of a solid middle line. */
  oneWay?: boolean;
}

/** One finished poster: a real road with its own land, light and horizon. Made in steps, so it can be done ahead of time. */
export function* makePrint(poster: Poster, options: PrintOptions, shade: Shade, frame: Frame) {
  const { road, mirrored = false } = options, line = makeLine(road), sea = poster.backdrop === 'lake' || poster.backdrop === 'coast';
  const scene = new Scene();
  const land = yield* makeLand(line, shade, poster.seed, poster.backdrop === 'city' || sea ? 0.45 : 1, sea);
  yield;
  const surface = makeRoad(line, shade, -150, line.length + 220, mirrored);
  yield;
  const solid = solidMaterial(shade), shy = solidMaterial(shade, true);
  const trees = plantTrees(line, land, shy, poster.seed, poster.trees);
  const roadside = makeRoadside(line, solid, mirrored);
  yield;
  const sky = makeSky(poster.colours, frame, shade), backdrop = makeBackdrop(poster, frame, shade);
  const flakes = makeFlakes(shade, poster.colours.snowfall);
  surface.grip = options.grip;
  surface.dashed = !!options.oneWay;

  /** Only upright things throw a shadow. Snow gets its shade from the way it slopes, which keeps that line clean. */
  const solids = [roadside.mesh, ...trees.meshes], flat = [sky.mesh, backdrop.mesh, flakes.mesh, ...land.meshes, surface.mesh];
  scene.add(...flat, ...solids);

  return {
    poster, scene, line, land, surface,
    /** The road's direction shortly before the curve. Light and horizon count from there. */
    heading: line.at(road.curve.start - 30, 0).psi,
    castShadows(renderer: Parameters<Shade['castShadows']>[0]) {
      const middle = line.at(road.curve.start - 40, 0), shown = flat.map((m) => m.visible);
      flat.forEach((m) => (m.visible = false));
      shade.castShadows(renderer, scene, middle.x, -middle.y, 230);
      flat.forEach((m, i) => (m.visible = shown[i]));
    },
    dispose() {
      for (const part of [land, surface, trees, roadside, sky, backdrop, flakes, solid, shy]) part.dispose();
    },
  };
}
export type Print = Finished<typeof makePrint>;
