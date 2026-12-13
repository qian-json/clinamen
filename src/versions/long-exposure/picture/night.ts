/**
 * The place the photograph was taken: the shared winter world, unlit. Nearly all its light comes from the
 * lines themselves, through the spill map, so wherever they go the snow, the ice and the trees show up.
 */
import { Mesh, Scene, ShaderMaterial, Vector2, Vector3, Vector4, PerspectiveCamera, type Texture, type WebGLRenderer } from 'three';
import type { Road } from '../../../core/sim';
import { makeCarriage, type Carriage } from '../../../core/world/carriage';
import { makeGround, type Ground } from '../../../core/world/ground/heights';
import { groundMaterial } from '../../../core/world/ground/material';
import { makePath, pointAt } from '../../../core/world/ground/path';
import { freeWidth, makeRibbon } from '../../../core/world/ground/ribbon';
import { makeTerrain } from '../../../core/world/ground/terrain';
import { Light, looks, type Look } from '../../../core/world/looks';
import { makeMirror, MIRROR_LAYER } from '../../../core/world/mirror';
import { makeForest } from '../../../core/world/plants/forest';
import { makeRoadside, type Roadside } from '../../../core/world/props/roadside';
import { makeShade, type Shade } from '../../../core/world/shade';
import { makeShadows } from '../../../core/world/shadows';
import { makeSky } from '../../../core/world/sky';
import { makeSurroundings } from '../../../core/world/surroundings';
import { blank, makeNoise } from '../../../core/world/textures';
import { makePlainRoad, type PlainRoad } from './plainRoad';

/** A clear, moonless winter night with a town somewhere behind the hills. */
const LOOK: Look = {
  ...looks.night,
  zenith: '#04070d', sky: '#0a1220', horizon: '#161f2c',
  glow: '#a8682c', glowStrength: 0.11, glowAt: -42, glowTight: 7, glowLow: 14,
  key: '#a9bdd6', keyStrength: 0.06, keyAt: 118, keyHeight: 40,
  ambient: '#566f93', ambientStrength: 0.085,
  fog: 0.0019, fogColor: '#0c131d',
  stars: 1.7, clouds: 0.1, snowfall: 0, wind: 0, drift: 0, windows: 1.4,
};

export interface Night {
  scene: Scene;
  shade: Shade;
  carriage: Carriage;
  readonly ground: Ground;
  /** Comes up as the rest of the place fades, when there's a road laid on it. */
  plainRoad: PlainRoad;
  /** Builds the place for a road, a piece at a time. The old one stays up until the new one is ready. `house` puts a lit house by it. */
  build(road: Road, house: boolean): Generator<void, void, void>;
  setGrip(grip: number): void;
  /** Where the car stands on the ground, and how bright its lamps are, 0 to 1. `there` fades both out. */
  carLight(x: number, y: number, psi: number, there: number, lamps: { head: number; brake: number }): void;
  /** How much of the place there is. At 0 it's all dark. */
  fade(world: number): void;
  /** Redraws what the ice reflects, if it's slippery enough to. */
  reflect(camera: PerspectiveCamera, at: Vector3): void;
  /** Tells the shared materials how big the picture is. */
  measure(): void;
  /** Where the spill map lies: left edge, near edge, and its size in metres. */
  spill: { at: Vector4; map: { value: Texture } };
  /** The camera flash: where it's aimed, and how strong. */
  flash: Vector4;
}

const SPILL = /* glsl */ `
uniform sampler2D uSpill;
uniform vec4 uSpillAt, uFlash;
uniform float uWorld;
/** Light thrown on this spot by all the lines together. Each smaller copy of the map stands for light from farther away. */
vec3 spilled(vec3 p) {
  vec2 at = (p.xz - uSpillAt.xy) / uSpillAt.zw;
  vec2 in_ = smoothstep(0.0, 0.06, at) * smoothstep(1.0, 0.94, at);
  float edge = in_.x * in_.y;
  if (edge <= 0.0) return vec3(0.0);
  vec3 sum = textureLod(uSpill, at, 1.0).rgb * 0.5 + textureLod(uSpill, at, 2.6).rgb * 0.5 + textureLod(uSpill, at, 4.2).rgb * 0.45 + textureLod(uSpill, at, 5.6).rgb * 0.3;
  return sum * edge;
}
vec3 flashed(vec3 p, vec3 n) {
  vec3 d = p - uFlash.xyz, l = normalize(cameraPosition - p);
  return vec3(0.86, 0.94, 1.0) * uFlash.w * exp(-dot(d, d) * 0.012) * (0.25 + 0.75 * max(dot(n, l), 0.0));
}
vec3 houseLight(vec3 p, vec3 n) {
  vec3 near = spilled(p) * mix(1.0, 0.16, smoothstep(0.5, 9.0, p.y)) + flashed(p, n);
`;

/** The shared materials know nothing of the spill or the fading, so it's written into each one as it's made. */
function expose(shade: Shade): Shade {
  return {
    ...shade,
    material(parameters) {
      const material = shade.material(parameters);
      material.fragmentShader = material.fragmentShader
        .replace('vec3 houseLight(vec3 p, vec3 n) {', SPILL)
        .replace('if (r > 90.0) return vec3(0.0);', 'if (r > 90.0) return near;')
        .replace('return vec3(1.0, 0.52, 0.2) * uWindows', 'return near + vec3(1.0, 0.52, 0.2) * uWindows')
        .replace('return vec4(max(c, 0.0), a);', 'return vec4(max(c, 0.0) * uWorld, a);')
        .replace('gl_FragColor.rgb += (ign(gl_FragCoord.xy) - 0.5) / 255.0;', '');
      return material;
    },
  };
}

export function makeNight(renderer: WebGLRenderer, low: boolean): Night {
  const empty = blank();
  const plain = makeShade(makeNoise(renderer), empty, low), u = plain.uniforms;
  const spill = { at: new Vector4(0, 0, 1, 1), map: { value: empty as Texture } }, flash = new Vector4(0, 0, 0, 0);
  Object.assign(u, { uSpill: spill.map, uSpillAt: { value: spill.at }, uFlash: { value: flash }, uWorld: { value: 1 } });
  const shade = expose(plain);

  const scene = new Scene();
  const sky = makeSky(shade), shadows = makeShadows(shade, scene, 1024);
  const forest = makeForest(renderer, shade, shadows, low);
  const mirror = low ? null : makeMirror();
  const surroundings = makeSurroundings(renderer, shade);
  const carriage = makeCarriage();
  const plainRoad = makePlainRoad(spill);
  scene.add(sky, forest.object, carriage.object, plainRoad.object);

  const light = new Light();
  const land: Mesh[] = [];
  let ground!: Ground, roadside: Roadside | null = null, surface: ShaderMaterial | null = null;
  const level = { x: 0, z: 0 }, upsideDown = new PerspectiveCamera();

  return {
    scene, shade, carriage, spill, flash, plainRoad,
    get ground() { return ground; },

    *build(road, house) {
      const path = makePath(road), next = makeGround(path, 7), room = freeWidth(path);
      yield;
      const strip = makeRibbon(next, room);
      yield;
      const fields = makeTerrain(next, room, low ? 0.3 : 0.2);
      yield;
      for (const mesh of land.splice(0)) {
        scene.remove(mesh);
        mesh.geometry.dispose();
      }
      surface?.dispose();
      if (roadside) {
        scene.remove(roadside.object);
        roadside.dispose();
      }
      ground = next;
      surface = groundMaterial(shade, path, mirror?.texture ?? empty);
      land.push(new Mesh(strip, surface), new Mesh(fields, surface));
      for (const mesh of land) mesh.frustumCulled = false;
      roadside = makeRoadside(ground, shade, shadows, 7, { posts: true, rail: false, poles: false, house });
      // No trees right beside the road on the outer side, because they'd stand in front of the sculpture.
      const outer = road.curve.left ? -1 : 1, open = [{ s: -62, n: 40, r: 34 }, { s: -4, n: 34, r: 27 }].map(({ s, n, r }) => (
        { ...pointAt(path, road.curve.start + s, outer * n, { x: 0, y: 0, psi: 0 }), r }));
      forest.plant(ground, 7, { trees: 1, clearings: [...roadside.clearings, ...open] });
      scene.add(...land, roadside.object);
      for (const thing of [sky, forest.object, roadside.object]) thing.traverse((o) => o.layers.enable(MIRROR_LAYER));

      const heading = pointAt(path, road.curve.start - 30, 0, { x: 0, y: 0, psi: 0 }).psi;
      plain.apply(light.set(LOOK, heading));
      u.uTime.value = 40;
      scene.environment = surroundings.render();
      shadows.stale();
    },

    setGrip(grip) {
      u.uGrip.value = grip;
    },
    carLight(x, y, psi, there, { head, brake }) {
      u.uCar.value.set(x, carriage.height, -y, there);
      u.uCarDir.value.set(Math.cos(psi), -Math.sin(psi));
      u.uLamps.value.set(head * there, 0.35 * there, brake * there);
    },
    fade(world) {
      u.uWorld.value = world;
      // Windows glow by themselves, so they go out before the rest. A lit window with no house around it looks broken.
      u.uWindows.value = LOOK.windows * Math.max(0, Math.min(1, (world - 0.6) / 0.35));
      plainRoad.show(Math.max(0, Math.min(1, (1 - world) / 0.4)));
    },
    reflect(camera, at) {
      forest.update(camera.position);
      if (!mirror || !surface) return;
      const icy = u.uGrip.value < 0.36 ? 1 - Math.max(0, u.uGrip.value - 0.22) / 0.14 : 0;
      surface.uniforms.uMirrorOn.value = icy * Math.min(1, u.uWorld.value * 4);
      if (surface.uniforms.uMirrorOn.value <= 0) return;
      // The mirror sees everything upside down, so a picture that's shifted up has to be shifted down for it.
      upsideDown.copy(camera);
      upsideDown.projectionMatrix.elements[9] *= -1;
      upsideDown.projectionMatrixInverse.copy(upsideDown.projectionMatrix).invert();
      mirror.render(renderer, scene, upsideDown, at, level, surface.uniforms.uMirrorMatrix.value);
    },
    measure() {
      renderer.getDrawingBufferSize(u.uScreen.value as Vector2);
      u.uRatio.value = renderer.getPixelRatio();
    },
  };
}
