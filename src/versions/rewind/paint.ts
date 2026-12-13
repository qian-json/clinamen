/** Answers painted on the road: a bar across it, big road lettering beside the bar, and a striped stretch. */
import { BufferAttribute, BufferGeometry, CanvasTexture, Mesh, MeshBasicMaterial, RepeatWrapping, type Texture } from 'three';
import type { Stage } from '../../core/world';
import type { Road } from '../../core/sim';
import { spotAt } from './night';

const ALONG = 14, ACROSS = 6;
const FONT = '"Overpass Variable", Overpass, sans-serif';
/** From the middle of the car to its nose. A bar lies where the nose is. */
const NOSE = 2.3;
/** How long the letters are along the road when nothing is in the way, and the shortest that still reads. */
export const TALL = 7.4;
const SHORT = 2.4;

export interface Mark {
  /** Put the bar at a distance along the road, with letters of this length after it. `room` is how far the next bar is: letters shrink to fit, or stay away. */
  lay(road: Road, s: number, room: number, tall: number): void;
  word(text: string): void;
  fade(to: number): void;
  readonly s: number;
}

export interface Paint {
  guess: Mark;
  friend: Mark;
  chance: Mark;
  /** Where a real person has to go for the brake. */
  brake: Mark;
  /** The stretch between the last way out we found and the spot where it's proven too late. */
  stripes(road: Road, from: number, to: number): void;
  fadeStripes(to: number): void;
  /** True while something is still fading. */
  update(dt: number): boolean;
}

export function makePaint(stage: Stage): Paint {
  const patches: Patch[] = [];
  const patch = (texture: Texture | null, colour: string) => {
    const made = new Patch(stage, texture, colour);
    patches.push(made);
    return made;
  };

  const mark = (text: string, colour: string): Mark => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 1024;
    const texture = new CanvasTexture(canvas);
    texture.anisotropy = 8;
    const bar = patch(null, colour), letters = patch(texture, colour);
    let at = 0, strength = 0, fits = true;
    let shown = '';
    const word = (next: string) => {
      shown = next;
      write(canvas, next);
      texture.needsUpdate = true;
      letters.warming = 2;
      stage.redraw();
    };
    word(text);
    // Again once the road-sign typeface is here.
    void document.fonts.load(`800 64px ${FONT}`).then(() => word(shown));
    return {
      get s() { return at; },
      word,
      lay(road, s, room, tall) {
        at = s;
        const nose = s + NOSE, { lane } = road, outer = sideOfOthers(road);
        bar.lay(road, nose - 0.35, nose + 0.35, -lane / 2, lane * 1.5);
        const long = Math.min(tall, room - 2);
        fits = long >= SHORT;
        letters.lay(road, nose + 1, nose + 1 + Math.max(SHORT, long), outer + 0.25, outer + lane - 0.25);
        letters.goal = fits ? strength : 0;
      },
      fade(to) {
        strength = bar.goal = to;
        letters.goal = fits ? to : 0;
      },
    };
  };

  const stripesTexture = hatch();
  const stretch = patch(stripesTexture, '#ffd9a0');
  return {
    guess: mark('YOU', '#ffc01f'),
    friend: mark('FRIEND', '#9fd0ff'),
    chance: mark('LAST\nCHANCE', '#ffd9b8'),
    brake: mark('BRAKE\nHERE', '#f4f8ff'),
    stripes(road, from, to) {
      stretch.lay(road, from + NOSE + 0.35, Math.max(to, from + 0.8) + NOSE, -road.lane / 2, road.lane / 2);
      stripesTexture.repeat.set(road.lane / 1.2, Math.max(0.8, to - from) / 1.2);
    },
    fadeStripes(to) { stretch.goal = to; },
    update(dt) {
      let alive = false;
      for (const p of patches) if (p.update(dt)) alive = true;
      return alive;
    },
  };
}

/** Where the other lane starts, measured from the middle of yours. It's on your left in every road we build. */
const sideOfOthers = (road: Road) => road.lane / 2;

/** A piece of road surface with paint on it, given by distance along the road and sideways. */
class Patch {
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  goal = 0;
  /** Pictures it's drawn for while still clear, so its texture is on the graphics chip before anyone sees it. */
  warming = 2;

  constructor(private readonly stage: Stage, texture: Texture | null, colour: string) {
    const g = new BufferGeometry(), uv = new Float32Array(ALONG * ACROSS * 2), index: number[] = [];
    for (let i = 0; i < ALONG; i++) for (let j = 0; j < ACROSS; j++) {
      const v = i * ACROSS + j;
      uv.set([1 - j / (ACROSS - 1), i / (ALONG - 1)], v * 2);
      if (i < ALONG - 1 && j < ACROSS - 1) index.push(v, v + 1, v + ACROSS, v + ACROSS, v + 1, v + ACROSS + 1);
    }
    g.setAttribute('position', new BufferAttribute(new Float32Array(ALONG * ACROSS * 3), 3));
    g.setAttribute('uv', new BufferAttribute(uv, 2));
    g.setIndex(index);
    this.mesh = new Mesh(g, new MeshBasicMaterial({
      color: colour, map: texture, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, side: 2,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 14;
    stage.scene.add(this.mesh);
  }

  lay(road: Road, s0: number, s1: number, n0: number, n1: number): void {
    const at = this.mesh.geometry.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < ALONG; i++) for (let j = 0; j < ACROSS; j++) {
      const s = s0 + ((s1 - s0) * i) / (ALONG - 1), n = n0 + ((n1 - n0) * j) / (ACROSS - 1);
      const p = spotAt(road, s, n);
      at.setXYZ(i * ACROSS + j, p.x, this.stage.heightAt(p.x, p.y, s) + 0.045, -p.y);
    }
    at.needsUpdate = true;
    this.stage.redraw();
  }

  update(dt: number): boolean {
    const { material } = this.mesh, gap = this.goal - material.opacity;
    if (!gap) {
      const warm = this.warming > 0 && this.warming-- > 0;
      this.mesh.visible = material.opacity > 0 || warm;
      return warm;
    }
    material.opacity = Math.abs(gap) < 0.01 ? this.goal : material.opacity + gap * (1 - Math.exp(-dt * 7));
    this.mesh.visible = material.opacity > 0;
    return true;
  }
}

/** Road lettering: tall, because it's made to be read from a low seat. */
function write(canvas: HTMLCanvasElement, text: string): void {
  const g = canvas.getContext('2d')!, { width, height } = canvas, lines = text.toUpperCase().split('\n');
  g.clearRect(0, 0, width, height);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  const tall = height / lines.length;
  lines.forEach((line, i) => {
    g.save();
    g.font = `800 100px ${FONT}`;
    const wide = g.measureText(line).width;
    g.translate(width / 2, tall * (i + 0.93));
    g.scale(Math.min(2.6, (width * 0.98) / wide), (tall * 0.86) / 72);
    g.fillText(line, 0, 0);
    g.restore();
  });
}

function hatch(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  g.strokeStyle = '#fff';
  g.lineWidth = 17;
  for (const x of [-64, 0, 64]) {
    g.beginPath();
    g.moveTo(x - 10, 74);
    g.lineTo(x + 74, -10);
    g.stroke();
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}
