import { BoxGeometry, CanvasTexture, DoubleSide, FrontSide, Group, LinearMipmapLinearFilter, Mesh, PlaneGeometry, ShaderMaterial, type IUniform } from 'three';
import { END, LIGHTING } from '../../../core/world/shade';
import { FONT } from '../cabin/dial';
import { sheet } from '../cabin/shapes';

/**
 * Painted boards on two posts, like the rhymes that used to stand along American roads, a few words on each.
 * They wear the same light as the rest of the world, and throw headlights back at you.
 */
export interface Board {
  object: Group;
  say(words: string): void;
  /** Stands it on the ground at a spot, facing back along `heading`. Sim metres. */
  stand(x: number, y: number, height: number, heading: number): void;
  /** 0 is gone, 1 is there. */
  show(amount: number): void;
  dispose(): void;
}

export interface BoardStyle {
  width: number;
  height: number;
  /** From the ground to the lower edge. */
  up: number;
  paint: string;
  ink: string;
}

export const RHYME: BoardStyle = { width: 2.5, height: 1.25, up: 1.25, paint: '#8f1611', ink: '#fff4e2' };
export const PUNCH: BoardStyle = { width: 5.4, height: 2.5, up: 0.95, paint: '#8f1611', ink: '#fff4e2' };
export const MARKER: BoardStyle = { width: 1.9, height: 1.15, up: 0.95, paint: '#c8480f', ink: '#fff4e2' };
export const HOME: BoardStyle = { width: 2.8, height: 1.4, up: 1.0, paint: '#1d5a3a', ink: '#fff4e2' };
/** The road's own name, on a green guide sign. */
export const NAME: BoardStyle = { width: 3.1, height: 1.25, up: 1.25, paint: '#0b5a3a', ink: '#f4f8f5' };
export const DONE: BoardStyle = { width: 2.1, height: 0.95, up: 1.0, paint: '#8f1611', ink: '#fff4e2' };

/** Pixels per metre of board. */
const SHARP = 360;

type Tint = [number, number, number];
const WOOD: Tint = [0.11, 0.085, 0.065], STEEL: Tint = [0.2, 0.22, 0.24], SNOW: Tint = [0.78, 0.83, 0.9];

/** One material for everything that stands beside the road. With a `face` it shows that picture, and throws headlights back. */
export function roadsidePaint(world: Record<string, IUniform>, shown: IUniform<number>, tint: Tint, face?: CanvasTexture, sheeting = false): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { ...world, uFace: { value: face ?? null }, uTint: { value: tint }, uShown: shown },
    defines: { ...(face && { PAINTED: '' }), ...(sheeting && { SHEETING: '' }) },
    transparent: true,
    side: face ? FrontSide : DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 vPos, vNormal;
      varying vec2 vUv;
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.0);
        vPos = p.xyz;
        vNormal = mat3(modelMatrix) * normal;
        vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      ${LIGHTING}
      uniform sampler2D uFace;
      uniform vec3 uTint;
      uniform float uShown;
      varying vec3 vPos, vNormal;
      varying vec2 vUv;
      void main() {
        vec3 N = normalize(vNormal), V = normalize(cameraPosition - vPos);
        vec3 c = uTint;
        float shine = 0.0, there = uShown;
        #ifdef PAINTED
        vec4 face = texture2D(uFace, vUv);
        if (face.a < 0.02) discard;
        c = face.rgb / face.a;
        c *= c;
        there *= face.a;
        shine = 1.0;
        #ifndef SHEETING
        // Paint on old wood, with snow blown on along the top and the windward side.
        float grain = texture2D(uNoise, vPos.xz * 0.2 + vUv * vec2(0.4, 2.6)).b;
        c *= 0.82 + 0.3 * grain;
        float drift = (1.0 - vUv.y) * 1.1 + (1.0 - vUv.x) * 0.35;
        float frost = smoothstep(0.34, 0.14, drift + (texture2D(uNoise, vUv * vec2(0.8, 0.5)).r - 0.5) * 0.9);
        c = mix(c, vec3(0.78, 0.84, 0.9), frost * 0.6);
        shine = 1.0 - frost * 0.6;
        #endif
        #endif
        vec3 light = skyLight(vec3(N.x, 0.35, N.z)) + uKey * max(dot(N, uKeyDir), 0.0) + min(carLights(vPos, N), vec3(0.5));
        vec3 toLamp = uCar.xyz + lampOffset(0.0) - vPos;
        float away = length(toLamp);
        // Taken down in the full beam, because the paint throws even stray light straight back at you.
        float back = min(headlights(vec3(vPos.x, uCar.y + 0.35, vPos.z)) * 3.6, 1.5) * pow(max(dot(V, toLamp / away), 0.0), 5.0);
        // An eye used to the dark still reads a board that the beams have just left.
        back = max(back, 0.4 * smoothstep(30.0, 10.0, away));
        #ifdef SHEETING
        // Road-sign sheeting still glows when the lamps have nearly passed it. The eye also corrects its yellow for blue light.
        light = mix(light, vec3(dot(light, vec3(0.25, 0.5, 0.25))) * 1.7, 0.75);
        back = max(min(back, 1.1), 0.8 * smoothstep(17.0, 7.0, away));
        #endif
        gl_FragColor = finish(throughHaze(c * light + c * back * shine * vec3(1.0, 0.93, 0.8), vPos), there);
        ${END}
      }`,
  });
}

function pictureOf(width: number, height: number, scale: number): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 8;
  return texture;
}

/** What boards and signs have in common once they're built. */
function standing(object: Group, shown: IUniform<number>, dispose: () => void) {
  object.traverse((o) => { o.renderOrder = 5; });
  return {
    object,
    stand(x: number, y: number, ground: number, heading: number) {
      object.position.set(x, ground, -y);
      object.rotation.y = Math.atan2(-Math.cos(heading), Math.sin(heading));
    },
    show(amount: number) {
      shown.value = amount;
      object.visible = amount > 0.01;
    },
    dispose() {
      object.removeFromParent();
      object.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); });
      dispose();
    },
  };
}

export function makeBoard(world: Record<string, IUniform>, style: BoardStyle): Board {
  const { width, height, up } = style, scale = Math.min(SHARP, 1400 / width), texture = pictureOf(width, height, scale);
  const shown = { value: 1 };
  const face = roadsidePaint(world, shown, WOOD, texture), timber = roadsidePaint(world, shown, WOOD), snow = roadsidePaint(world, shown, SNOW);

  const object = new Group();
  const front = new Mesh(new PlaneGeometry(width, height).translate(0, up + height / 2, 0.026), face);
  const planks = new BoxGeometry(width, height, 0.045).translate(0, up + height / 2, 0);
  // The painted face covers the front. Left in, the wood behind it would flicker through from far away.
  planks.setIndex([...planks.getIndex()!.array].filter((_, i) => i < 24 || i >= 30));
  const body = new Mesh(planks, timber);
  object.add(front, body);
  for (const side of [-1, 1]) object.add(new Mesh(new BoxGeometry(0.1, up + height + 0.5, 0.1).translate(side * width * 0.36, (up + height) / 2 - 0.35, -0.07), timber));
  // A loaf of snow along the top edge.
  object.add(new Mesh(sheet(40, 8, (u, v) => {
    const x = (u - 0.5) * (width + 0.04), a = Math.PI * v, ends = Math.min(1, Math.min(u, 1 - u) * 14) ** 0.5;
    const lump = 0.11 * ends * (0.8 + 0.25 * Math.sin(x * 4.1 + 1) + 0.12 * Math.sin(x * 11));
    return [x, up + height - 0.012 + Math.sin(a) * lump, -Math.cos(a) * -0.085];
  }), snow));
  let said = '';
  return {
    ...standing(object, shown, () => { for (const m of [face, timber, snow, texture]) m.dispose(); }),
    say(words) {
      if (words === said) return;
      said = words;
      draw(texture.image as HTMLCanvasElement, words.toUpperCase().split('\n'), style, scale);
      texture.needsUpdate = true;
    },
  };
}

/** A big yellow warning sign. The line under the words goes on a plate of its own. */
const DIAMOND = 1.36, ACROSS = 2.1, TALL = 2.78, LOW = 0.2;

export function makeDiamond(world: Record<string, IUniform>): Board {
  const texture = pictureOf(ACROSS, TALL, SHARP * 0.9), shown = { value: 1 };
  const face = roadsidePaint(world, shown, STEEL, texture, true), steel = roadsidePaint(world, shown, STEEL);
  const object = new Group();
  object.add(
    new Mesh(new PlaneGeometry(ACROSS, TALL).translate(0, LOW + TALL / 2, 0.03), face),
    new Mesh(new BoxGeometry(0.09, LOW + TALL - 0.3, 0.06).translate(0, (LOW + TALL) / 2 - 0.4, -0.02), steel),
  );
  let said = '';
  return {
    ...standing(object, shown, () => { for (const m of [face, steel, texture]) m.dispose(); }),
    say(words) {
      if (words === said) return;
      said = words;
      drawDiamond(texture.image as HTMLCanvasElement, words.toUpperCase().split('\n'));
      texture.needsUpdate = true;
    },
  };
}

/** Two words on the diamond, and a distance on the plate below when there is a third line. */
function drawDiamond(canvas: HTMLCanvasElement, [first, second, plate]: string[]) {
  const g = canvas.getContext('2d')!, k = canvas.width / ACROSS, half = DIAMOND / Math.SQRT2, middle = half + 0.1;
  const YELLOW = '#f7b500', INK = '#0d0c0a';
  const write = (words: string, size: number, down: number, room: number) => {
    let at = size * 100;
    for (; at > 8; at -= 1) {
      g.font = `800 ${at}px ${FONT}`;
      if (g.measureText(words).width < room * 100) break;
    }
    g.fillText(words, 0, down * 100 + at * 0.355);
  };
  g.setTransform(k, 0, 0, k, 0, 0);
  g.clearRect(0, 0, ACROSS, TALL);
  g.translate(ACROSS / 2, 0);
  g.textAlign = 'center';

  g.save();
  g.translate(0, middle);
  g.rotate(Math.PI / 4);
  g.fillStyle = YELLOW;
  g.beginPath();
  g.roundRect(-DIAMOND / 2, -DIAMOND / 2, DIAMOND, DIAMOND, 0.1);
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 0.028;
  g.beginPath();
  g.roundRect(-DIAMOND / 2 + 0.05, -DIAMOND / 2 + 0.05, DIAMOND - 0.1, DIAMOND - 0.1, 0.07);
  g.stroke();
  // Snow caught along the two upper edges.
  g.fillStyle = '#e9eff6';
  for (const side of [0, 1]) {
    g.save();
    if (side) g.transform(0, 1, 1, 0, 0, 0);
    g.beginPath();
    g.moveTo(-DIAMOND / 2, -DIAMOND / 2);
    for (let i = 0; i <= 30; i++) {
      const x = -DIAMOND / 2 + (i / 30) * DIAMOND * 0.82, thin = 1 - (i / 30) ** 2;
      g.lineTo(x, -DIAMOND / 2 + 0.015 + (0.045 + 0.02 * Math.sin(i * 1.3 + side) + 0.014 * Math.sin(i * 2.9)) * thin);
    }
    g.fill();
    g.restore();
  }
  g.restore();

  g.fillStyle = INK;
  g.save();
  g.translate(0, middle);
  g.scale(0.01, 0.01);
  write(first, 0.33, -0.155, 1.1);
  write(second, 0.33, 0.185, 1.2);
  g.restore();
  if (!plate) return;

  const top = middle + half - 0.02, wide = 1.24, high = 0.56;
  g.fillStyle = YELLOW;
  g.beginPath();
  g.roundRect(-wide / 2, top, wide, high, 0.07);
  g.fill();
  g.lineWidth = 0.024;
  g.beginPath();
  g.roundRect(-wide / 2 + 0.04, top + 0.04, wide - 0.08, high - 0.08, 0.045);
  g.stroke();
  g.fillStyle = INK;
  g.translate(0, top + high / 2);
  g.scale(0.01, 0.01);
  write(plate, 0.39, 0, wide - 0.2);
}

function draw(canvas: HTMLCanvasElement, lines: string[], { width, height, paint, ink }: BoardStyle, scale: number) {
  const g = canvas.getContext('2d')!;
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.fillStyle = paint;
  g.fillRect(0, 0, width, height);
  g.strokeStyle = g.fillStyle = ink;
  const rim = height * 0.035;
  g.lineWidth = rim * 0.6;
  g.strokeRect(rim * 1.3, rim * 1.3, width - rim * 2.6, height - rim * 2.6);
  g.textAlign = 'center';
  // Canvas type is set in whole pixels, so letters are drawn at a hundred times their size in metres.
  let size = (height * 0.76) / lines.length / 0.98;
  g.scale(0.01, 0.01);
  for (; size > 0.1; size -= 0.01) {
    g.font = `800 ${size * 100}px ${FONT}`;
    if (lines.every((line) => g.measureText(line).width / 100 < width * 0.87)) break;
  }
  const step = size * 0.98;
  lines.forEach((line, i) => g.fillText(line, width * 50, (height / 2 + (i - (lines.length - 1) / 2) * step + size * 0.355) * 100));
}
