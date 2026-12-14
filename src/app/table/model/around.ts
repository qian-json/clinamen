/** What really stands around the curve, turned with it, and how much of a town that makes it. */
import { toBoard, type Cut, type Turned } from './cut';
import type { Footprint } from './homes';
import { lengths, tidyStreets, type Point, type SideStreet, type Street } from './streets';

/** What the map knows, in the metres of the road that was given. */
export interface Around {
  streets: readonly Street[];
  buildings: readonly Footprint[];
  /** How much of the land is woods, 0 to 1. */
  woods: number;
}

/** A building on the board. `real` is where it was before everything was turned: its looks go by that. */
export interface Standing extends Footprint {
  real: readonly Point[];
}
export interface Tidy {
  streets: SideStreet[];
  buildings: readonly Standing[];
  woods: number;
  /** How much of the land is town, 0 to 1. */
  town: number;
}

export function tidy(cut: Cut & Turned, around: Around | null): Tidy {
  if (!around) return { streets: [], buildings: [], woods: 0.35, town: 0 };
  const turned = (list: readonly Point[]) => list.map(({ x, y }) => toBoard(cut, x, y));
  const streets = tidyStreets(cut.road, around.streets.map(({ line, width }) => ({ line: turned(line), width })));
  const buildings = around.buildings.map(({ corners, area }) => ({ corners: turned(corners), area, real: corners }));
  return { streets, buildings, woods: around.woods, town: townOf(streets, buildings.length, { x: 0, y: 0 }) };
}

/** Metres of street in the middle of things for it to be a town through and through. */
const TOWN = 2600;
const NEAR = 230;
/** This many buildings make one too. */
const HOMES = 60;

/** How much of a town it is around the start of a curve, from 0 to 1. */
export function townOf(streets: readonly SideStreet[], buildings: number, at: Point): number {
  const central = streets.reduce((sum, { line }) => sum + (lengths(line.filter(({ x, y }) => Math.hypot(x - at.x, y - at.y) < NEAR)).at(-1) ?? 0), 0);
  return Math.min(1, Math.max(central / TOWN, buildings / HOMES));
}
