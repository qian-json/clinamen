/** Road signs standing beside the road, big enough to read from wherever the camera is. */
import { BoxGeometry, CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Vector3 } from 'three';
import type { Road } from '../../core/sim';
import type { Stage } from '../../core/world';
import { spotAt } from './night';

export interface Post {
  /**
   * Stand it at a distance along the road, on the inside of the curve where no car ends up. `aside` moves it
   * that many metres farther out, so another sign can stand next to it.
   */
  stand(road: Road, s: number, aside?: number): void;
  say(words: string): void;
  /** Drop it into the snow from above, or pull it out again. */
  plant(): void;
  hover(): void;
  hide(): void;
  /** The car has gone by. It would stand right in front of the lens, so it steps out of the way until time goes back. */
  passed(gone: boolean): void;
  /** Make it now, out of sight, so it's ready when it's needed. */
  prepare(): void;
}

export interface Signs {
  post(words: string): Post;
  update(dt: number): boolean;
}

/** How high a sign hangs while it's being carried, and how far past the road's edge it stands. */
const CARRIED = 0.7, OUT = 1.3, SHOULDER = 0.55;
const FONT = '"Overpass Variable", Overpass, sans-serif', YELLOW = '#f7b500', INK = '#14110a';
/** Metres along one side of the diamond, how high its middle is, and the pixels across its picture. */
const SIDE = 1.04, MIDDLE = 2.35, PIXELS = 512;

export function makeSigns(stage: Stage): Signs {
  const each: ((dt: number) => boolean)[] = [];
  const eye = new Vector3();

  function post(words: string): Post {
    let object: Group | null = null;
    let state: 'hidden' | 'carried' | 'planted' = 'hidden';
    let lift = 0, fall = 0, size = 0, behind = false;
    /** Pictures it's drawn for, far too small to see, right after it's made. That way its first real appearance doesn't stutter. */
    let warming = 3;
    const foot = new Vector3();
    const canvas = document.createElement('canvas'), face = new CanvasTexture(canvas);
    canvas.width = canvas.height = PIXELS;
    face.colorSpace = SRGBColorSpace;
    face.anisotropy = 8;

    const say = (next: string) => {
      words = next;
      letter(canvas, next);
      face.needsUpdate = true;
      stage.redraw();
    };

    /** These signs are the question and the answer, so they keep their daytime yellow at dusk and stay out of the ice. */
    function open(): Group {
      if (object) return object;
      const board = new Mesh(new PlaneGeometry(SIDE, SIDE).rotateZ(Math.PI / 4).rotateY(Math.PI / 2).translate(0, MIDDLE, 0), new MeshBasicMaterial({ map: face, alphaTest: 0.5, toneMapped: false, side: 2 }));
      const pole = new Mesh(new BoxGeometry(0.06, 2.9, 0.08).translate(-0.05, 1.35, 0), new MeshBasicMaterial({ color: '#39466b', toneMapped: false }));
      object = new Group().add(board, pole);
      stage.scene.add(object);
      say(words);
      // Again once the road-sign typeface is here.
      void document.fonts.load(`800 64px ${FONT}`).then(() => say(words));
      return object;
    }
    each.push((dt) => {
      if (!object) return false;
      const { camera } = stage.view, away = eye.copy(camera.position).distanceTo(foot);
      // Tall pictures have their words up where the far signs are, and low ones have no room there, so those stay smaller.
      const reach = camera.aspect < 1 || innerHeight <= 520 ? 33 : 24;
      const goal = state === 'hidden' || behind ? 0 : Math.min(5, Math.max(1.15, away / reach));
      const before = size;
      size += (goal - size) * (1 - Math.exp(-dt * 9));
      if (Math.abs(goal - size) < 0.004) size = goal;
      let moving = size !== before;
      const wanted = state === 'carried' ? CARRIED : 0;
      if (state === 'planted' && lift > 0) {
        fall += dt * 16;
        lift = Math.max(0, lift - fall * dt);
        moving = true;
      } else if (state !== 'planted' && Math.abs(wanted - lift) > 0.003) {
        lift += (wanted - lift) * (1 - Math.exp(-dt * 8));
        moving = true;
      }
      if (warming > 0) {
        warming--;
        moving = true;
      }
      object.visible = size > 0.02 || warming > 0;
      object.scale.setScalar(Math.max(0.001, size));
      object.position.copy(foot).y += lift * size;
      return moving;
    });

    return {
      stand(road, s, aside = 0) {
        const { left } = road.curve, beside = open();
        const n = left ? road.lane * 1.5 + SHOULDER + OUT + aside : -(road.lane / 2 + SHOULDER + OUT + aside);
        const p = spotAt(road, s, n);
        foot.set(p.x, stage.heightAt(p.x, p.y, s), -p.y);
        beside.position.copy(foot);
        beside.rotation.y = p.psi + Math.PI + (left ? 0.1 : -0.1);
        stage.redraw();
      },
      say,
      plant() {
        open();
        lift = Math.max(lift, 1.4);
        fall = 0;
        state = 'planted';
        stage.redraw();
      },
      hover() {
        open();
        state = 'carried';
        stage.redraw();
      },
      hide() {
        state = 'hidden';
        stage.redraw();
      },
      passed(gone) {
        if (gone === behind) return;
        behind = gone;
        stage.redraw();
      },
      prepare() {
        open();
        stage.redraw();
      },
    };
  }

  return {
    post,
    update: (dt) => each.map((run) => run(dt)).some(Boolean),
  };
}

/** A warning sign's face, drawn turned so the words come out level once it stands on its corner. */
function letter(canvas: HTMLCanvasElement, words: string): void {
  const g = canvas.getContext('2d')!, text = words.toUpperCase(), edge = PIXELS * 0.03;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, PIXELS, PIXELS);
  g.fillStyle = YELLOW;
  g.beginPath();
  g.roundRect(0, 0, PIXELS, PIXELS, PIXELS * 0.07);
  g.fill();
  g.strokeStyle = g.fillStyle = INK;
  g.lineWidth = PIXELS * 0.02;
  g.beginPath();
  g.roundRect(edge, edge, PIXELS - 2 * edge, PIXELS - 2 * edge, PIXELS * 0.05);
  g.stroke();
  g.translate(PIXELS / 2, PIXELS / 2);
  g.rotate(Math.PI / 4);
  g.textAlign = 'center';
  g.font = `800 100px ${FONT}`;
  // As big as the corners allow: across the middle there's the whole diagonal, less the height of the letters.
  const wide = g.measureText(text).width / 100, size = Math.min(PIXELS * 0.4, (PIXELS * 1.24) / (wide + 0.72));
  g.font = `800 ${size}px ${FONT}`;
  g.fillText(text, 0, size * 0.35);
}
