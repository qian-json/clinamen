/** The car's meshes at both levels of detail, and the materials they share. */
import { Mesh, Vector3, type Camera, type ColorRepresentation, type Group, type Material, type Object3D } from 'three';
import type { Detail } from './car';
import type { Fit } from './fit';
import { lampMaterial } from './lamps';
import type { Level } from './load';
import { glassMaterial, lensMaterial, paintMaterial, solidMaterial } from './materials';
import type { Lamp } from './types';
import type { Shapes } from './unpack';
import { isFront, isRight } from './wheels';

/** Height of the car as a share of the picture's height below which nobody can see the fine parts, and back above which they can. */
const SMALL = 0.05, LARGE = 0.06;

export function makeBody(object: Group, shell: Group, spinners: Group[], color: ColorRepresentation, wanted: Detail, changed = () => {}) {
  const paint = paintMaterial(color), solid = solidMaterial(), glass = glassMaterial(), lens = lensMaterial(), lamps = lampMaterial();
  const at = new Vector3();
  let levels: Partial<Record<Level, Mesh[]>> = {}, small = false, shown: Mesh[] | undefined, tall = 1.5;

  function show() {
    const level = wanted === 'auto' ? (small ? 'low' : 'high') : wanted;
    const next = levels[level] ?? levels.low ?? levels.high;
    for (const meshes of Object.values(levels)) for (const mesh of meshes) mesh.visible = meshes === next;
    if (next === shown) return;
    shown = next;
    changed();
  }

  /** Checks how big the car is in the picture being drawn. A change shows from the next picture on. */
  function measure(camera: Camera) {
    if (wanted !== 'auto') return;
    const far = at.setFromMatrixPosition(object.matrixWorld).applyMatrix4(camera.matrixWorldInverse).length();
    const perspective = camera.projectionMatrix.elements[15] === 0;
    const share = (tall * camera.projectionMatrix.elements[5]) / 2 / (perspective ? far : 1);
    const large = share > (small ? LARGE : SMALL);
    if (large === !small) return;
    small = !small;
    show();
  }

  /** New parts take over the layers of what they join, in case the scene set those while the car was loading. */
  function join(parent: Object3D, part: Object3D) {
    part.layers.mask = parent.layers.mask;
    parent.add(part);
  }

  function make(shapes: Shapes, fit: Fit) {
    const meshes: Mesh[] = [];
    const put = (name: string, material: Material, parent: Object3D, casts = true) => {
      if (!shapes[name]) return undefined;
      const rolls = parent !== shell, geometry = rolls ? shapes[name] : fit.bend(shapes[name]), mesh = new Mesh(geometry, material);
      if (rolls) mesh.scale.setScalar(fit.wheel);
      mesh.castShadow = casts;
      mesh.receiveShadow = true;
      meshes.push(mesh);
      join(parent, mesh);
      return mesh;
    };
    const skin = put('paint', paint, shell)!;
    skin.onBeforeRender = (_renderer, _scene, camera) => measure(camera);
    put('solid', solid, shell);
    put('lamps', lamps.material, shell, false);
    const pane = put('glass', glass, shell), cover = put('lens', lens, shell, false);
    if (pane) pane.renderOrder = 1;
    if (cover) cover.renderOrder = 2;
    spinners.forEach((spinner, i) => {
      const tyre = put('wheel', solid, spinner)!;
      if (isRight(i)) tyre.rotation.y = Math.PI;
      const grip = put('caliper', solid, spinner.parent!, false);
      if (!grip) return;
      if (isRight(i)) grip.rotation.y = Math.PI;
      // Front brakes are gripped from behind, rear ones from the front.
      if (isFront(i) === isRight(i)) grip.rotation.z = Math.PI;
    });
    return meshes;
  }

  function clear() {
    // Another car may still draw the same shape. Then it goes back to the graphics card by itself.
    for (const meshes of Object.values(levels)) for (const mesh of meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    levels = {};
  }

  return {
    join,
    /** Adds a level of detail to the car that is showing. */
    add(level: Level, shapes: Shapes, fit: Fit) {
      tall = fit.measures.tall;
      levels[level] = make(shapes, fit);
      show();
    },
    /** Puts another car in its place, all in one go. */
    swap(shapes: Partial<Record<Level, Shapes>>, fit: Fit) {
      clear();
      tall = fit.measures.tall;
      for (const level of ['low', 'high'] as const) if (shapes[level]) levels[level] = make(shapes[level], fit);
      show();
    },
    light: (name: Lamp, level: number) => lamps.set(name, level),
    setPaint(next: ColorRepresentation) {
      paint.color.set(next);
    },
    setDetail(next: Detail) {
      wanted = next;
      show();
    },
    dispose() {
      clear();
      for (const m of [paint, solid, glass, lens, lamps.material]) {
        for (const map of new Set([m.map, m.roughnessMap, m.emissiveMap])) map?.dispose();
        m.dispose();
      }
    },
  };
}
