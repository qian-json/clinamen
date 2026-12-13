/** Words painted along a stretch of road, the way road crews paint them. */
import { BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, SRGBColorSpace } from 'three';
import type { Road } from '../../../core/sim';
import { pointOn } from './path';

/** Letter height across the lane, in metres: the tallest that fits, and the smallest anyone could read. */
const [TALL, SMALL] = [2.3, 1.25];
/** Road letters are drawn longer than they are wide, because you see them from low down. */
const STRETCH = 1.3;
const SIZE = 128;

export interface RoadWords {
  readonly mesh: Mesh;
  /** Writes the first of these that fits between two spots along the road. Nothing shows when none does. */
  write(choices: readonly string[], road: Road, from: number, to: number, heightAt: (x: number, y: number, near: number) => number): void;
  hide(): void;
}

export function createRoadWords(colour: string): RoadWords {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 160;
  const pen = canvas.getContext('2d')!;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 8;
  const material = new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 });
  const mesh = new Mesh(new BufferGeometry(), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 12;
  mesh.visible = false;
  let written = '';

  return {
    mesh,
    write(choices, road, from, to, heightAt) {
      pen.font = `850 ${SIZE}px "Overpass Variable", Overpass, sans-serif`;
      const room = to - from - 3;
      let [text, tall, wide] = ['', 0, 0];
      for (const choice of choices) {
        wide = pen.measureText(choice).width;
        // Capitals are about 0.72 of the type size.
        tall = Math.min(TALL, (room / wide) * SIZE * 0.72 / STRETCH);
        if (tall < SMALL) continue;
        text = choice;
        break;
      }
      mesh.visible = text !== '';
      if (!text) return;
      if (text !== written) {
        written = text;
        pen.clearRect(0, 0, canvas.width, canvas.height);
        pen.fillStyle = colour;
        pen.textBaseline = 'alphabetic';
        pen.fillText(text, 0, 126);
        texture.needsUpdate = true;
      }
      const scale = tall / (SIZE * 0.72);
      const length = wide * scale * STRETCH;
      const start = (from + to - length) / 2;
      const steps = Math.ceil(length / 1.5);
      const [position, uv, index] = [new Float32Array((steps + 1) * 6), new Float32Array((steps + 1) * 4), [] as number[]];
      // The whole height of the picture, with the capitals in the middle of the lane.
      const [top, bottom] = [tall / 2 + (126 - SIZE * 0.72) * scale, tall / 2 + (126 - SIZE * 0.72) * scale - canvas.height * scale];
      for (let i = 0; i <= steps; i++) {
        const s = start + (length * i) / steps;
        for (const [k, n] of [top, bottom].entries()) {
          const { x, y } = pointOn(road, s, n);
          position.set([x, heightAt(x, y, s) + 0.06, -y], (i * 2 + k) * 3);
          uv.set([((wide / canvas.width) * i) / steps, 1 - k], (i * 2 + k) * 2);
        }
        if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
      }
      mesh.geometry.dispose();
      mesh.geometry = new BufferGeometry();
      mesh.geometry.setAttribute('position', new BufferAttribute(position, 3));
      mesh.geometry.setAttribute('uv', new BufferAttribute(uv, 2));
      mesh.geometry.setIndex(index);
    },
    hide() {
      mesh.visible = false;
    },
  };
}
