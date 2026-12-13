/** Two lines of light that follow the road: where it's about to go while the curve is being bent, and the lane you have to keep to while you drive. */
import { AdditiveBlending, BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, NormalBlending } from 'three';
import type { Drive, Road } from '../../core/sim';
import type { Stage } from '../../core/world';
import { momentAt, spotAt } from './night';

export interface Edges {
  /** The new road, drawn over everything until the real one is built. */
  sketch(road: Road): void;
  /** The two sides of the lane, from a place on the road to the end of the curve. */
  lane(road: Road, from: number): void;
  /** A red stroke along the side where a drive crossed it, and on to `until`, a place along the road. */
  crossed(road: Road, drive: Drive, until?: number): void;
  clear(): void;
  clearCrossing(): void;
  update(dt: number): boolean;
}

const POINTS = 110;

/** Ribbons along the road, each a constant distance from the middle of the lane. */
class Ribbons {
  private readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  goal = 0;

  constructor(private readonly stage: Stage, private readonly count: number, colour: string, over: boolean, order: number, glow = false) {
    const g = new BufferGeometry(), index: number[] = [];
    for (let line = 0; line < count; line++) for (let i = 0; i < POINTS - 1; i++) {
      const v = (line * POINTS + i) * 2;
      index.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
    }
    g.setAttribute('position', new BufferAttribute(new Float32Array(count * POINTS * 2 * 3), 3));
    g.setIndex(index);
    this.mesh = new Mesh(g, new MeshBasicMaterial({
      color: colour, transparent: true, opacity: 0, depthTest: !over, depthWrite: false, toneMapped: false, side: 2,
      blending: glow ? AdditiveBlending : NormalBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
    stage.scene.add(this.mesh);
  }

  lay(road: Road, from: number, to: number, sides: number[], half: number): void {
    const at = this.mesh.geometry.getAttribute('position') as BufferAttribute;
    for (let line = 0; line < this.count; line++) for (let i = 0; i < POINTS; i++) for (let k = 0; k < 2; k++) {
      const s = from + ((to - from) * i) / (POINTS - 1), p = spotAt(road, s, sides[line] + (k ? half : -half));
      at.setXYZ((line * POINTS + i) * 2 + k, p.x, this.stage.heightAt(p.x, p.y, s) + 0.05, -p.y);
    }
    at.needsUpdate = true;
    this.stage.redraw();
  }

  show(strength: number): void {
    this.mesh.material.opacity = this.goal = strength;
    this.mesh.visible = strength > 0;
    this.stage.redraw();
  }

  fade(to: number): void {
    this.goal = to;
    this.stage.redraw();
  }

  update(dt: number): boolean {
    const { material } = this.mesh, gap = this.goal - material.opacity;
    if (!gap) return false;
    material.opacity = Math.abs(gap) < 0.01 ? this.goal : material.opacity + gap * (1 - Math.exp(-dt * 5));
    this.mesh.visible = material.opacity > 0;
    return true;
  }
}

export function makeEdges(stage: Stage): Edges {
  const next = new Ribbons(stage, 2, '#ffe3b5', true, 36), lane = new Ribbons(stage, 2, '#bcd4ff', false, 15, true);
  // The stroke goes over the lane line it runs along.
  const stroke = new Ribbons(stage, 1, '#ff3d2b', false, 16);
  const all = [next, lane, stroke];
  return {
    sketch(road) {
      next.lay(road, road.curve.start - 25, (road.n - 1) * road.ds, [-road.lane / 2, road.lane * 1.5], 0.42);
      next.show(0.92);
    },
    lane(road, from) {
      lane.lay(road, from - 8, Math.min((road.n - 1) * road.ds, road.curve.end + 20), [-road.lane / 2, road.lane / 2], 0.09);
      lane.fade(0.75);
    },
    crossed(road, drive, until = 0) {
      if (drive.leftLaneAt === null) return;
      const { s, n } = momentAt(drive, drive.leftLaneAt);
      stroke.lay(road, s - 3, Math.max(s + 7, until), [Math.sign(n) * (road.lane / 2)], 0.13);
      // Bright at first, then a mark that stays.
      stroke.show(1);
      stroke.fade(0.92);
    },
    clear() {
      next.fade(0);
      lane.fade(0);
    },
    clearCrossing() { stroke.fade(0); },
    update: (dt) => all.map((one) => one.update(dt)).some(Boolean),
  };
}
