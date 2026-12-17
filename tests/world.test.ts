import { DataTexture, type BufferAttribute, type InstancedBufferGeometry, type Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { driveWith, F, laneAt, makeCurve, mphToMps, ordinaryDriver, startState, STRIDE, type Drive, type Road } from '../src/core/sim';
import { SIZES } from '../src/core/car/sizes';
import { SURFACES } from '../src/core/sim/surfaces';
import { makeCarSize } from '../src/core/world/carSize';
import { makeTrace, replay } from '../src/core/world/effects/trace';
import { makeTrails } from '../src/core/world/effects/trails';
import { makeGround } from '../src/core/world/ground/heights';
import { asUsual, besideCar, edgeAt, headingAt, makePath, pastEdge, pointAt, roadHeight, slideRoom } from '../src/core/world/ground/path';
import { columnAt, freeWidth, makeRibbon, MAP_COLUMNS, stripMap } from '../src/core/world/ground/ribbon';
import { makeTerrain } from '../src/core/world/ground/terrain';
import { climateAt } from '../src/core/world/climate';
import { days } from '../src/core/world/looks';
import { Cover, placeFor } from '../src/core/world/place';
import { scatter } from '../src/core/world/plants/forest';
import { makePosts } from '../src/core/world/props/posts';
import { makeRoadside } from '../src/core/world/props/roadside';
import { makeResolution } from '../src/core/world/resolution';
import { finish } from '../src/core/world/pieces';
import { noise2 } from '../src/core/world/random';
import { makeShade } from '../src/core/world/shade';
import { solidMaterial } from '../src/core/world/props/solid';

const curve = (radius: number, left = true) => makeCurve({ radius, angleDeg: 80, lead: 40, left, runout: 120 });
const crash = (road: Road, mph: number, grip: number) => {
  const setup = { speed: mphToMps(mph), grip };
  return driveWith(road, startState(road, setup), setup, ordinaryDriver);
};
const blank = new DataTexture(new Uint8Array(4), 1, 1);
const shade = makeShade({ noise: blank, bumps: blank, stones: blank, blades: blank, dispose() {} }, blank, false);

describe('the woods', () => {
  it('stand where the map says, thick right up to the road, and leave the rest open', () => {
    const road = makeCurve({ radius: 300, angleDeg: 40, lead: 400, left: true, runout: 400 }), path = makePath(road), ground = makeGround(path, 7);
    // Woods on the left of the straight before the curve, and nothing on the right.
    const trees = finish(scatter(ground, 7, { trees: 1, pines: 0.5, dry: 0, clearings: [], woods: (_x, y) => (y > 0 ? 1 : 0) }, false));
    const beside = (left: boolean, from: number, to: number) => trees.filter(({ x, y, summer }) => {
      const past = left ? y - path.left : path.right - y;
      return x > 50 && x < 300 && past > from && past < to && summer < 5;
    }).length;
    // One tree for every 70 square metres or so, starting a car's width and a bit from the road.
    expect(beside(true, 6.8, 40)).toBeGreaterThan((250 * 33) / 80);
    expect(beside(false, 0, 40)).toBeLessThan(beside(true, 6.8, 40) / 8);
    expect(beside(true, 0, 6.7)).toBe(0);
  });
});

describe('the roadside', () => {
  it('keeps the rail clear of every part of a sliding car up to 60 mph', () => {
    for (const radius of [30, 50, 80, 120, 200]) for (const left of [true, false]) {
      const road = curve(radius, left), path = makePath(road);
      for (const grip of [0.08, 0.12, 0.3, 0.8]) for (const mph of [25, 36, 45, 60]) {
        replay(crash(road, mph, grip), (car) => {
          for (const ahead of [-2.35, 2.35]) for (const aside of [-0.95, 0.95]) {
            const { s, n } = besideCar(path, car, ahead, aside, { s: 0, n: 0 }), side = Math.sign(n);
            const past = side < 0 ? path.right - n : n - path.left;
            if (past > 0 && slideRoom(path, s, side)) expect(past, `${radius} m, ${mph} mph, grip ${grip}`).toBeLessThan(slideRoom(path, s, side));
          }
        });
      }
    }
  }, 30_000);

  it('leaves the mouths of side streets free of posts and rail', () => {
    const road = curve(80), path = makePath(road), ground = makeGround(path, 7);
    const wear = { posts: solidMaterial(shade, true), solid: solidMaterial(shade, false), shadow: solidMaterial(shade, false) } as unknown as Parameters<typeof makeRoadside>[1];
    const shadows = { cast() {}, forget() {} } as unknown as Parameters<typeof makeRoadside>[2];
    const { start, end } = road.curve, at = pointAt(path, (start + end) / 2, 0, { x: 0, y: 0, psi: 0 });
    const mouths = (x: number, y: number) => Math.hypot(x - at.x, y - at.y) < 20;
    // Everything that stands there, the posts by their foot and the rail by its corners.
    const standing = (closed: boolean) => {
      const { object, posts } = makeRoadside(ground, wear, shadows, makeCarSize(), 7, { posts: true, rail: true, poles: false, house: false, mouths: closed ? undefined : mouths });
      const count = (points: { count: number; getX(i: number): number; getZ(i: number): number }) => Array.from({ length: points.count }, (_, i) => mouths(points.getX(i), -points.getZ(i))).filter(Boolean).length;
      const rail = object.children.find((o) => o !== posts!.mesh) as Mesh;
      return [count(posts!.mesh.geometry.getAttribute('foot') as BufferAttribute), count(rail.geometry.getAttribute('position') as BufferAttribute)];
    };
    expect(standing(true).every((n) => n > 0)).toBe(true);
    expect(standing(false)).toEqual([0, 0]);
  });

  it('knocks a post over when the car gets there, and stands it up again before that', () => {
    const road = curve(80), path = makePath(road), ground = makeGround(path, 7), spot = { x: 0, y: 0, psi: 0 };
    const beside = (s: number, side: number, past: number) => {
      const n = side < 0 ? path.right - past : path.left + past;
      pointAt(path, s, n, spot);
      return { x: spot.x, y: spot.y, turn: spot.psi, h: ground.on(s, n, spot.x, spot.y), sinks: 0 };
    };
    const posts = makePosts(solidMaterial(shade, true), path, beside, () => true), hits = posts.mesh.geometry.getAttribute('hit');
    const fallen = () => new Set(Array.from({ length: hits.count }, (_, i) => hits.getX(i)).filter((t) => t < 1e8));
    const drive = crash(road, 29, 0.12);
    replay(drive, posts.add);
    expect(fallen().size).toBeGreaterThan(0);
    for (const t of fallen()) expect(t).toBeGreaterThan(drive.leftLaneAt!);
    posts.cutAfter(drive.leftLaneAt!);
    expect(fallen().size).toBe(0);
  });
});

describe('the ground', () => {
  it('has no cliff between two stretches of road at different heights', () => {
    const road = makeCurve({ radius: 18, angleDeg: 180, lead: 120, left: true, runout: 160 });
    for (let i = 0; i < road.n; i++) road.z[i] = i * road.ds * 0.06;
    const ground = makeGround(makePath(road), 7);
    let steepest = 0;
    for (let x = 20; x < 110; x += 2) for (let y = 4; y < 32; y += 0.5) steepest = Math.max(steepest, Math.abs(ground.at(x, y + 0.25) - ground.at(x, y)) / 0.25);
    expect(steepest).toBeLessThan(1.2);
  });
});

describe('the direction of the road', () => {
  it('turns smoothly between its points, also where the angle starts over', () => {
    const path = makePath(makeCurve({ radius: 12, angleDeg: 300, lead: 40, left: true, runout: 40 }));
    for (let s = 1; s < path.length - 1; s += 0.1) {
      const turn = headingAt(path, s + 0.1) - headingAt(path, s);
      expect(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))).toBeLessThan(0.1 / 12 + 0.004);
    }
    const jump = { ...path, psi: path.psi.slice() };
    const i = 10 - path.first;
    [jump.psi[i], jump.psi[i + 1]] = [Math.PI - 0.05, -Math.PI + 0.05];
    expect(Math.cos(headingAt(jump, 10.5))).toBeCloseTo(-1, 3);
  });
});

describe('the land without snow', () => {
  const path = makePath(curve(80)), ground = makeGround(path, 7), spot = { x: 0, y: 0, psi: 0 };
  const height = (s: number, past: number, deep: number) => {
    pointAt(path, s, path.right - past, spot);
    return ground.on(s, path.right - past, spot.x, spot.y, deep);
  };

  it('has no wall beside the road, and the same field behind it', () => {
    for (let s = 0; s < 200; s += 3) {
      expect(height(s, 1.4, 1)).toBeGreaterThan(0.2);
      expect(height(s, 1.4, 0)).toBeLessThan(0.02);
      for (const past of [-1, 6, 9, 15]) expect(height(s, past, 0)).toBeCloseTo(height(s, past, 1), 5);
      // Snow lies on the ground, never under it.
      for (let past = 0; past < 8; past += 0.3) expect(height(s, past, 1)).toBeGreaterThan(height(s, past, 0) - 1e-6);
    }
  });

  it('tells grass where it stands', () => {
    const map = finish(stripMap(finish(makeRibbon(ground, finish(freeWidth(path)))), ground)), data = map.image.data as Float32Array;
    for (const side of [-1, 1]) for (const past of [0.5, 1.4, 3.6, 12, 24, 40]) {
      const column = columnAt(past, side), a = Math.floor(column), f = column - a, row = 500;
      const at = (k: number) => data[(row * MAP_COLUMNS + a) * 4 + k] * (1 - f) + data[(row * MAP_COLUMNS + a + 1) * 4 + k] * f;
      expect(side < 0 ? path.right - at(3) : at(3) - path.left).toBeCloseTo(past, 4);
      expect(Math.abs(at(1) - ground.at(at(0), -at(2), path.first + row, 0))).toBeLessThan(past < 10 ? 0.03 : 0.3);
    }
  });
});

describe('the size of the car', () => {
  it('follows the car that is on the stage', () => {
    const size = makeCarSize();
    const usual = size.wheels.map((w) => [...w]);
    for (const [shape, long] of [['suv', 4.52], ['hatch', 4.09], ['pickup', 5.85]] as const) {
      const m = SIZES[shape];
      size.set(m);
      const { uBody, uRoof, uHead, uTail } = size.uniforms, [body, roof] = [uBody.value, uRoof.value];
      expect(body.y * 2, shape).toBeCloseTo(long, 1);
      expect(size.wheels[0]).toEqual([m.axles[0], m.track]);
      expect(uHead.value.x).toBeLessThan(m.nose + 0.01);
      expect(-uTail.value.x).toBeGreaterThan(m.tail - 0.01);
      // The cabin sits on the body and inside its ends.
      expect(roof.w).toBeGreaterThan(body.w + 0.2);
      expect(roof.x - roof.y).toBeGreaterThan(m.tail);
      expect(roof.x + roof.y).toBeLessThan(m.nose - 0.8);
    }
    size.set(SIZES.suv);
    size.wheels.forEach((w, i) => w.forEach((v, k) => expect(v).toBeCloseTo(usual[i][k], 2)));
  });
});

describe('the five roads', () => {
  it('can turn back halfway without a jump', () => {
    const cover = new Cover().set(placeFor('ice')), was = new Cover().copy(cover), next = new Cover().set(placeFor('rain'));
    cover.blend(was, next, 0.4);
    expect(cover.winter).toBeCloseTo(0.6);
    was.copy(cover);
    cover.blend(was, new Cover().set(placeFor('gravel')), 0);
    expect([cover.winter, cover.wet, cover.gravel]).toEqual([was.winter, was.wet, was.gravel]);
  });

  it('throw up what belongs to them: a wake in rain, a plume on gravel, nothing on a dry road', () => {
    const road = curve(80), ground = makeGround(makePath(road), 7), puffs = new Map<string, number>();
    for (const { id, grip } of SURFACES) {
      expect(days[id]).toBeDefined();
      const cover = new Cover().set(placeFor(id)), trace = makeTrace(shade, () => ground, () => cover, () => grip);
      const setup = { speed: 14, grip };
      // Well before the curve, so nobody slides yet.
      const start = startState(road, setup, 0);
      for (let i = 0; i < 60; i++) trace.add({ ...start, t: i / 60, x: start.x + (i / 60) * 14, s: start.s + (i / 60) * 14, v: 0, r: 0, steer: 0 });
      puffs.set(id, (trace.spray.geometry as InstancedBufferGeometry).instanceCount);
    }
    expect(puffs.get('rain')).toBeGreaterThan(10);
    expect(puffs.get('gravel')).toBeGreaterThan(10);
    for (const id of ['dry', 'snow', 'ice']) expect(puffs.get(id), id).toBe(0);
  });
});

describe('where you live', () => {
  it('puts the other lane on the right where people drive on the left', () => {
    const road = curve(80), right = makePath(road), left = makePath(road, true);
    expect([left.left, -left.right]).toEqual([-right.right, right.left]);
    const strip = finish(makeRibbon(makeGround(left, 7), finish(freeWidth(left)))).getAttribute('road');
    const across = Array.from({ length: strip.count }, (_, i) => strip.getY(i));
    // Paved from the near edge of your lane to the far edge of the other, and marked as the mirror image.
    for (const n of [left.left, left.right]) expect(across.some((v) => Math.abs(v - n) < 1e-4)).toBe(true);
    expect(strip.getZ(0)).toBe(2);
  });

  it('is flat to the horizon with no hills', () => {
    const path = makePath(curve(80)), flat = makeGround(path, 7, 0), hilly = makeGround(path, 7, 1);
    let [low, high, most] = [Infinity, -Infinity, 0];
    for (let a = 0; a < 6.28; a += 0.3) for (const r of [60, 200, 500, 900]) {
      const h = flat.at(Math.cos(a) * r, Math.sin(a) * r);
      [low, high] = [Math.min(low, h), Math.max(high, h)];
      most = Math.max(most, hilly.at(Math.cos(a) * r, Math.sin(a) * r));
    }
    expect(high - low).toBeLessThan(0.9);
    expect(most).toBeGreaterThan(20);
  });

  it('knows roughly what grows in places we know', () => {
    const at = { houston: [29.76, -95.37, 15], marfa: [30.31, -104.02, 1430], phoenix: [33.45, -112.07, 330], miami: [25.76, -80.19, 2], duluth: [46.79, -92.1, 214],
      denver: [39.74, -104.99, 1609], pass: [39.66, -105.88, 3655], london: [51.5, -0.12, 15], madrid: [40.42, -3.7, 650], sydney: [-33.87, 151.21, 20] } as const;
    const of = (name: keyof typeof at) => {
      const [lat, lon, altitude] = at[name];
      return climateAt(lat, lon, altitude);
    };
    for (const green of ['houston', 'miami', 'london', 'sydney', 'duluth'] as const) expect(of(green).dry, green).toBeLessThan(0.15);
    for (const leafy of ['houston', 'miami', 'london', 'sydney', 'phoenix', 'marfa'] as const) expect(of(leafy).pines, leafy).toBeLessThan(0.2);
    for (const desert of ['marfa', 'phoenix'] as const) expect(of(desert).dry, desert).toBeGreaterThan(0.8);
    for (const between of ['denver', 'madrid'] as const) expect(Math.abs(of(between).dry - 0.45), between).toBeLessThan(0.2);
    expect(of('duluth').pines).toBeGreaterThan(0.5);
    expect(of('pass').pines).toBeGreaterThan(0.9);
    expect(of('pass').trees).toBeLessThan(0.3);
    // Both ends of the map meet, and the poles don't fall off it.
    expect(climateAt(66, 179.99).pines).toBeCloseTo(climateAt(66, -179.99).pines, 1);
    for (const lat of [-90, 90]) expect(climateAt(lat, 12).trees).toBeGreaterThan(0);
  });

  it('keeps grass off a road that comes back close to itself', () => {
    const road = makeCurve({ radius: 9, angleDeg: 170, lead: 60, left: true, runout: 60 });
    const path = makePath(road), ground = makeGround(path, 7), room = finish(freeWidth(path)), fields = finish(makeTerrain(ground, room, 0.2));
    const [position, index] = [fields.getAttribute('position'), fields.index!], corner = (i: number) => [position.getX(index.getX(i)), position.getY(index.getX(i)), -position.getZ(index.getX(i))];
    for (let i = 0; i < index.count; i += 3) {
      const three = [corner(i), corner(i + 1), corner(i + 2)], [x, h, y] = [0, 1, 2].map((k) => (three[0][k] + three[1][k] + three[2][k]) / 3);
      const { n, dist } = ground.locate(x, y);
      if (dist < 8 && n > path.right + 0.6 && n < path.left - 0.6) expect(h, `${x.toFixed(0)}, ${y.toFixed(0)}`).toBeLessThan(-0.1);
    }
  });
});

describe('the real land', () => {
  /** A road that climbs 8% across a steep mountainside and comes back above itself, on land measured a few metres wrong. */
  const road = makeCurve({ radius: 14, angleDeg: 170, lead: 150, left: true, runout: 150 });
  for (let i = 0; i < road.n; i++) road.z[i] = i * road.ds * 0.08;
  const land = (x: number, y: number) => y * 0.5 + x * 0.1 + noise2(x / 25, y / 25, 3) * 4 + 6;
  const path = makePath(road), ground = makeGround(path, 7, 1, land), spot = { x: 0, y: 0, psi: 0 };
  const heightAt = (s: number, side: number, past: number, deep = 0) => {
    pointAt(path, s, side < 0 ? path.right - past : path.left + past, spot);
    return ground.at(spot.x, spot.y, s, deep);
  };

  it('leaves the road at its own height, whatever the measurements say', () => {
    for (let s = 0; s <= path.length; s += 3) for (let n = path.right; n <= path.left; n += 1) {
      pointAt(path, s, n, spot);
      expect(ground.at(spot.x, spot.y, s)).toBeCloseTo(road.z[Math.round(s / road.ds)], 1);
    }
  });

  it('is nearly level beside it, then climbs on one side and drops on the other', () => {
    // Alone on its slope, so it gets the whole width.
    const alone = makePath(curve(200)), slope = makeGround(alone, 7, 1, (_x, y) => y * 0.5);
    for (let s = 0; s < 40; s += 10) {
      const rise = (side: number, past: number) => {
        const p = pointAt(alone, s, side < 0 ? alone.right - past : alone.left + past, { x: 0, y: 0, psi: 0 });
        return slope.at(p.x, p.y, s, 0);
      };
      for (const side of [-1, 1]) for (const past of [6, 9, 11]) expect(Math.abs(rise(side, past)), `${s} ${side} ${past}`).toBeLessThan(2.2);
      expect(rise(-1, 40)).toBeLessThan(-12);
      expect(rise(1, 40)).toBeGreaterThan(12);
    }
  });

  it('has no cliff anywhere, and is the measured land farther out', () => {
    let steepest = 0;
    for (let s = 0; s < path.length; s += 5) for (const side of [-1, 1]) for (let past = 1; past < 40; past++) {
      if (ground.locate(spot.x, spot.y).dist < 3) continue;
      steepest = Math.max(steepest, Math.abs(heightAt(s, side, past + 0.5) - heightAt(s, side, past)) / 0.5);
    }
    expect(steepest).toBeLessThan(2.6);
    for (const [x, y] of [[-600, -700], [900, 700], [100, 1000]]) expect(Math.abs(ground.at(x, y) - land(x, y))).toBeLessThan(6);
  });

  it('keeps the fields under the strip where both are drawn, and close below its edge', () => {
    const alone = makePath(curve(200)), slope = makeGround(alone, 7, 1, (_x, y) => y * 0.9);
    const fields = finish(makeTerrain(slope, finish(freeWidth(alone)), 0.2)), position = fields.getAttribute('position'), index = fields.index!;
    let [above, below] = [-Infinity, 0];
    const near = Array.from({ length: position.count }, (_, i) => slope.locate(position.getX(i), -position.getZ(i)).dist < 26);
    for (let i = 0; i < index.count; i += 3) if (near[index.getX(i)]) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) for (const t of [0, 0.5]) {
      const [x, h, z] = (['getX', 'getY', 'getZ'] as const).map((get) => position[get](index.getX(i + a)) * (1 - t) + position[get](index.getX(i + b)) * t);
      const { s, n } = slope.locate(x, -z), past = pastEdge(alone, s, n);
      if (s < 0 || s > alone.length || past < 5 || past > 16) continue;
      const over = h - slope.at(x, -z, s, 1);
      above = Math.max(above, over);
      if (past > 15.9) below = Math.min(below, over);
    }
    expect(above).toBeLessThan(0.15);
    expect(below).toBeGreaterThan(-0.5);
  }, 30_000);

  it('is never built on top of the road', () => {
    const fields = finish(makeTerrain(ground, finish(freeWidth(path)), 0.2)), [position, index] = [fields.getAttribute('position'), fields.index!];
    for (let i = 0; i < index.count; i += 3) {
      const [x, h, y] = ['getX', 'getY', 'getZ'].map((get) => [0, 1, 2].reduce((sum, k) => sum + position[get as 'getX'](index.getX(i + k)), 0) / 3);
      const { s, n, dist } = ground.locate(x, -y);
      if (dist < 8 && s > 0 && s < path.length && n > path.right + 0.6 && n < path.left - 0.6) expect(h - roadHeight(path, s)).toBeLessThan(-0.05);
    }
  });
});

describe('a tight bend', () => {
  const tight = (radius: number, left = true) => makeCurve({ radius, angleDeg: 170, lead: 80, left, runout: 80 });
  it('is paved as wide as the lane counts, on both driving sides', () => {
    for (const radius of [8, 12, 18]) for (const leftHand of [false, true]) for (const left of [false, true]) {
      const road = tight(radius, left), path = makePath(road, leftHand), own = leftHand ? 1 : -1;
      for (let s = 0; s <= path.length; s += 1) {
        const lane = laneAt(road, s), line = own * (lane / 2);
        expect(Math.abs(edgeAt(path, s, own)), `${radius} ${s}`).toBeCloseTo(lane / 2 + 0.55, 1);
        // The painted lines are where the normal road has them: at the edge of your lane, and between the two.
        expect(asUsual(path, s, line - own * 0.06)).toBeCloseTo(own * 1.74, 1);
        expect(asUsual(path, s, -line)).toBeCloseTo(-own * 1.8, 1);
        expect(asUsual(path, s, edgeAt(path, s, 1) + 2)).toBeCloseTo(path.left + 2, 6);
        // The other lane never runs past the point the bend turns around, and there's always some of it.
        expect(-own * edgeAt(path, s, -own)).toBeGreaterThan(lane / 2 + 2.9);
        if (road.kappa[Math.round(s / road.ds)] * -own > 0) expect(-own * edgeAt(path, s, -own)).toBeLessThanOrEqual(radius * 0.8 + 0.01);
      }
    }
  });
  it('changes nothing from 25 m up', () => {
    for (const radius of [25, 60]) expect(makePath(tight(radius)).wider).toBe(null);
    expect(makePath(tight(24)).wider).not.toBe(null);
  });
  it('has its bank right behind the wider edge', () => {
    const path = makePath(tight(8)), ground = makeGround(path, 7), from = { x: 0, y: 0, psi: 0 };
    for (let s = 0; s <= path.length; s += 2) for (const side of [-1, 1]) {
      const n = edgeAt(path, s, side) + side * 0.01;
      pointAt(path, s, n, from);
      expect(ground.on(s, n, from.x, from.y)).toBeCloseTo(0, 1);
      expect(ground.on(s, edgeAt(path, s, side) + side * 1.2, from.x, from.y, 1)).toBeGreaterThan(0.15);
    }
  });
});

describe('a town', () => {
  const path = makePath(curve(80));
  const side = (ground: ReturnType<typeof makeGround>, s: number, past: number) => {
    const p = pointAt(path, s, path.right - past, { x: 0, y: 0, psi: 0 });
    return ground.at(p.x, p.y, s, 0);
  };
  it('has a kerb and a level pavement where the country has a ditch', () => {
    const town = makeGround(path, 7, 0, undefined, 1), country = makeGround(path, 7, 0);
    for (const past of [0.3, 1, 1.9]) expect(side(town, 60, past)).toBeCloseTo(0.13, 1);
    expect(side(country, 60, 1.9)).toBeLessThan(-0.05);
    expect(side(town, 60, 9)).toBeCloseTo(side(country, 60, 9), 5);
  });
  it('can begin halfway along the road, gently', () => {
    const ground = makeGround(path, 7, 0, undefined, (x) => (x > 30 ? 1 : 0));
    expect(ground.town(0, -1)).toBe(0);
    expect(ground.town(60, -1)).toBe(1);
    for (let s = 0; s < 80; s++) expect(Math.abs(ground.town(s + 1, 1) - ground.town(s, 1))).toBeLessThan(0.1);
  });
});

describe('light trails', () => {
  it('break exactly where the car leaves the lane', () => {
    const road = curve(80), ground = makeGround(makePath(road), 7), trails = makeTrails(shade);
    const drives: Drive[] = [25, 29, 36, 45].map((mph) => crash(road, mph, 0.12));
    trails.set(drives, ground);
    const paths = (trails.mesh.material as unknown as { uniforms: { uPaths: { value: DataTexture } } }).uniforms.uPaths.value.image.data as unknown as Float32Array;
    drives.forEach((drive, row) => {
      const f = Math.round(drive.leftLaneAt! / drive.dt) * STRIDE, o = (row * 64 + 45) * 4;
      expect(Math.hypot(paths[o] - drive.data[f + F.x], -paths[o + 2] - drive.data[f + F.y])).toBeLessThan(0.5);
    });
  });
});

describe('resolution', () => {
  /** Runs pictures that come `gap` ms apart and take the chip `chip` ms. */
  const run = (r: ReturnType<typeof makeResolution>, count: number, gap: number) => {
    for (let i = 0; i < count; i++) {
      r.measure(gap);
      r.settle(false);
      r.drawn();
    }
  };
  it('ignores a hitch', () => {
    const r = makeResolution(2, 0.8, (done) => done(12));
    for (let k = 0; k < 20; k++) {
      run(r, 50, 16.7);
      run(r, 2, 120);
    }
    expect(r.scale).toBe(2);
  });
  it('leaves a browser that only draws 30 a second alone', () => {
    const r = makeResolution(2, 0.8, (done) => done(16));
    run(r, 600, 33.3);
    expect(r.scale).toBe(2);
  });
  it('keeps up with a quicker screen: 75 a second that falls to 50 is too slow', () => {
    const r = makeResolution(1, 0.7, (done) => done(19));
    run(r, 200, 13.3);
    run(r, 200, 20);
    r.settle(true);
    expect(r.scale).toBeLessThan(1);
    expect(r.scale).toBeGreaterThanOrEqual(0.7);
  });
  it('stays sharp on a 120 a second screen that still draws 95 a second', () => {
    const r = makeResolution(2, 0.8, (done) => done(9));
    run(r, 200, 8.3);
    run(r, 400, 10.5);
    expect(r.scale).toBe(2);
  });
  it('goes straight to a size the chip can manage, then back up once there is room, at a quiet moment', () => {
    let heavy = 12.5;
    const chip = () => heavy * r.scale ** 2;
    const r = makeResolution(2, 0.8, (done) => done(chip()));
    const sizes = new Set<number>();
    for (let i = 0; i < 300; i++) {
      run(r, 1, Math.max(16.7, chip()));
      sizes.add(r.scale);
    }
    expect(sizes.size).toBe(2);
    expect(r.scale).toBeCloseTo(0.98, 1);
    heavy = 2;
    run(r, 4000, 16.7);
    const before = r.scale;
    expect(r.settle(true)).toBe(true);
    expect(r.scale).toBeGreaterThan(before);
  });
});
