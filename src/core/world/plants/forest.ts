import {
  Color, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, LinearMipmapLinearFilter,
  Matrix4, Mesh, OrthographicCamera, PlaneGeometry, Quaternion, Scene, Vector3, WebGLRenderTarget, BufferGeometry, type ShaderMaterial, type Texture, type WebGLRenderer,
} from 'three';
import type { Ground } from '../ground/heights';
import { edgeAt, pastEdge, pointAt, slideRoom, wideAt, type Path } from '../ground/path';
import { mix, noise2, random, smoothstep } from '../random';
import { overdue, restUntilNextTurn, takingTurns, type Work } from '../pieces';
import type { Shade } from '../shade';
import type { Shadows } from '../shadows';
import { makeBoughs } from './bough';
import { growBroadleaf, growBush } from './broadleaf';
import { CONIFERS, growConifer } from './conifer';
import { drawLeaves } from './leaves';
import { ALWAYS, cardMaterial, SHEET, SUMMER, treeMaterial, WINTER } from './material';

/** Kinds 0 to 2 are spruces, 3 and 4 trees that lose their leaves, 5 a bush. Each is a model. */
const BROADLEAF = 3, BUSH = 5, MODELS = 6;
/** Far-off groves on a single card: spruces, and leafy ones. */
const GROVE = 6, LEAFY_GROVE = 7;
/** Pictures of broadleaf trees with their leaves on follow after that, and then a leafy grove in winter. */
const LEAFED = 8, BARE_GROVE = 10, PICTURES = 11;

/** `summer` is what stands there once the snow has gone, when that's another kind. -1 for nothing. `kind` can be -1 too. */
interface Tree { x: number; y: number; h: number; size: number; kind: number; summer: number; turn: number }

export interface Planting {
  /** 0 is open country, 1 is the usual amount. */
  trees: number;
  /** Circles to keep free, for example around the house. */
  clearings: { x: number; y: number; r: number }[];
  /** 0 is only leafy trees, 1 only conifers. */
  pines: number;
  /** 1 is desert: hardly a tree, and scrub instead. */
  dry: number;
  /** Where there really are woods, from 0 to 1. Trees stand close together there, right up to the road, and apart everywhere else. */
  woods?: (x: number, y: number) => number;
}

export interface Forest {
  object: Group;
  /** The same trees, drawn more simply, for what the road reflects. */
  reflected: Group;
  /** Works out where everything stands. Nothing shows until the function it returns is called. The very first time, the trees themselves are grown too. */
  plant(ground: Ground, seed: number, planting: Planting): Work<() => void>;
  /** Choose how finely each tree is drawn for a camera position, and which ones stand there with this much snow. True when anything changed. */
  update(eye: Vector3, winter: number): boolean;
  /** Nothing may grow where this is true. */
  keepClear(covers: (x: number, y: number) => boolean): void;
  /** Moves a point sideways until it is out of every tree. */
  clear(p: Vector3): void;
  dispose(): void;
}

export function makeForest(renderer: WebGLRenderer, shade: Shade, shadows: Shadows, low: boolean): Forest {
  const boughs = makeBoughs(), bough = boughs.texture, leaves = drawLeaves(), leafOut = { value: 0 };
  const fine = Array.from({ length: MODELS }, () => new BufferGeometry()), coarse = fine.map(() => new BufferGeometry());
  const cards = blankPictures();
  const picture = treeMaterial(shade, bough, leaves, 'picture', leafOut);
  const shadow = treeMaterial(shade, bough, leaves, 'shadow', leafOut);
  const grow = (fine: number) => [...CONIFERS.map((c) => () => growConifer(c, fine)), () => growBroadleaf(5, fine), () => growBroadleaf(12, fine), () => growBush(3, fine)];
  let grown = false;
  function* growAll(): Work {
    yield* boughs.draw();
    yield;
    for (const [into, detail] of [[coarse, 0.35], [fine, 1]] as const) for (const [k, make] of grow(detail).entries()) {
      const { attributes, index } = make();
      for (const name in attributes) into[k].setAttribute(name, attributes[name]);
      into[k].setIndex(index);
      yield;
    }
    yield* photograph(renderer, shade, bough, leaves, fine, cards);
    grown = true;
  }

  const NEAR = low ? 24 : 38, MIDDLE = low ? 70 : 125;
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
  const reflected = new Group();
  const shown = coarse.map((g) => {
    const mesh = new InstancedMesh(g, picture, most.near);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    reflected.add(mesh);
    return mesh;
  });

  const BAND = 9;
  /** How far out trees are models. In thick woods that's less far, because there would be too many. */
  let middleReach = MIDDLE;

  const quad = new PlaneGeometry(1, 1).translate(0, 0.5, 0), flat = cardMaterial(shade, cards.textures[0], cards.textures[1], PICTURES, 'picture');
  const shadowCard = cardMaterial(shade, cards.textures[0], cards.textures[1], PICTURES, 'shadow');
  const far = makeCards(quad, flat), farShown = makeCards(quad, flat);
  object.add(far.mesh);
  reflected.add(farShown.mesh);
  shadows.cast(far.mesh, shadowCard);

  let trees: Tree[] = [];
  let matrices = new Float32Array(0);
  let nearestFirst = makeOrder(trees);
  let grid = new Map<number, Tree[]>();
  const key = (x: number, y: number) => Math.floor(x / 16) * 73856093 + Math.floor(y / 16);
  const last = new Vector3(Infinity);
  let season = -1;

  return {
    object,
    reflected,
    *plant(ground, seed, planting) {
      if (!grown) yield* growAll();
      const next = yield* scatter(ground, seed, planting, low);
      yield;
      const reach = planting.woods ? Math.max(NEAR + BAND, Math.min(MIDDLE, yield* reachOf(next, ground.path, low ? 30 : 45))) : MIDDLE;
      const places = new Float32Array(next.length * 16), squares = new Map<number, Tree[]>();
      const m = new Matrix4(), q = new Quaternion(), at = new Vector3(), scale = new Vector3(), up = new Vector3(0, 1, 0);
      for (const [i, t] of next.entries()) {
        if (i % 256 === 0 && overdue()) yield;
        const wide = t.size * (0.9 + ((i * 7) % 10) * 0.03);
        m.compose(at.set(t.x, t.h, -t.y), q.setFromAxisAngle(up, t.turn), scale.set(wide, t.size, wide)).toArray(places, i * 16);
        const k = key(t.x, t.y);
        if (t.kind >= GROVE) continue;
        if (squares.has(k)) squares.get(k)!.push(t);
        else squares.set(k, [t]);
      }
      return () => {
        [trees, matrices, grid, middleReach] = [next, places, squares, reach];
        nearestFirst = makeOrder(trees);
        // Twice, because while snow melts a spot can hold what was there and what comes next.
        far.room(trees.length * 2);
        farShown.room(trees.length * 2);
        last.setScalar(Infinity);
      };
    },
    keepClear(covers) {
      for (const t of trees) if (covers(t.x, t.y)) t.kind = t.summer = -1;
      last.setScalar(Infinity);
    },
    update(eye, winter) {
      leafOut.value = 1 - winter;
      // 0 and 2 when it's all one or the other, 1 while it changes.
      const now = winter === 0 ? 0 : winter === 1 ? 2 : 1;
      if (last.distanceToSquared(eye) < 4 && now === season) return false;
      if (now !== season) shadows.stale();
      season = now;
      last.copy(eye);
      for (const mesh of [...near, ...middle, ...shown]) mesh.count = 0;
      far.used = farShown.used = 0;
      const put = (mesh: InstancedMesh, i: number, fade: number) => {
        const to = mesh.instanceMatrix.array, o = mesh.count++ * 16, from = i * 16;
        for (let k = 0; k < 16; k++) to[o + k] = matrices[from + k];
        to[o + 3] = fade;
      };
      // A broadleaf tree has one picture with leaves and one without.
      const putCard = (to: Cards, t: Tree, i: number, kind: number, when: number, fade: number) => {
        if (kind !== BROADLEAF && kind !== BROADLEAF + 1) return to.add(t, i, kind, when * 2 + fade);
        if (now > 0 && when !== SUMMER) to.add(t, i, kind, WINTER * 2 + fade);
        if (now < 2) to.add(t, i, kind - BROADLEAF + LEAFED, SUMMER * 2 + fade);
      };
      const show = (t: Tree, i: number, kind: number, when: number) => {
        if (kind < 0) return;
        const d = Math.hypot(t.x - eye.x, t.h + t.size * 0.5 - eye.y, t.y + eye.z);
        // How much of it is drawn as a finer model rather than the next coarser one, with a band where both show.
        const reach = reachFor(kind), model = kind < MODELS;
        let a = model ? within(NEAR * reach, BAND, d) : 0, b = model ? within(middleReach * reach, BAND * 2, d) : 0;
        if (a > 0 && near[kind].count >= most.near) a = 0;
        if (b > 0 && middle[kind].count >= most.middle) b = 0;
        const told = when * 2;
        // The next one is fully there before the last one starts to go, so you never see through a tree.
        if (a > 0) put(near[kind], i, told + Math.min(1, a * 2));
        if (a < 1 && b > 0) put(middle[kind], i, told + Math.min(1, b * 2, 2 - a * 2));
        if (a === 0 && b < 1) putCard(far, t, i, kind, when, Math.min(1, 2 - b * 2));
        // In the road, flat pictures will do from much closer by.
        if (a > 0 && shown[kind].count < most.near) put(shown[kind], i, told + Math.min(1, a * 2));
        if (a < 1) putCard(farShown, t, i, kind, when, Math.min(1, 2 - a * 2));
      };
      const order = nearestFirst(eye);
      for (let k = 0; k < order.length; k++) {
        const i = order[k], t = trees[i];
        if (t.kind === t.summer) show(t, i, t.kind, ALWAYS);
        else {
          if (now > 0) show(t, i, t.kind, now === 2 ? ALWAYS : WINTER);
          if (now < 2) show(t, i, t.summer, now === 0 ? ALWAYS : SUMMER);
        }
      }
      for (const mesh of [...near, ...middle, ...shown]) mesh.instanceMatrix.needsUpdate = true;
      far.send();
      farShown.send();
      return true;
    },
    clear(p) {
      for (let gx = -1; gx <= 1; gx++) for (let gy = -1; gy <= 1; gy++) {
        const here = grid.get(key(p.x + gx * 16, -p.z + gy * 16));
        if (!here) continue;
        for (const t of here) {
          const up = (p.y - t.h) / t.size;
          if (up > 1) continue;
          if (t.kind < 0) continue;
          // Spruces are cones. The others are a trunk with a crown on it.
          const leafy = season < 2 && t.summer >= BROADLEAF && up > 0.22;
          const r = (leafy ? t.size * 0.3 : t.kind < BROADLEAF ? t.size * 0.26 * (1 - up) + 0.6 : 1) + 0.4;
          const dx = p.x - t.x, dz = p.z + t.y, d = Math.hypot(dx, dz);
          if (d > r) continue;
          const by = (r - d) / Math.max(d, 0.01);
          p.x += dx * by;
          p.z += dz * by;
        }
      }
    },
    dispose() {
      [...fine, ...coarse, far.mesh.geometry, farShown.mesh.geometry, quad, flat, shadowCard].forEach((g) => g.dispose());
      [...near, ...middle, ...shown].forEach((m) => { shadows.forget(m); m.dispose(); });
      shadows.forget(far.mesh);
      cards.dispose();
      bough.dispose();
      leaves.dispose();
      picture.dispose();
      shadow.dispose();
    },
  };
}

/** Leafy trees and bushes turn into flat pictures closer by, because their models are heavier and their pictures better. */
const reachFor = (kind: number) => (kind === BUSH ? 0.45 : kind >= BROADLEAF ? 0.7 : 1);

/**
 * Puts the trees in order of distance, in steps of a few metres. Drawn nearest first, whatever is hidden behind others
 * costs next to nothing. It runs while driving, so it makes nothing new and only starts again once you've come some way.
 */
function makeOrder(trees: readonly Tree[]): (eye: Vector3) => Uint32Array {
  const STEP = 4, LAST = 255, AGAIN = 10;
  const order = new Uint32Array(trees.length), step = new Uint8Array(trees.length), next = new Uint32Array(LAST + 2), from = new Vector3(Infinity);
  return (eye) => {
    if (from.distanceToSquared(eye) < AGAIN * AGAIN) return order;
    from.copy(eye);
    next.fill(0);
    for (let i = 0; i < trees.length; i++) {
      const x = trees[i].x - eye.x, y = trees[i].y + eye.z;
      step[i] = Math.min(LAST, Math.sqrt(x * x + y * y) / STEP);
      next[step[i] + 1]++;
    }
    for (let k = 1; k < next.length; k++) next[k] += next[k - 1];
    for (let i = 0; i < trees.length; i++) order[next[step[i]]++] = i;
    return order;
  };
}

/** The distance within which there are never more than `most` trees, wherever on the road you are. */
function* reachOf(trees: readonly Tree[], path: Path, most: number): Work<number> {
  const at = { x: 0, y: 0, psi: 0 };
  let least = Infinity;
  for (let s = 0; s <= path.length; s += 40) {
    if (overdue()) yield;
    pointAt(path, s, 0, at);
    const far = trees.filter((t) => t.summer < MODELS).map((t) => Math.hypot(t.x - at.x, t.y - at.y) / reachFor(t.summer)).sort((a, b) => a - b);
    least = Math.min(least, far[most] ?? Infinity);
  }
  return least;
}

interface Cards {
  mesh: Mesh;
  used: number;
  /** Makes room for this many. */
  room(count: number): void;
  add(t: Tree, i: number, picture: number, told: number): void;
  /** Passes what was added on to the graphics chip. */
  send(): void;
}

function makeCards(quad: PlaneGeometry, material: ShaderMaterial): Cards {
  const g = new InstancedBufferGeometry();
  g.setIndex(quad.index);
  g.setAttribute('position', quad.getAttribute('position'));
  g.instanceCount = 0;
  const mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  let spots: InstancedBufferAttribute, kinds: InstancedBufferAttribute;
  const cards: Cards = {
    mesh,
    used: 0,
    room(count) {
      g.dispose();
      spots = new InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(DynamicDrawUsage);
      kinds = new InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage);
      g.setAttribute('spot', spots);
      g.setAttribute('kind', kinds);
    },
    add(t, i, picture, told) {
      spots.setXYZW(cards.used, t.x, t.h, -t.y, t.size);
      kinds.setXYZ(cards.used++, picture, i & 1 ? 1 : -1, told);
    },
    send() {
      // Only the part in use. This happens several times a second, and the rest is a lot.
      for (const part of [spots, kinds]) {
        part.clearUpdateRanges();
        part.addUpdateRange(0, cards.used * part.itemSize);
        part.needsUpdate = true;
      }
      g.instanceCount = cards.used;
    },
  };
  cards.room(1);
  return cards;
}

/** 1 well inside a distance, 0 outside it, and in between over a band. */
const within = (limit: number, band: number, d: number) => 1 - smoothstep(limit - band, limit, d);

/** Rock, where no tree finds a hold. */
function tooSteep(ground: Ground, x: number, y: number, s: number): boolean {
  const h = ground.at(x, y, s);
  return Math.hypot(ground.at(x + 2, y, s) - h, ground.at(x, y + 2, s) - h) > 1.7;
}

/** Where the map has no woods, this share of the usual trees is left. */
const OPEN = 0.35;

/** Where trees stand: in stands with clearings between, thin along the verge, thicker with distance. */
export function* scatter(ground: Ground, seed: number, { trees, clearings, pines, dry, woods }: Planting, low: boolean): Work<Tree[]> {
  const { path } = ground;
  const rnd = random(seed * 101 + 5), other = random(seed * 57 + 11), place = random(seed * 31 + 3);
  const out: Tree[] = [];
  if (trees <= 0) return out;
  const amount = trees * (1 - 0.92 * smoothstep(0.1, 1, dry));
  // Halfway is the usual mix. From there, this share of the trees changes to one side or the other.
  // A spruce or two in a warm town would already look wrong, so a tenth still means none.
  const leafier = Math.min(1, Math.max(0, (0.5 - pines) / 0.4)), darker = Math.max(0, 2 * pines - 1);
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
    yield;
    for (let gy = y0 - FAR; gy < y1 + FAR; gy += step) {
      if (overdue()) yield;
      const x = gx + rnd() * step, y = gy + rnd() * step, dice = rnd(), pick = rnd(), tall = rnd();
      const { s, n, dist } = ground.locate(x, y);
      const past = Math.max(pastEdge(path, s, n), dist - wideAt(path, s)), wood = woods ? woods(x, y) : 0;
      if (past < Math.max(wood > 0.5 ? 6.8 : 8.5, slideRoom(path, s, Math.sign(n)) + 1.5) || past > FAR) continue;
      const stand = smoothstep(-0.12, 0.42, noise2(x / 46, y / 46, seed + 20) + 0.35 * noise2(x / 15, y / 15, seed + 21));
      const loose = amount * openField(s, n) * (0.035 + stand * (0.1 + 0.75 * smoothstep(14, 60, past)));
      // Nobody sees far into thick woods. Behind the first rows most trees would cost time and never show.
      const density = woods ? mix(loose * OPEN, amount * (0.92 - 0.74 * smoothstep(20, 60, past)), wood) : loose;
      if (dice > density || inClearing(x, y)) continue;
      if (ground.real && tooSteep(ground, x, y, s)) continue;
      const young = past < 40 && tall < 0.3;
      const bare = pick < (past < 60 ? 0.2 : 0.07);
      let size = bare ? 7 + tall * 6 : young ? 2.6 + tall * 9 : 8.5 + tall * 11;
      let kind = bare ? BROADLEAF + (pick * 1000 % 1 < 0.5 ? 0 : 1) : Math.floor(((pick * 977) % 1) * 3);
      const turned = place(), which = place();
      if (kind < BROADLEAF && turned < leafier) {
        kind = BROADLEAF + (which < 0.5 ? 0 : 1);
        size = 5 + size * 0.5;
      } else if (kind >= BROADLEAF && turned < darker) kind = Math.floor(which * 3);
      // Without snow a good part of the spruces makes way for leafy trees, mostly close to the road.
      const summer = kind < BROADLEAF && size > 6 && other() < (past < 70 ? 0.34 : 0.22) * (1 - darker) ? BROADLEAF + Math.floor(other() * 2) : kind;
      out.push({ x, y, h: ground.at(x, y, s) - 0.1, size, kind, summer, turn: rnd() * 6.283 });
    }
  }
  // Scrub all over dry country, thicker in some places.
  if (dry > 0.15) for (let s = path.first + 60; s < path.first + path.count - 60; s += low ? 8 : 5) {
    if (overdue()) yield;
    for (const side of [-1, 1]) for (let k = 0; k < 3; k++) {
      const past = Math.max(5.6, slideRoom(path, s, side) + 1) + place() ** 1.6 * 95, along = s + place() * 5, size = 0.7 + place() ** 2 * 1.9, turn = place() * 6.283;
      const spot = pointAt(path, along, edgeAt(path, along, side) + side * past, { x: 0, y: 0, psi: 0 });
      if (place() > dry * (0.25 + 0.5 * smoothstep(-0.3, 0.5, noise2(spot.x / 30, spot.y / 30, seed + 50)))) continue;
      if (ground.locate(spot.x, spot.y).dist < Math.min(past, 8) || inClearing(spot.x, spot.y)) continue;
      out.push({ x: spot.x, y: spot.y, h: ground.at(spot.x, spot.y, along) - 0.06, size, kind: -1, summer: BUSH, turn });
    }
  }
  // Street trees behind the pavement, on the sides where there's a town and nobody slides off.
  for (let s = path.first + 120, k = 0; s < path.first + path.count - 120; s += 13, k++) for (const side of [-1, 1]) {
    if (overdue()) yield;
    const built = ground.town(s, side);
    if (built < 0.55 || slideRoom(path, s, side) || (k * 7 + side) % 5 === 0 || noise2(s / 9, side * 5, seed + 70) < dry - 0.45) continue;
    const along = s + noise2(s, side, seed + 71) * 2, spot = pointAt(path, along, edgeAt(path, along, side) + side * 3.3, { x: 0, y: 0, psi: 0 });
    if (ground.locate(spot.x, spot.y).dist < 5 || inClearing(spot.x, spot.y)) continue;
    const kind = BROADLEAF + (k % 2), size = 6.6 + noise2(s / 3, side * 3, seed + 72) * 1.6;
    out.push({ x: spot.x, y: spot.y, h: ground.at(spot.x, spot.y, s) - 0.1, size, kind, summer: kind, turn: (k * 2.4) % 6.283 });
  }
  // Bushes along the edge of the field. Under deep snow they're gone.
  for (let s = path.first + 120; s < path.first + path.count - 120; s += low ? 9 : 6) {
    if (overdue()) yield;
    for (const side of [-1, 1]) {
      const clump = noise2(s / 38, side * 9, seed + 40);
      const past = Math.max(6.2, slideRoom(path, s, side) + 1.2) + other() ** 2 * 11, size = 1.7 + other() ** 2 * 3.2, turn = other() * 6.283;
      const usual = amount * (0.12 + 0.75 * smoothstep(0, 0.45, clump)) * (1 - 0.85 * ground.town(s, side)), wanted = other();
      if (!woods && wanted > usual) continue;
      const along = s + other() * 6, spot = pointAt(path, along, edgeAt(path, along, side) + side * past, { x: 0, y: 0, psi: 0 });
      if (woods && wanted > mix(usual * OPEN, amount * 0.8, woods(spot.x, spot.y))) continue;
      if (ground.locate(spot.x, spot.y).dist < Math.min(past, 8) || inClearing(spot.x, spot.y)) continue;
      out.push({ x: spot.x, y: spot.y, h: ground.at(spot.x, spot.y, s) - 0.08, size, kind: -1, summer: BUSH, turn });
    }
  }
  // Woods on the hills: one card per small grove is plenty out there.
  const grove = low ? 30 : 21;
  for (let gx = x0 - WIDEST; gx < x1 + WIDEST; gx += grove) {
    yield;
    for (let gy = y0 - WIDEST; gy < y1 + WIDEST; gy += grove) {
      if (overdue()) yield;
      const x = gx + rnd() * grove, y = gy + rnd() * grove, dice = rnd(), size = 18 + rnd() * 9;
      const { s, dist } = ground.locate(x, y);
      if (dist < FAR - 15 || dist > WIDEST || inClearing(x, y)) continue;
      const thick = woods ? woods(x, y) : smoothstep(-0.22, 0.2, noise2(x / 190, y / 190, seed + 30) + 0.4 * noise2(x / 60, y / 60, seed + 31));
      if (dice > thick * amount * (woods ? 0.5 : 1)) continue;
      out.push({ x, y, h: ground.at(x, y, s) - 0.4, size, kind: place() < leafier ? BARE_GROVE : GROVE, summer: other() < 0.42 + 0.58 * leafier - 0.42 * darker ? LEAFY_GROVE : GROVE, turn: 0 });
    }
  }
  return out;
}

/** The sheet those pictures go on. */
const blankPictures = () => new WebGLRenderTarget(SHEET.wide * PICTURES, SHEET.height, {
  count: 2, samples: 0, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, anisotropy: 2,
});

/**
 * Takes two pictures of each tree, from the side and from above, for the far-away cards. They hold what's where and
 * which way it faces, not colours, so one picture does for snow, for summer and for a dusty evening.
 */
function* photograph(renderer: WebGLRenderer, shade: Shade, bough: Texture, leaves: Texture, models: BufferGeometry[], target: WebGLRenderTarget): Work {
  const scene = new Scene(), leafOut = { value: 0 };
  const material = treeMaterial(shade, bough, leaves, 'bake', leafOut);
  const m = new Matrix4(), q = new Quaternion(), at = new Vector3(), scale = new Vector3();
  const put = (kind: number, x: number, z: number, s: number) => {
    const mesh = new InstancedMesh(models[kind], material, 1);
    m.compose(at.set(x, 0, z), q, scale.set(s, s, s)).elements[3] = 1;
    mesh.setMatrixAt(0, m);
    mesh.frustumCulled = false;
    scene.add(mesh);
  };
  models.forEach((_, k) => put(k, k, 0, 1));
  const grove = [[-0.2, 0, 0.66, 0], [0.14, 0.05, 0.8, 1], [0.0, -0.1, 0.95, 0], [0.22, 0.15, 0.55, 2], [-0.1, 0.2, 0.6, 1], [-0.24, -0.2, 0.8, 1], [0.05, 0.3, 0.42, 2]];
  grove.forEach(([x, z, s, kind]) => put(kind, GROVE + x, z, s));
  // Crowns side by side, once with leaves and once without.
  for (const grove_ of [LEAFY_GROVE, BARE_GROVE]) [[-0.17, 0, 0.5, 3], [0.14, 0.05, 0.58, 4], [-0.02, 0.1, 0.46, 3], [0.2, 0.2, 0.36, 4], [-0.22, 0.2, 0.34, 4], [0.03, -0.1, 0.72, 4], [0.05, 0.3, 0.3, 3], [-0.07, -0.2, 0.62, 3]]
    .forEach(([x, z, s, kind]) => put(kind, grove_ + x, z, s));
  put(BROADLEAF, LEAFED, 0, 1);
  put(BROADLEAF + 1, LEAFED + 1, 0, 1);
  const beside = new OrthographicCamera(-0.31, 0.31, 1.02, -0.02, 0.1, 10);
  const above = new OrthographicCamera(-0.31, 0.31, 0.31, -0.31, 0.1, 10);
  above.rotation.x = -Math.PI / 2;
  // Its shader is made first, while the page goes on: waiting for it in the middle of the pictures takes a while.
  let made = false;
  renderer.setRenderTarget(target);
  void renderer.compileAsync(scene, beside).then(() => (made = true), () => (made = true));
  renderer.setRenderTarget(null);
  while (!made && takingTurns()) {
    restUntilNextTurn();
    yield;
  }
  // It borrows the renderer, and gives it back before every pause, one tree's two pictures at a time.
  const clear = new Color(), none = new Color(0);
  const borrow = (run: () => void) => {
    renderer.getClearColor(clear);
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(none, 0);
    renderer.setRenderTarget(target);
    renderer.autoClear = false;
    run();
    renderer.autoClear = true;
    renderer.setRenderTarget(null);
    renderer.setClearColor(clear, alpha);
  };
  yield;
  borrow(() => renderer.clear());
  for (let k = 0; k < PICTURES; k++) {
    yield;
    leafOut.value = k === BUSH || (k >= LEAFY_GROVE && k !== BARE_GROVE) ? 1 : 0;
    beside.position.set(k, 0, 5);
    above.position.set(k, 5, 0);
    borrow(() => {
      for (const camera of [beside, above]) {
        const side = camera === beside;
        target.viewport.set(k * SHEET.wide, side ? 0 : SHEET.tall + SHEET.gap, SHEET.wide, side ? SHEET.tall : SHEET.wide);
        target.scissor.copy(target.viewport);
        target.scissorTest = true;
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
      }
    });
  }
  scene.traverse((o) => (o as InstancedMesh).isInstancedMesh && (o as InstancedMesh).dispose());
  material.dispose();
}
