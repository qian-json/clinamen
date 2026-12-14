/**
 * What one car is made of, as plain numbers and outlines. Everything else in this folder turns one of
 * these into a model, so a new car is a new file in designs/ and nothing more.
 *
 * Metres. x forward, y left, z up, origin on the ground under the centre of mass. Outlines on the nose
 * and the tail are drawn as if the surface were unrolled: t is the distance walked round from the
 * middle of the car, z the height.
 */
import type { BodyShape } from '../../cars';
import type { Swatch } from '../swatches';
import type { Halo } from '../types';
import type { P2 } from './curves';
import type { Flat } from './draw';
import type { Box, Field } from './mesh';
import type { Model } from './model';
import type { Part } from './part';

/** A curve drawn on the body as a thin gap, and the part of the body it is drawn on. */
export interface Line { g: Field; on: (x: number, y: number, z: number) => boolean; /** Half its width, if it is not a usual door gap. */ half?: number }
/** Parabolas as seen from above: how far the edge sits back, for the square and the fourth power of the distance from the middle. */
type Bow = [square: number, fourth: number];

export interface Seat { x: number; y: number; z: number; /** Half width, and height of the back. */ half: number; top: number; /** How far from the middle the headrests are. */ head: number[] }

export interface WheelStyle {
  spokes: number;
  /** Half width of a spoke, and how far apart its two halves are near the hub and at the rim. None for a plain spoke. */
  half: number;
  split?: [number, number];
  /** Size of the rim against the tyre. 1 is 0.7 of the tyre's radius. */
  rim: number;
  /** Width of the tyre against the usual 0.23 m. */
  wide: number;
  nuts: number;
}

export interface Design {
  name: BodyShape;
  /** The box the left half is cut out of. */
  box: Box;

  /** Front and rear axle, tyre radius, radius of the wheel openings, half the distance between left and right wheels. */
  axles: [front: number, rear: number];
  tyre: number;
  arch: number;
  track: number;
  wheel: WheelStyle;

  /** Side view: the body up to the windows, and the cabin on top of it. `tall` is the height of the roof. */
  lower: P2[];
  upper: P2[];
  tall: number;
  /** Furthest forward and furthest back, where unrolling starts. */
  nose: number;
  tail: number;

  /** Half width along the car, then how far the side tucks in with height, over the wheels and over the doors. */
  plan: P2[];
  overWheels: P2[];
  overDoors: P2[];
  /** Where the doors' section fades in and out again, back to front. */
  doorZone: [number, number, number, number];
  /** Swelling over the rear and front wheels: how much, at what height, how tall, how long. */
  haunch: [rear: [number, number, number, number], front: [number, number, number, number]];
  /** Half width of the cabin with height, and how it narrows along the car. */
  cabin: P2[];
  cabinPlan: P2[];
  /** Sharpness of the cabin's top edges, and of the fold where it meets the body. */
  cabinEdge: number;
  fold: number;
  bow: { screen: number; back: number; nose: Bow; tail: Bow; /** How much the bonnet and roof curve across the car. */ bonnet: Bow; roof: number };
  /** Where bows change from the tail's to the nose's, for the body and for the cabin. */
  middle: { body: P2; cabin: P2 };
  /** Where the corners round off as seen from above, front and back, how round, and the heights between which they get sharper again. */
  corners: { front: P2; back: P2; edge: number; round: number; sharper: P2 };
  /** Anything else taken out of the body: how deep at each spot. */
  carve?: Field;

  /** Side windows between a roof line and a belt line, split by pillars. Each pillar: x at height `at`, lean, half widths behind and ahead. */
  glass: { top: P2[]; belt: P2[]; at: number; pillars: { x: number; lean: number; back: number; ahead: number; round: [number, number] }[]; /** Where the glass ends at the front, and at the back if not where the two lines meet. */ front: number; back?: number };
  /** Windscreen: half width of the pillars, then front and back edge on the middle line. The frame's edges follow, then the round of its corners. */
  screen: { pillar: number; low: number; high: number; round: number; frame: [number, number, number, number] };
  /** Either an outline seen from behind, or the same numbers as the windscreen. `from` is where it starts, as x. */
  rearWindow: { outline: P2[]; soft: number; from: number } | { pillar: number; low: number; high: number; round: number; frame: [number, number, number, number] };
  roofGlass?: { x: number; long: number; wide: number };

  head: { outline: P2[]; soft: number; /** Round lenses: distance round the nose, height, size. */ lenses: [number, number, number][]; day: (lamp: Flat) => Flat; turn: (lamp: Flat) => Flat };
  rear: {
    outline: P2[]; soft: number;
    tail: (lamp: Flat) => Flat;
    /** The same from far away. */
    far: (lamp: Flat) => Flat;
    brake: Flat; turn: Flat; reverse: Flat;
    /** How far ahead of the tail any of this can reach, if less than usual. */
    reach?: number;
  };
  /** The third brake lamp: x and z of its middle, half width. */
  highLamp: [number, number, number];
  halos: Halo[];

  grille?: { outline: P2[]; soft: number; bars: Flat; bar: Swatch; edge: Swatch };
  intake?: { outline: P2[]; soft: number; bars: Flat };
  /** Hollows in the corners of the front bumper, how deep, and between which distances round the nose they fade out. */
  vent?: { g: Flat; deep: number; fade: P2; dark: boolean };
  /** Pieces in another material, drawn on the nose, the tail or the side, or anywhere as a solid. `fine` is how small their details are. Those marked `far` also show on the simple car. */
  patches: ({ kind: Swatch; depth: number; far?: boolean; fine?: number } & ({ view: 'nose' | 'tail' | 'side'; g: Flat } | { view: 'any'; g: Field }))[];
  /** Dark trim: its top edge along the car, and how far it reaches round the wheel openings. */
  trim: { top: P2[]; arch: number };
  /** Below this you only see the dark floor. */
  floor: number;

  /** Bonnet edge from the middle of the nose to the windscreen (y, then x before the nose is bowed), how it closes, and the lowest place it shows. */
  bonnet: { line: P2[]; close: P2[]; low: number };
  /** Door edges as x at each height, height of their bottom. */
  doors: { front: P2[]; middle: P2[]; rear: P2[]; foot: number };
  /** Where the bumpers meet the wings, as x at each height, and how high that goes. */
  bumpers: { front: P2[]; frontTop: number; rear: P2[]; rearTop: number };
  /** The boot or tailgate: y, and the distance walked up the tail and forward over the lid. How it closes, the lowest x it can reach, its highest z. */
  gate: { line: P2[]; close: P2[]; ahead: number; top: number; /** Where the lid begins, if it folds forward. */ lid?: number };
  fuelDoor: P2;
  lines?: Line[];

  plates: { front: number; rear: number; hollow: number };
  handles: { x: number[]; z: number; dish: number };
  mirror: { at: [number, number, number]; size: number; tall: number };
  /** Roof rails: from and to, as x, and the height of the roof's edge. */
  rails?: [number, number, number];
  wipers: { /** Widest y. */ wide: number; rear?: P2 };
  aerial: number;
  /** Anything else bolted on: left half, or one of a kind. */
  extras?: (model: Model, fine: boolean) => Promise<{ half?: Part; whole?: Part }>;

  /** Inside. The driver's things, moved from where they are in the suv. Seats, top of the floor, where the light lining starts, front wall. */
  inside: { driver: [number, number]; seats: Seat[]; floor: number; lining: number; front: number; /** Back wall, if the cabin ends before the car does. */ back?: number };
}
