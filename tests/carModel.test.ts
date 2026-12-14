import { readFile } from 'node:fs/promises';
import { Box3, BufferAttribute, BufferGeometry, Mesh, PerspectiveCamera, Vector3, type Object3D } from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fitTo } from '../src/core/car/fit';
import { SIZES } from '../src/core/car/sizes';
import { unpack, type Shapes } from '../src/core/car/unpack';
import { STARTERS, type BodyShape } from '../src/core/cars';

const SHAPES: BodyShape[] = ['hatch', 'sedan', 'suv', 'pickup', 'van'];
const LEVELS = {
  high: { bytes: 132_000, most: 58_000, parts: ['caliper', 'glass', 'lamps', 'lens', 'paint', 'solid', 'wheel'] },
  low: { bytes: 26_000, most: 8_500, parts: ['glass', 'lamps', 'paint', 'solid', 'wheel'] },
};
const read = (name: string) => readFile(new URL(`../src/core/car/shapes/${name}`, import.meta.url));
const triangles = (g: BufferGeometry) => g.index!.count / 3;
/** Triangles drawn for one whole car. */
const drawn = (s: Shapes) => Object.entries(s).reduce((sum, [name, g]) => sum + triangles(g) * (name === 'wheel' || name === 'caliper' ? 4 : 1), 0);
const box = (g: BufferGeometry) => new Box3().setFromBufferAttribute(g.attributes.position as never);
const near = (a: number, b: number, off: number) => expect(Math.abs(a - b), `${a} against ${b}`).toBeLessThan(off);

describe.each(SHAPES.flatMap((shape) => (['high', 'low'] as const).map((level) => ({ shape, level, ...LEVELS[level] }))))('the $shape in $level detail', ({ shape, level, bytes, most, parts }) => {
  const size = SIZES[shape];
  let shapes: Shapes, weight = 0;
  beforeAll(async () => {
    const file = await read(`${shape}-${level}.bin`);
    weight = file.length;
    shapes = await unpack(new Blob([file]).stream() as ReadableStream<Uint8Array<ArrayBuffer>>);
  });

  it('has every part and stays small', () => {
    expect(Object.keys(shapes).sort()).toEqual(parts);
    expect(weight).toBeLessThan(bytes);
    expect(drawn(shapes)).toBeLessThan(most);
  });

  it('has no broken numbers', () => {
    for (const g of Object.values(shapes)) {
      for (const name of ['position', 'normal', 'uv', 'ao']) expect(g.attributes[name].array.every(Number.isFinite)).toBe(true);
      expect(Math.max(...[...g.index!.array].slice(0, 50_000))).toBeLessThan(g.attributes.position.count);
    }
  });

  it('is as big as it says', () => {
    const p = shapes.paint.attributes.position, { min, max } = box(shapes.paint);
    const solid = box(shapes.solid);
    near(Math.max(max.x, solid.max.x), size.nose, 0.04);
    near(Math.min(min.x, solid.min.x), size.tail, 0.04);
    near(max.y, size.tall, 0.02);
    // The mirrors reach further, so measure behind them.
    let half = 0;
    for (let i = 0; i < p.count; i++) if (p.getX(i) < size.axles[0] - 1) half = Math.max(half, Math.abs(p.getZ(i)));
    near(half * 2, size.width, 0.035);
    const wheel = box(shapes.wheel);
    near(wheel.max.y, size.tyre, 0.006);
    near(wheel.min.y, -size.tyre, 0.006);
  });

  it('faces outwards everywhere', () => {
    const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3(), face = new Vector3();
    for (const [name, g] of Object.entries(shapes)) {
      const { position, normal } = g.attributes, index = g.index!;
      let wrong = 0, all = 0;
      for (let t = 0; t < index.count; t += 3) {
        const [i, j, k] = [0, 1, 2].map((q) => index.getX(t + q));
        a.fromBufferAttribute(position, i);
        face.crossVectors(b.fromBufferAttribute(position, j).sub(a), c.fromBufferAttribute(position, k).sub(a));
        all += face.length();
        n.fromBufferAttribute(normal, i).add(b.fromBufferAttribute(normal, j)).add(c.fromBufferAttribute(normal, k));
        if (face.dot(n) < 0) wrong += face.length();
      }
      expect(wrong / all, name).toBeLessThan(0.002);
    }
    // The painted skin points away from a line through the middle of the car.
    const p = shapes.paint.attributes.position, q = shapes.paint.attributes.normal;
    let out = 0, all = 0;
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(p.getZ(i)) > size.width / 2 + 0.005) continue;
      all++;
      const x = Math.min(size.nose - 0.7, Math.max(size.tail + 0.7, p.getX(i)));
      if ((p.getX(i) - x) * q.getX(i) + (p.getY(i) - size.tall * 0.48) * q.getY(i) + p.getZ(i) * q.getZ(i) > 0) out++;
    }
    expect(out / all).toBeGreaterThan(0.9);
  });

  it('is the same on both sides', () => {
    const { min, max } = new Box3().setFromBufferAttribute(shapes.paint.attributes.position as never);
    expect(min.z).toBeCloseTo(-max.z, 5);
  });
});

describe('stretching to a real car', () => {
  // The smallest and largest there are, and the five to start from.
  const cars: [string, BodyShape, number, number, number, number, number][] = [
    ['a Smart', 'hatch', 2.69, 1.66, 1.55, 1.87, 0.45], ['a Suburban', 'suv', 5.73, 2.06, 1.92, 3.41, 0.5], ['a Miata', 'hatch', 3.91, 1.73, 1.24, 2.31, 0.52],
    ['a long Super Duty', 'pickup', 6.7, 2.03, 2.06, 4.47, 0.58], ['a Cherokee', 'suv', 4.22, 1.76, 1.7, 2.58, 0.56], ['a Golf', 'hatch', 4.26, 1.79, 1.45, 2.63, 0.6],
    ...STARTERS.map(({ name, shape, spec: s }): [string, BodyShape, number, number, number, number, number] => [name, shape, s.length, s.width, s.tall, s.wheelbase, s.frontShare]),
  ];
  it.each(cars)('fits %s and keeps its wheels in their arches', (_name, shape, length, width, tall, wheelbase, frontShare) => {
    const base = SIZES[shape], { measures: m, bend, wheel } = fitTo(base, { length, width, tall, wheelbase, frontShare });
    // A Smart has hardly any car ahead of its wheels. Ours stays a hand's width longer.
    near(m.nose - m.tail, length, length < 3 ? 0.13 : 0.06);
    near(m.axles[0] - m.axles[1], wheelbase, 0.02);
    near(-m.axles[1] / wheelbase, frontShare, 0.01);
    near(m.width, width, 1e-6);
    near(m.tall, tall, 0.03);
    expect(m.tyre).toBeCloseTo(base.tyre * wheel);
    // Points on the rim of an opening stay on a circle round the wheel's new centre.
    for (const axle of [0, 1]) {
      const ring = new BufferGeometry(), at: number[] = [];
      for (let i = 0; i <= 12; i++) at.push(base.axles[axle] + Math.cos((i / 12) * Math.PI) * base.arch, base.tyre + Math.sin((i / 12) * Math.PI) * base.arch, 0.9);
      for (const [name, stride] of [['position', 3], ['normal', 3], ['uv', 2], ['ao', 1]] as const) {
        ring.setAttribute(name, new BufferAttribute(name === 'position' ? Float32Array.from(at) : new Float32Array((at.length / 3) * stride).fill(0.5), stride));
      }
      ring.setIndex([0, 1, 2]);
      const p = bend(ring).attributes.position;
      for (let i = 0; i < p.count; i++) near(Math.hypot(p.getX(i) - m.axles[axle], p.getY(i) - m.tyre), m.arch, 0.004);
    }
  });
});

describe('the car', () => {
  const visible = (o: Object3D) => {
    const found: Mesh[] = [];
    o.traverseVisible((c) => { if (c instanceof Mesh) found.push(c); });
    return found;
  };
  const count = (o: Object3D) => visible(o).reduce((sum, m) => sum + triangles(m.geometry), 0);

  beforeEach(() => { vi.resetModules(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  async function make(options = {}) {
    vi.stubGlobal('fetch', async (url: string) => new Response(await read(url.split('/').pop()!)));
    const { createCar } = await import('../src/core/car');
    const car = createCar(options);
    expect(visible(car.object)).toHaveLength(0);
    expect(await car.ready).toBe(true);
    await vi.waitFor(() => { car.setDetail('high'); expect(count(car.object)).toBeGreaterThan(40_000); });
    return car;
  }

  it('goes where it is told, wheels and all', async () => {
    const car = await make();
    car.setPose({ x: 3, y: 5, psi: 0.5, steer: 0.2, height: 1.5, t: 0, u: 10 });
    expect(car.object.position.toArray()).toEqual([3, 1.5, -5]);
    expect(car.object.rotation.y).toBe(0.5);
    expect(car.wheels[0].rotation.y).toBe(0.2);
    expect(car.wheels[2].rotation.y).toBe(0);
    const spin = () => car.wheels[0].children[0].rotation.z;
    car.setPose({ x: 3, y: 5, psi: 0.5, t: 0.1, u: 10 });
    expect(spin()).toBeCloseTo(-1 / 0.34);
    car.setPose({ x: 3, y: 5, psi: 0.5, t: 0.2, u: 10, locked: true });
    expect(spin()).toBeCloseTo(-1 / 0.34);
    car.setPose({ x: 3, y: 5, psi: 0.5, t: 0.1, u: 10 });
    expect(spin()).toBeCloseTo(0);
  });

  it('switches to the simple shape when it is small in the picture, and says so', async () => {
    const changed = vi.fn(), car = await make({ changed });
    car.setDetail('auto');
    const look = (far: number) => {
      const camera = new PerspectiveCamera(40, 1.6);
      camera.position.set(far, 1, 0);
      camera.lookAt(0, 1, 0);
      camera.updateMatrixWorld();
      car.object.updateMatrixWorld();
      for (const m of visible(car.object)) m.onBeforeRender(null as never, null as never, camera, m.geometry, m.material as never, null as never);
    };
    look(10);
    expect(count(car.object)).toBeGreaterThan(40_000);
    changed.mockClear();
    look(80);
    expect(count(car.object)).toBeLessThan(8_000);
    expect(changed).toHaveBeenCalledOnce();
    look(10);
    expect(count(car.object)).toBeGreaterThan(40_000);
  });

  it('becomes another car without ever being gone', async () => {
    const changed = vi.fn(), car = await make({ changed }), wheel = car.wheels[0], before = wheel.position.x;
    const going = car.setBuild({ shape: 'pickup', spec: STARTERS[3].spec });
    expect(count(car.object)).toBeGreaterThan(40_000);
    expect(wheel.position.x).toBe(before);
    changed.mockClear();
    expect(await going).toBe(true);
    expect(changed).toHaveBeenCalledOnce();
    expect(count(car.object)).toBeGreaterThan(40_000);
    expect(car.wheels[0]).toBe(wheel);
    near(wheel.position.x - car.wheels[2].position.x, STARTERS[3].spec.wheelbase, 0.02);
    near(new Box3().setFromObject(car.object.children[0]).getSize(new Vector3()).x, STARTERS[3].spec.length, 0.08);
  });

  it('shows only the last of several cars asked for at once', async () => {
    const car = await make();
    const all = await Promise.all([car.setBuild({ shape: 'van' }), car.setBuild({ shape: 'hatch' }), car.setBuild({ shape: 'sedan' })]);
    expect(all).toEqual([false, false, true]);
    expect(car.measures.nose).toBe(SIZES.sedan.nose);
  });

  it('keeps the old car when the new one cannot be loaded', async () => {
    const car = await make();
    vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
    expect(await car.setBuild({ shape: 'van' })).toBe(false);
    expect(car.measures.tall).toBe(SIZES.suv.tall);
    expect(count(car.object)).toBeGreaterThan(40_000);
  });

  it('fetches only the shape it needs', async () => {
    const car = await make({ shape: 'hatch' }), asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => { asked.push(url.split('/').pop()!); return new Response(await read(url.split('/').pop()!)); });
    await car.setBuild({ shape: 'hatch', spec: STARTERS[0].spec });
    expect(asked).toEqual([]);
    await car.setBuild({ shape: 'van' });
    expect(asked.sort()).toEqual(['van-high.bin', 'van-low.bin']);
  });

  it('shows a plain stand-in when its file cannot be loaded', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { createCar } = await import('../src/core/car');
    const car = createCar({ shape: 'van', spec: STARTERS[4].spec });
    expect(await car.ready).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    const size = new Box3().setFromObject(car.object.children[0]).getSize(new Vector3());
    near(size.x, STARTERS[4].spec.length, 0.1);
    expect(size.y).toBeGreaterThan(1.5);
    expect(() => { car.setPaint('#a22'); car.setLights({ brake: 1 }); car.dispose(); }).not.toThrow();
  });
});

describe('the ground shade', () => {
  it('is darkest at the tyres and gone at the edge', async () => {
    const { contactShadowTexture, SHADOW } = await import('../src/core/car/shadow');
    const { data, width, height } = contactShadowTexture(160).image as { data: Uint8Array; width: number; height: number };
    const at = (x: number, y: number) => {
      const i = Math.round(((x + SHADOW.back) / SHADOW.long + 0.5) * (width - 1)), j = Math.round((y / SHADOW.wide + 0.5) * (height - 1));
      return data[(j * width + i) * 4 + 3];
    };
    expect(at(1.2, 0.79)).toBeGreaterThan(at(0, 0));
    expect(at(0, 0)).toBeGreaterThan(130);
    for (let i = 0; i < width; i++) expect(data[i * 4 + 3]).toBe(0);
    for (let j = 0; j < height; j++) expect(data[j * width * 4 + 3]).toBe(0);
  });
});
