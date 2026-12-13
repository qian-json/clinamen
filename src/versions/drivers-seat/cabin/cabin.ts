import { DirectionalLight, Group, HemisphereLight, Mesh, PointLight, ShaderMaterial, type IUniform, type Material, type Object3D, type Scene, type Texture, type WebGLRenderer } from 'three';
import { makeDash } from './dash';
import { makeDial, type Dial } from './dial';
import { makeGlass, type Glass } from './glass';
import { makeHood } from './hood';
import { makeKnob, type Knob } from './knob';
import { faceDriver, inCar, type Layout } from './layout';
import { makeLever, type Lever } from './lever';
import { makeMirror, type Mirror } from './mirror';
import { plate } from './shapes';
import { BULB, makeStuff, NEARER, PANEL } from './stuff';
import { makeWheel, type Wheel } from './wheel';

/** Everything in the car sits on this layer, so the ice and the mirror don't show it. */
export const CABIN_LAYER = 4;

export interface Cabin {
  object: Group;
  layout: Layout;
  dial: Dial;
  knob: Knob;
  lever: Lever;
  wheel: Wheel;
  mirror: Mirror;
  glass: Glass;
  /** The corners of the trip screen, clockwise from the top left. */
  screen: Object3D[];
  /** `panel` is how bright the instruments glow, `bounce` how much headlight comes back off the snow ahead. */
  light(panel: number, bounce: number): void;
  behind(renderer: WebGLRenderer, scene: Scene, x: number, height: number, z: number, heading: number): void;
  dispose(): void;
}

export function makeCabin(layout: Layout, noise: IUniform<Texture>): Cabin {
  const object = new Group(), stuff = makeStuff();
  const dial = makeDial(layout, stuff), knob = makeKnob(layout, stuff), lever = makeLever(layout, stuff);
  const wheel = makeWheel(layout, stuff), mirror = makeMirror(layout, stuff), glass = makeGlass(layout, noise);
  object.add(makeHood(layout), makeDash(layout, stuff), dial.object, knob.object, lever.object, wheel.object, mirror.object, glass.object);

  const { unit, focal } = layout, perPixel = unit.depth / focal;
  const w = unit.size * perPixel, h = unit.height * perPixel;
  const frame = new Group();
  frame.position.set(...inCar(layout, unit.x, unit.y, unit.depth));
  faceDriver(layout, frame);
  const bezel = new Mesh(plate(w + 0.02, h + 0.02, 0.016, 0.02), stuff.plastic);
  bezel.position.z = -0.021;
  frame.add(bezel);
  const screen = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => {
    const corner = new Group();
    corner.position.set((x * w) / 2, (y * h) / 2, 0);
    frame.add(corner);
    return corner;
  });
  object.add(frame);

  const bulb = new PointLight(PANEL, 0, 1.2, 1.6), glow = new PointLight(PANEL, 0, 1.2, 1.6);
  const night = new HemisphereLight('#7c94bf', '#1a2028', 2.6);
  // A warm bulb under the lip of the dash on each side of the dial, washing down over the wood.
  const { kind, dial: round } = layout, wide = kind === 'wide';
  const washes = (wide ? [-2.45, 1.9] : [-1.75, 1.75]).map((aside) => {
    const wash = new PointLight(BULB, 0, 1.1, 1.8);
    wash.position.set(...inCar(layout, round.x + round.size * aside, round.y - round.size * (wide ? 0.6 : 1.1), wide ? 0.72 : 0.7));
    object.add(wash);
    return wash;
  });
  bulb.position.copy(dial.object.position).multiplyScalar(0.86);
  glow.position.copy(frame.position).multiplyScalar(0.84);
  // What comes in through the windshield: a little blue sky all the time, and warm light off near snow.
  const sky = new DirectionalLight('#8fabdc', 1.5), snow = new DirectionalLight('#ffdfb4', 0);
  for (const light of [sky, snow]) {
    light.position.set(-0.1, 0.5, -1.4);
    light.target.position.set(0, -0.35, -0.6);
    object.add(light, light.target);
  }
  object.add(night, bulb, glow);

  // Solid parts of the car go first, so the road they hide is never worked out.
  object.traverse((o) => {
    o.layers.set(CABIN_LAYER);
    if (!(o instanceof Mesh)) return;
    const m = o.material as Material;
    if (!m.transparent) o.renderOrder = -10;
    // Deep in a snowbank the ground would come up through the floor, so the car always counts as nearer than the world.
    if (!(m instanceof ShaderMaterial)) m.onBeforeCompile = (shader) => { shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\n${NEARER}`); };
  });

  return {
    object, layout, dial, knob, lever, wheel, mirror, glass, screen,
    light(panel, bounce) {
      for (const wash of washes) wash.intensity = (wide ? 0.09 : 0.06) * panel;
      bulb.intensity = 0.05 * panel;
      glow.intensity = 0.035 * panel;
      snow.intensity = bounce;
    },
    behind: mirror.look,
    dispose() {
      object.removeFromParent();
      object.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        o.geometry.dispose();
        const m = o.material as Material & { map?: Texture };
        m.map?.dispose();
        m.dispose();
      });
      mirror.dispose();
      stuff.dispose();
    },
  };
}
