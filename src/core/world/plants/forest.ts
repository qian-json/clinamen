import {
  Color, DynamicDrawUsage, Group, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, LinearMipmapLinearFilter,
  Matrix4, Mesh, OrthographicCamera, PlaneGeometry, Quaternion, Scene, Vector3, WebGLRenderTarget, type BufferGeometry, type WebGLRenderer,
} from 'three';
import { pastEdge, type Ground } from '../ground/heights';
import { slideRoom } from '../ground/path';
import { noise2, random, smoothstep } from '../random';
import type { Shade } from '../shade';
import type { Shadows } from '../shadows';
import { growBare } from './bare';
import { drawBoughs } from './bough';
import { CONIFERS, growConifer } from './conifer';
import { cardMaterial, SHEET, treeMaterial } from './material';

/** Kinds 0 to 2 are spruces, 3 and 4 bare trees, 5 is a far-off grove on a single card. */
const BARE = 3, GROVE = 5, KINDS = 6;

interface Tree { x: number; y: number; h: number; size: number; kind: number; turn: number }

export interface Planting {
  /** 0 is open country, 1 is the usual amount. */
  trees: number;
  /** Circles to keep free, for example around the house. */
  clearings: { x: number; y: number; r: number }[];
}

export interface Forest {
  object: Group;
  plant(ground: Ground, seed: number, planting: Planting): void;
  /** Choose how finely each tree is drawn for a camera position. True when anything changed. */
  update(eye: Vector3): boolean;
  /** Moves a point sideways until it is out of every tree. */
  clear(p: Vector3): void;
  dispose(): void;
}

export function makeForest(renderer: WebGLRenderer, shade: Shade, shadows: Shadows, low: boolean): Forest {
  const bough = drawBoughs();
  const picture = treeMaterial(shade, bough, 'picture');
  const shadow = treeMaterial(shade, bough, 'shadow');
  const grow = (fine: number): BufferGeometry[] => [...CONIFERS.map((c) => growConifer(c, fine)), growBare(5, fine), growBare(12, fine)];
  const fine = grow(1), coarse = grow(0.35);
  const cards = photograph(renderer, shade, bough, fine);

  const NEAR = low ? 24 : 44, MIDDLE = low ? 70 : 150;
  const most = low ? { near: 24, middle: 160 } : { near: 60, middle: 520 };
  const object = new Group();
  const instanced = (g: BufferGeometry, count: number) => {
    const mesh = new InstancedMesh(g, picture, count);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    object.add(mesh);
    shadows.cast(mesh, shadow);
    return mesh;
  };
  const near = fine.map((g) => instanced(g, most.near));
  const middle = coarse.map((g) => instanced(g, most.middle));

  const BAND = 9;

  const card = new InstancedBufferGeometry();
  const quad = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
  card.setIndex(quad.index);
  card.setAttribute('position', quad.getAttribute('position'));
  const far = new Mesh(card, cardMaterial(shade, cards.textures[0], cards.textures[1], KINDS, 'picture'));
  far.frustumCulled = false;
  object.add(far);
  shadows.cast(far, cardMaterial(shade, cards.textures[0], cards.textures[1], KINDS, 'shadow'));

  let trees: Tree[] = [];
  let matrices = new Float32Array(0);
  let spots = new InstancedBufferAttribute(new Float32Array(4), 4), kinds = new InstancedBufferAttribute(new Float32Array(3), 3);
  const grid = new Map<number, Tree[]>();
  const key = (x: number, y: number) => Math.floor(x / 16) * 73856093 + Math.floor(y / 16);
  const last = new Vector3(Infinity);

  return {
    object,
    plant(ground, seed, planting) {
      trees = scatter(ground, seed, planting, low);
      matrices = new Float32Array(trees.length * 16);
      grid.clear();
      const m = new Matrix4(), q = new Quaternion(), at = new Vector3(), scale = new Vector3(), up = new Vector3(0, 1, 0);
      trees.forEach((t, i) => {
        const wide = t.size * (0.9 + ((i * 7) % 10) * 0.03);
        m.compose(at.set(t.x, t.h, -t.y), q.setFromAxisAngle(up, t.turn), scale.set(wide, t.size, wide)).toArray(matrices, i * 16);
        const k = key(t.x, t.y);
        if (t.kind === GROVE) return;
        if (grid.has(k)) grid.get(k)!.push(t);
        else grid.set(k, [t]);
      });
      spots = new InstancedBufferAttribute(new Float32Array(trees.length * 4), 4).setUsage(DynamicDrawUsage);
      kinds = new InstancedBufferAttribute(new Float32Array(trees.length * 3), 3).setUsage(DynamicDrawUsage);
      card.setAttribute('spot', spots);
      card.setAttribute('kind', kinds);
      last.setScalar(Infinity);
    },
    update(eye) {
      if (last.distanceToSquared(eye) < 4) return false;
      last.copy(eye);
      for (const mesh of near) mesh.count = 0;
      for (const mesh of middle) mesh.count = 0;
      let cardsUsed = 0;
      const put = (mesh: InstancedMesh, i: number, fade: number) => {
        const to = mesh.instanceMatrix.array, o = mesh.count++ * 16, from = i * 16;
        for (let k = 0; k < 16; k++) to[o + k] = matrices[from + k];
        to[o + 3] = fade;
      };
      for (let i = 0; i < trees.length; i++) {
        const t = trees[i];
        const d = Math.hypot(t.x - eye.x, t.h + t.size * 0.5 - eye.y, t.y + eye.z);
        // How much of it is drawn as a finer model rather than the next coarser one, with a band where both show.
        const reach = t.kind >= BARE ? 0.7 : 1;
        let a = t.kind === GROVE ? 0 : within(NEAR * reach, BAND, d);
        let b = t.kind === GROVE ? 0 : within(MIDDLE * reach, BAND * 2, d);
        if (a > 0 && near[t.kind].count >= most.near) a = 0;
        if (b > 0 && middle[t.kind].count >= most.middle) b = 0;
        // The next one is fully there before the last one starts to go, so you never see through a tree.
        if (a > 0) put(near[t.kind], i, Math.min(1, a * 2));
        if (a < 1 && b > 0) put(middle[t.kind], i, Math.min(1, b * 2, 2 - a * 2));
        if (a === 0 && b < 1) {
          spots.setXYZW(cardsUsed, t.x, t.h, -t.y, t.size);
          kinds.setXYZ(cardsUsed++, t.kind, i & 1 ? 1 : -1, Math.min(1, 2 - b * 2));
        }
      }
      for (const mesh of near) mesh.instanceMatrix.needsUpdate = true;
      for (const mesh of middle) mesh.instanceMatrix.needsUpdate = true;
      spots.needsUpdate = kinds.needsUpdate = true;
      card.instanceCount = cardsUsed;
      return true;
    },
    clear(p) {
      for (let gx = -1; gx <= 1; gx++) for (let gy = -1; gy <= 1; gy++) {
        const here = grid.get(key(p.x + gx * 16, -p.z + gy * 16));
        if (!here) continue;
        for (const t of here) {
          const up = (p.y - t.h) / t.size;
          if (up > 1) continue;
          const r = (t.kind < BARE ? t.size * 0.26 * (1 - up) + 0.6 : 1) + 0.4;
          const dx = p.x - t.x, dz = p.z + t.y, d = Math.hypot(dx, dz);
          if (d > r) continue;
          const by = (r - d) / Math.max(d, 0.01);
          p.x += dx * by;
          p.z += dz * by;
        }
      }
    },
    dispose() {
      [...fine, ...coarse, card, quad].forEach((g) => g.dispose());
      [...near, ...middle].forEach((m) => { shadows.forget(m); m.dispose(); });
      shadows.forget(far);
      cards.dispose();
      bough.dispose();
      picture.dispose();
      shadow.dispose();
    },
  };
}

/** 1 well inside a distance, 0 outside it, and in between over a band. */
const within = (limit: number, band: number, d: number) => 1 - smoothstep(limit - band, limit, d);

/** Where trees stand: in stands with clearings between, thin along the verge, thicker with distance. */
function scatter(ground: Ground, seed: number, { trees: amount, clearings }: Planting, low: boolean): Tree[] {
  const { path } = ground;
  const rnd = random(seed * 101 + 5);
  const out: Tree[] = [];
  if (amount <= 0) return out;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < path.count; i++) {
    x0 = Math.min(x0, path.x[i]); x1 = Math.max(x1, path.x[i]);
    y0 = Math.min(y0, path.y[i]); y1 = Math.max(y1, path.y[i]);
  }
  const { start, end, radius, left } = path.curve;
  const FAR = 190, WIDEST = 620, step = low ? 9 : 7;

  /** The field inside the bend stays open, so you can see the road come round. */
  const openField = (s: number, n: number) =>
    (left ? n > 0 : n < 0) && s > start - 70 && s < end + 50 && Math.abs(n) < Math.min(radius * 0.95, 90) ? 0.07 : 1;
  const inClearing = (x: number, y: number) => clearings.some((c) => (x - c.x) ** 2 + (y - c.y) ** 2 < c.r * c.r);

  for (let gx = x0 - FAR; gx < x1 + FAR; gx += step) {
    for (let gy = y0 - FAR; gy < y1 + FAR; gy += step) {
      const x = gx + rnd() * step, y = gy + rnd() * step, dice = rnd(), pick = rnd(), tall = rnd();
      const { s, n, dist } = ground.locate(x, y);
      const past = Math.max(pastEdge(path, n), dist - path.left);
      if (past < Math.max(8.5, slideRoom(path, s, Math.sign(n)) + 1.5) || past > FAR) continue;
      const stand = smoothstep(-0.12, 0.42, noise2(x / 46, y / 46, seed + 20) + 0.35 * noise2(x / 15, y / 15, seed + 21));
      const density = amount * openField(s, n) * (0.035 + stand * (0.1 + 0.75 * smoothstep(14, 60, past)));
      if (dice > density || inClearing(x, y)) continue;
      const young = past < 40 && tall < 0.3;
      const bare = pick < (past < 60 ? 0.2 : 0.07);
      const size = bare ? 7 + tall * 6 : young ? 2.6 + tall * 9 : 8.5 + tall * 11;
      const kind = bare ? BARE + (pick * 1000 % 1 < 0.5 ? 0 : 1) : Math.floor(((pick * 977) % 1) * 3);
      out.push({ x, y, h: ground.at(x, y, s) - 0.1, size, kind, turn: rnd() * 6.283 });
    }
  }
  // Woods on the hills: one card per small grove is plenty out there.
  const grove = low ? 30 : 21;
  for (let gx = x0 - WIDEST; gx < x1 + WIDEST; gx += grove) {
    for (let gy = y0 - WIDEST; gy < y1 + WIDEST; gy += grove) {
      const x = gx + rnd() * grove, y = gy + rnd() * grove, dice = rnd(), size = 18 + rnd() * 9;
      const { s, dist } = ground.locate(x, y);
      if (dist < FAR - 15 || dist > WIDEST || inClearing(x, y)) continue;
      const woods = smoothstep(-0.22, 0.2, noise2(x / 190, y / 190, seed + 30) + 0.4 * noise2(x / 60, y / 60, seed + 31));
      if (dice > woods * amount) continue;
      out.push({ x, y, h: ground.at(x, y, s) - 0.4, size, kind: GROVE, turn: 0 });
    }
  }
  return out;
}

/** Takes two pictures of each tree, from the side and from above, with colour and surface direction, for the far-away cards. */
function photograph(renderer: WebGLRenderer, shade: Shade, bough: ReturnType<typeof drawBoughs>, models: BufferGeometry[]): WebGLRenderTarget {
  const target = new WebGLRenderTarget(SHEET.wide * KINDS, SHEET.height, {
    count: 2, samples: 0, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, anisotropy: 2, type: HalfFloatType,
  });
  const scene = new Scene();
  const material = treeMaterial(shade, bough, 'bake');
  const m = new Matrix4(), q = new Quaternion(), at = new Vector3(), scale = new Vector3();
  const put = (kind: number, x: number, z: number, s: number) => {
    const mesh = new InstancedMesh(models[kind], material, 1);
    mesh.setMatrixAt(0, m.compose(at.set(x, 0, z), q, scale.set(s, s, s)));
    mesh.frustumCulled = false;
    scene.add(mesh);
  };
  models.forEach((_, k) => put(k, k, 0, 1));
  [[-0.2, 0, 0.66, 0], [0.14, 0.05, 0.8, 1], [0.0, -0.1, 0.95, 0], [0.22, 0.15, 0.55, 2], [-0.1, 0.2, 0.6, 1], [-0.24, -0.2, 0.8, 1], [0.05, 0.3, 0.42, 2]]
    .forEach(([x, z, s, kind]) => put(kind, GROVE + x, z, s));
  const beside = new OrthographicCamera(-0.31, 0.31, 1.02, -0.02, 0.1, 10);
  const above = new OrthographicCamera(-0.31, 0.31, 0.31, -0.31, 0.1, 10);
  above.rotation.x = -Math.PI / 2;
  const clear = new Color();
  renderer.getClearColor(clear);
  const alpha = renderer.getClearAlpha();
  // Clear to a mid tree tone, so edges don't pick up a black fringe when the picture shrinks.
  renderer.setClearColor(new Color(0.42, 0.45, 0.48), 0);
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.autoClear = false;
  for (let k = 0; k < KINDS; k++) {
    beside.position.set(k, 0, 5);
    above.position.set(k, 5, 0);
    for (const camera of [beside, above]) {
      const side = camera === beside;
      target.viewport.set(k * SHEET.wide, side ? 0 : SHEET.tall + SHEET.gap, SHEET.wide, side ? SHEET.tall : SHEET.wide);
      target.scissor.copy(target.viewport);
      target.scissorTest = true;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    }
  }
  renderer.autoClear = true;
  renderer.setRenderTarget(null);
  renderer.setClearColor(clear, alpha);
  scene.traverse((o) => (o as InstancedMesh).isInstancedMesh && (o as InstancedMesh).dispose());
  material.dispose();
  return target;
}
