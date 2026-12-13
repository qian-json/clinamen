import { readFile } from 'node:fs/promises';
import { Box3, Mesh, PerspectiveCamera, Vector3, type BufferGeometry, type Object3D } from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { unpack, type Shapes } from '../src/core/car/unpack';

const read = (name: string) => readFile(new URL(`../src/core/car/${name}`, import.meta.url));
const triangles = (g: BufferGeometry) => g.index!.count / 3;
/** Triangles drawn for one whole car. */
const drawn = (s: Shapes) => Object.entries(s).reduce((sum, [name, g]) => sum + triangles(g) * (name === 'wheel' || name === 'caliper' ? 4 : 1), 0);

describe.each([
  { level: 'high', bytes: 130_000, most: 56_000, parts: ['paint', 'solid', 'lamps', 'glass', 'lens', 'wheel', 'caliper'] },
  { level: 'low', bytes: 24_000, most: 8_000, parts: ['paint', 'solid', 'lamps', 'glass', 'wheel'] },
])('the $level detail shape', ({ level, bytes, most, parts }) => {
  let shapes: Shapes, size = 0;
  beforeAll(async () => {
    const file = await read(`shape-${level}.bin`);
    size = file.length;
    shapes = await unpack(new Blob([file]).stream() as ReadableStream<Uint8Array<ArrayBuffer>>);
  });

  it('has every part and stays small', () => {
    expect(Object.keys(shapes).sort()).toEqual([...parts].sort());
    expect(size).toBeLessThan(bytes);
    expect(drawn(shapes)).toBeLessThan(most);
  });

  it('has no broken numbers', () => {
    for (const g of Object.values(shapes)) {
      for (const name of ['position', 'normal', 'uv', 'ao']) expect(g.attributes[name].array.every(Number.isFinite)).toBe(true);
      expect(Math.max(...[...g.index!.array].slice(0, 50_000))).toBeLessThan(g.attributes.position.count);
    }
  });

  it('is the size the simulation thinks it is', () => {
    const box = new Box3().setFromBufferAttribute(shapes.paint.attributes.position as never), body = box.getSize(new Vector3());
    expect(body.x).toBeGreaterThan(4.3);
    expect(body.x).toBeLessThan(4.7);
    expect(box.max.y).toBeGreaterThan(1.5);
    expect(box.max.y).toBeLessThan(1.65);
    // 1.85 m across the body. The mirrors reach further, so measure behind them.
    let half = 0;
    const p = shapes.paint.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getX(i) < 0.2) half = Math.max(half, Math.abs(p.getZ(i)));
    expect(half * 2).toBeGreaterThan(1.8);
    expect(half * 2).toBeLessThan(1.92);
    const wheel = new Box3().setFromBufferAttribute(shapes.wheel.attributes.position as never);
    expect(wheel.max.y).toBeCloseTo(0.34, 1);
    expect(wheel.min.y).toBeCloseTo(-0.34, 1);
  });

  it('faces outwards everywhere', () => {
    const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3(), face = new Vector3();
    for (const [name, g] of Object.entries(shapes)) {
      const { position, normal } = g.attributes, index = g.index!;
      let wrong = 0;
      for (let t = 0; t < index.count; t += 3) {
        const [i, j, k] = [0, 1, 2].map((q) => index.getX(t + q));
        a.fromBufferAttribute(position, i);
        face.crossVectors(b.fromBufferAttribute(position, j).sub(a), c.fromBufferAttribute(position, k).sub(a));
        if (face.length() < 1e-7) continue;
        n.fromBufferAttribute(normal, i).add(b.fromBufferAttribute(normal, j)).add(c.fromBufferAttribute(normal, k));
        if (face.dot(n) < 0) wrong++;
      }
      expect(wrong / triangles(g), name).toBeLessThan(0.006);
    }
    // The painted skin points away from a line through the middle of the car.
    const p = shapes.paint.attributes.position, q = shapes.paint.attributes.normal;
    let out = 0, all = 0;
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(p.getZ(i)) > 0.93) continue;
      all++;
      const x = Math.min(1.4, Math.max(-1.7, p.getX(i)));
      if ((p.getX(i) - x) * q.getX(i) + (p.getY(i) - 0.75) * q.getY(i) + p.getZ(i) * q.getZ(i) > 0) out++;
    }
    expect(out / all).toBeGreaterThan(0.9);
  });

  it('is the same on both sides', () => {
    const { min, max } = new Box3().setFromBufferAttribute(shapes.paint.attributes.position as never);
    expect(min.z).toBeCloseTo(-max.z, 5);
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

  it('shows a plain stand-in when its file cannot be loaded', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { createCar } = await import('../src/core/car');
    const car = createCar();
    expect(await car.ready).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    const size = new Box3().setFromObject(car.object).getSize(new Vector3());
    expect(size.x).toBeGreaterThan(4);
    expect(size.y).toBeGreaterThan(1.4);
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
