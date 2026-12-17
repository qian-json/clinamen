import { Group, Mesh, type ShaderMaterial, Vector3 } from 'three';
import type { CarSize } from '../carSize';
import { melts, type Ground } from '../ground/heights';
import { edgeAt, pointAt, roadHeight, slideRoom, type Path } from '../ground/path';
import { finish, overdue, type Work } from '../pieces';
import { random } from '../random';
import type { Shade } from '../shade';
import type { Shadows } from '../shadows';
import { addHouse } from './house';
import { postsInSteps, type Posts } from './posts';
import { Solid, solidMaterial, solidShadow, type Finish } from './solid';
import { makeWires, wireMaterial } from './wires';

/** What everything beside the road wears. Made once, so another road doesn't have to build its shaders again. */
export interface Wardrobe {
  solid: ShaderMaterial;
  shadow: ShaderMaterial;
  posts: ShaderMaterial;
  wires: ShaderMaterial;
}
export const makeWardrobe = (shade: Shade): Wardrobe =>
  ({ solid: solidMaterial(shade), shadow: solidShadow(shade), posts: solidMaterial(shade, true), wires: wireMaterial(shade) });

export interface RoadsideOptions {
  posts: boolean;
  rail: boolean;
  poles: boolean;
  house: boolean;
  /** True where a side street comes in, so no marker post stands in its mouth and the rail has a gap there. */
  mouths?: (x: number, y: number) => boolean;
}

export interface Roadside {
  object: Group;
  posts: Posts | null;
  /** The house's windows, for the light they throw. Far below the ground when there's no house. */
  home: Vector3;
  /** Places trees must leave alone. */
  clearings: { x: number; y: number; r: number }[];
  dispose(): void;
}

/** Galvanised steel goes dull and pale grey outdoors: a little sky in it, not a mirror of it. */
const STEEL: Finish = { color: '#a3aaae', metal: 0.5 };
/** The rail's posts: weathered wood, as on most country roads. Steel ones took the blue of the sky in the shade. */
const RAIL_POST: Finish = { color: '#66574a' };
const TIMBER: Finish = { color: '#4a3d33' };

/** Metres past the edge of the road. Farther out where cars slide off. */
const POLE_PAST = 10.5;
/** Farthest the rail stands from the road where the land falls away, in metres past its edge. */
const BRINK = 10.5;

export const makeRoadside = (ground: Ground, wear: Wardrobe, shadows: Shadows, car: CarSize, seed: number, want: RoadsideOptions): Roadside =>
  finish(roadsideInSteps(ground, wear, shadows, car, seed, want));

/** The same, a piece at a time. */
export function* roadsideInSteps(ground: Ground, wear: Wardrobe, shadows: Shadows, car: CarSize, seed: number, want: RoadsideOptions): Work<Roadside> {
  const solid = new Solid();
  const { path } = ground;
  const object = new Group();
  const clearings: Roadside['clearings'] = [];
  const spot = { x: 0, y: 0, psi: 0 };
  const outside = path.curve.left ? -1 : 1;

  const beside = (s: number, side: number, past: number) => {
    const n = edgeAt(path, s, side) + side * past;
    pointAt(path, s, n, spot);
    return { x: spot.x, y: spot.y, turn: spot.psi, h: ground.on(s, n, spot.x, spot.y, 1), sinks: melts(ground, s, n, spot.x, spot.y) };
  };
  /** False where another stretch of road runs through this spot. */
  const free = (s: number, x: number, y: number, room: number) => {
    const near = ground.locate(x, y);
    return near.dist > room || Math.abs(near.s - s) < 30;
  };
  const mouth = want.mouths ?? (() => false);

  const posts = want.posts ? yield* postsInSteps(wear.posts, path, beside, (s, x, y, room) => free(s, x, y, room) && !mouth(x, y) && ground.town(s, ground.locate(x, y).n) < 0.5, car) : null;
  if (posts) object.add(posts.mesh);
  yield;
  if (want.rail) yield* addRails(solid, ground, beside, free, mouth);
  yield;
  if (want.poles) {
    const tops = yield* addPoles(solid, path, beside, free, -outside, seed);
    for (const p of tops) clearings.push({ x: p.x, y: p.y, r: 6 });
    const wires = makeWires(wear.wires, tops);
    if (wires) object.add(wires);
  }
  const windows = new Vector3(0, -1000, 0);
  yield;
  if (want.house) {
    const home = findHome(ground);
    if (home) {
      addHouse(solid, home);
      windows.set(home.x + Math.cos(home.turn) * 6, home.h + 1.9, -(home.y + Math.sin(home.turn) * 6));
      clearings.push({ x: home.x, y: home.y, r: 17 });
      // A gap through the woods, so you can see the light from the road.
      for (let t = 0; t < 1; t += 0.06) {
        clearings.push({ x: home.from.x + (home.x - home.from.x) * t, y: home.from.y + (home.y - home.from.y) * t, r: 7 + t * 7 });
      }
    }
  }

  yield;
  const geometry = solid.build();
  const mesh = new Mesh(geometry, wear.solid);
  mesh.frustumCulled = false;
  if (geometry.index!.count) {
    object.add(mesh);
    shadows.cast(mesh, wear.shadow);
  }
  return {
    object,
    posts,
    home: windows,
    clearings,
    dispose() {
      shadows.forget(mesh);
      object.traverse((o) => o instanceof Mesh && o.geometry.dispose());
    },
  };
}

export type Beside = (s: number, side: number, past: number) => { x: number; y: number; h: number; turn: number; sinks: number };
export type Free = (s: number, x: number, y: number, room: number) => boolean;

/** Steel beam on posts around the outside of every real bend, its ends sunk in the ground. */
function* addRails(solid: Solid, ground: Ground, beside: Beside, free: Free, mouth: (x: number, y: number) => boolean): Work {
  const { path } = ground;
  const beam = [[0.02, 0.4], [-0.035, 0.435], [-0.045, 0.48], [0.03, 0.535], [0.03, 0.575], [-0.045, 0.63], [-0.035, 0.675], [0.02, 0.71]];
  const pieces: { side: number; line: ReturnType<Beside>[] }[] = [];
  for (let { side, reach, ...bend } of path.bends) {
    // On real land it stands where the level strip ends and the drop begins, and where there's a rock face instead it isn't needed.
    if (ground.real) reach = Math.min(reach, BRINK);
    const walled = (s: number) => ground.real && beside(s, side, reach + 5).h - roadHeight(path, s) > 2.2;
    const lines: ReturnType<Beside>[][] = [[]];
    for (let s = bend.from - 14; s <= bend.to + 12; s += 1) {
      if (overdue()) yield;
      const p = beside(s, side, reach);
      if (!free(s, p.x, p.y, reach + 3.5)) break;
      if (mouth(p.x, p.y) || walled(s)) lines.push([]);
      else lines[lines.length - 1].push(p);
    }
    pieces.push(...lines.map((line) => ({ side, line })));
  }
  for (const { side, line } of pieces) {
    if (line.length < 24) continue;
    if (overdue()) yield;
    line.forEach((p, i) => void (p.h -= 0.9 * Math.max(0, 1 - Math.min(i, line.length - 1 - i) / 7) ** 2));
    solid.sweep(line, beam.map(([n, h]) => [n * -side, h]), STEEL);
    // Snow along the top, which melts down into the beam.
    solid.sweep(line, [[-0.05, 0.7, 0.02], [-0.045, 0.755, 0.07], [0, 0.785, 0.09], [0.045, 0.75, 0.07], [0.05, 0.7, 0.02]], { color: '#dfe6ee', bare: STEEL.color });
    for (let k = 1; k < line.length; k += 2) {
      const p = line[k];
      solid.at(p.x, p.y, p.h, p.turn, p.sinks);
      solid.box(0, side * 0.1, 0.2, 0.12, 0.14, 1, RAIL_POST);
    }
  }
}

/** Utility poles with a cross-arm. Returns where the wires hang. */
function* addPoles(solid: Solid, path: Path, beside: Beside, free: Free, side: number, seed: number): Work<{ x: number; y: number; h: number; turn: number; run: number }[]> {
  const rnd = random(seed * 13 + 2);
  const tops: { x: number; y: number; h: number; turn: number; run: number }[] = [];
  let run = 0;
  for (let s = -300; s < path.length + 300; s += 44) {
    if (overdue()) yield;
    const p = beside(s, side, Math.max(POLE_PAST, slideRoom(path, s, side) + 2));
    if (!free(s, p.x, p.y, 15)) { run++; continue; }
    const tall = 8.6 + rnd() * 0.5;
    solid.at(p.x, p.y, p.h, p.turn + (rnd() - 0.5) * 0.05);
    solid.post(0, 0, -0.5, tall, 0.15, 0.1, 8, TIMBER);
    solid.box(0, 0, tall - 0.45, 0.1, 2.3, 0.12, TIMBER);
    for (const y of [-1, 0.45, 1]) solid.post(0, y, tall - 0.4, tall - 0.22, 0.045, 0.03, 5, { color: '#6b7f86', snow: 0.4 });
    tops.push({ ...p, h: p.h + tall - 0.22, run });
  }
  return tops;
}

/** Nobody builds a house on a steep slope. */
const level = (ground: Ground, x: number, y: number) =>
  !ground.real || Math.max(Math.abs(ground.at(x + 8, y) - ground.at(x - 8, y)), Math.abs(ground.at(x, y + 8) - ground.at(x, y - 8))) < 3;

/** Straight on where the road turns away: the place a driver coming up to the curve is looking at. */
function findHome(ground: Ground) {
  const { path } = ground, { start, left } = path.curve;
  const from = pointAt(path, start - 25, 0, { x: 0, y: 0, psi: 0 });
  for (const far of [165, 140, 190, 120, 220]) {
    for (const aside of [5, 10, 1, 16, -5]) {
      const a = from.psi - ((aside * Math.PI) / 180) * (left ? 1 : -1);
      const x = from.x + Math.cos(a) * far, y = from.y + Math.sin(a) * far;
      if (ground.locate(x, y).dist < 48 || !level(ground, x, y)) continue;
      return { x, y, h: ground.at(x, y) - 0.15, turn: a + Math.PI + (left ? -0.45 : 0.45), from: { x: from.x, y: from.y } };
    }
  }
  return null;
}
