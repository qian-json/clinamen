/** Everything the rest of the project needs for real roads. Start with README.md in this folder. */
export { builtInCurve, builtInCurves, type BuiltInCurve } from './builtIn';
export { iceLimit, type Curve, type Trap } from './curves';
export { addHeights, HEIGHT_CREDIT } from './elevation';
export type { LatLon, Point } from './geo';
export { RoadError, wasStopped, type Trouble } from './net';
export { cutCurve, pickRoad, type CutOptions, type PickedRoad, type PickOptions, type RoadCurve } from './pick';
export { searchPlace, typeAhead, type Place, type SearchOptions } from './places';
export { CURVE_CREDIT, onMap, toRoad, type RealCurve } from './realCurve';
export { decodeShare, encodeShare, type Shared } from './share';
export { MAP_CREDIT, type RoadKind } from './tiles';
