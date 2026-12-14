/** How big each shape is as modelled. */
import type { BodyShape } from '../cars';
import type { Measures } from './types';
import sizes from './shapes/sizes.json';

export const SIZES = sizes as unknown as Record<BodyShape, Measures>;
