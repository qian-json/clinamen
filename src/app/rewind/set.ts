/** The film set: the stage, the car, the signs and the paint, and one way to show any moment. */
import { Material, Mesh } from 'three';
import { createCar, type Car } from '../../core/car';
import type { CarState, Road } from '../../core/sim';
import { createStage, type Stage } from '../../core/world';
import { evening } from './looks';
import { makePaint, type Paint } from './paint';
import { makeSigns, type Signs } from './signs';
import { brightenFlakes, softenEdge } from './snow';

export interface FilmSet {
  stage: Stage;
  car: Car;
  paint: Paint;
  signs: Signs;
  show(state: CarState): void;
  /** Builds another road in pieces, with the old one up until it's ready. False when a newer one took its place. */
  change(road: Road): Promise<boolean>;
  /** How bright the headlights are. From high up the car needs more of them to be found. */
  beams: number;
}

/** No power poles: their wires would hang across the words. */
const SCENERY = { poles: false };

/** The first road's materials are never let go. Their compiled shaders serve every later road, and making those again holds the page up. */
function keepShaders({ scene }: Stage): void {
  scene.traverse((part) => {
    if (part instanceof Mesh && part.material instanceof Material) part.material.dispose = () => {};
  });
}

export function buildSet(canvas: HTMLCanvasElement, road: Road): FilmSet {
  const stage = createStage(canvas, evening);
  const car = createCar({ paint: '#8496a6', contactShadow: false, changed: () => stage.redraw() });
  stage.setRoad(road, SCENERY);
  softenEdge(stage);
  brightenFlakes(stage);
  keepShaders(stage);
  stage.addCar(car.object);
  // The air only ever moves with the clock: forwards, backwards, or not at all.
  stage.freeze(true);
  const set: FilmSet = {
    stage, car,
    beams: 1,
    paint: makePaint(stage),
    signs: makeSigns(stage),
    show(state) {
      const brake = state.brake > 0.02 ? 1 : 0;
      car.setPose(state);
      car.setLights({ head: 1, day: 1, tail: 1, brake });
      stage.setCar(state, { head: set.beams, brake, tail: 0.7 });
      stage.setTime(state.t);
    },
    async change(next) {
      const done = await stage.loadRoad(next, SCENERY);
      if (done) softenEdge(stage);
      return done;
    },
  };
  return set;
}
