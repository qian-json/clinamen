import { CanvasTexture, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, Shape, ShapeGeometry, type BufferGeometry, type ShaderMaterial } from 'three';
import { Solid } from './props/solid';
import { END, type Shade } from './shade';

export interface SignFace {
  /** The diamond shows a bending arrow, or words. A line break starts a new line. */
  arrow?: 'left' | 'right';
  words?: string;
  /** The small plate underneath: "25 MPH", "300 FT". Leave it out for no plate. */
  plate?: string;
}

export interface Sign {
  object: Group;
  /** Change what it says. Redraws only when something is different. */
  set(face: SignFace): void;
  dispose(): void;
}

const FONT = '"Overpass Variable", Overpass, "Highway Gothic", "Arial Narrow", Arial, sans-serif';
const YELLOW = '#f7b500';
const INK = '#0d0c0a';
/** Pixels across the diamond's square, and for the plate below it in the same picture. */
const SIDE = 1024, PLATE_W = 1024, PLATE_H = 640;
const WIDE = 1.02, PLATE = { w: 0.8, h: 0.5 };
const MIDDLE = 2.35;

/** A rounded rectangle centred on a point, turned by `turn`, with picture coordinates for a region of the texture. */
function panel(w: number, h: number, r: number, turn: number, up: number, v0: number, v1: number): BufferGeometry {
  const s = new Shape(), x = w / 2, y = h / 2;
  s.moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false).lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false).lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  const g = new ShapeGeometry(s, 6);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / w + 0.5, v0 + (uv.getY(i) / h + 0.5) * (v1 - v0));
  return g.rotateZ(turn).translate(0, up, 0);
}

/**
 * A real road sign: yellow diamond on a steel post, with an optional plate. It faces its own +x, so
 * turn it towards the driver. The stage's `addSign` places it on the verge for you.
 */
export function makeSign(shade: Shade, solid: ShaderMaterial, face: SignFace): Sign {
  const canvas = document.createElement('canvas');
  canvas.width = SIDE;
  canvas.height = SIDE + PLATE_H;
  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;

  const split = PLATE_H / canvas.height;
  const material = shade.material({
    own: { uFace: { value: texture } },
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
      uniform sampler2D uFace;
      varying vec3 vPos, vNormal;
      varying vec2 vUv;
      void main() {
        vec3 c = texture2D(uFace, vUv).rgb;
        c *= c;
        vec3 N = normalize(vNormal), V = normalize(cameraPosition - vPos);
        float frost = smoothstep(0.6, 0.8, texture2D(uNoise, vUv * vec2(0.35, 0.5) + 0.2).r * 0.7 + texture2D(uNoise, vUv * 2.1).b * 0.3) * 0.4 * uWinter;
        vec3 albedo = mix(c, vec3(0.8, 0.85, 0.9), frost);
        vec3 light = skyLight(vec3(N.x, 0.35, N.z)) * 1.1 + uKey * max(dot(N, uKeyDir), 0.0) + carLights(vPos, N);
        // The eye knows this yellow and corrects for blue light, so the picture does too.
        light = mix(light, vec3(dot(light, vec3(0.25, 0.5, 0.25))) * 1.7, 0.75);
        // Sign sheeting sends headlights straight back to the driver.
        vec3 toLamp = normalize(uCar.xyz + lampOffset(0.0) - vPos);
        float back = headlights(vPos + vec3(0.0, -1.5, 0.0)) * 5.0 * pow(max(dot(V, toLamp), 0.0), 5.0);
        gl_FragColor = finish(throughHaze(albedo * light + c * back, vPos), 1.0);
        ${END}
      }`,
  });

  const object = new Group();
  const diamond = new Mesh(panel(WIDE, WIDE, 0.07, Math.PI / 4, MIDDLE, split, 1).rotateY(Math.PI / 2), material);
  const plate = new Mesh(panel(PLATE.w, PLATE.h, 0.045, 0, MIDDLE - 0.72 - PLATE.h / 2 - 0.05, 0, split).rotateY(Math.PI / 2), material);
  const posts = new Map<boolean, Mesh>();
  for (const withPlate of [false, true]) {
    const s = new Solid().at(0, 0, 0, 0);
    s.box(-0.05, 0, 1.45, 0.05, 0.07, 3.3, { color: '#6d757b', metal: 0.6 });
    const d = WIDE / Math.SQRT2 - 0.03, bare = { color: '#7d858b', metal: 0.5 };
    s.face([[-0.008, 0, MIDDLE - d], [-0.008, -d, MIDDLE], [-0.008, 0, MIDDLE + d], [-0.008, d, MIDDLE]], bare);
    if (withPlate) s.box(-0.012, 0, MIDDLE - 0.72 - PLATE.h / 2 - 0.05, 0.008, PLATE.w - 0.02, PLATE.h - 0.02, bare);
    // Snow caught along the two upper edges. It melts down to a thin rim.
    const snow = { color: '#e3e9f0', bare: bare.color, metal: 0.5 };
    for (const side of [-1, 1]) {
      const a = [0, 0, MIDDLE + d + 0.005], b = [0, side * d * 0.72, MIDDLE + d * 0.28];
      const lift = (p: number[], up: number, x: number) => [x, p[1], p[2] + up, up + 0.02];
      const front = [lift(b, 0, 0.018), lift(b, 0.03, 0.018), lift(a, 0.075, 0.018), lift(a, 0, 0.018)];
      const rear = front.map((p) => [-0.06, p[1], p[2], p[3]]);
      s.face(front, snow).face(rear, snow).face([front[1], rear[1], rear[2], front[2]], snow);
    }
    const mesh = new Mesh(s.build(), solid);
    posts.set(withPlate, mesh);
    object.add(mesh);
  }
  object.add(diamond, plate);

  let shown = '', gone = false;
  const sign: Sign = {
    object,
    set(next) {
      const key = JSON.stringify(next);
      if (key === shown || gone) return;
      shown = key;
      draw(canvas, next);
      texture.needsUpdate = true;
      plate.visible = !!next.plate;
      posts.get(true)!.visible = !!next.plate;
      posts.get(false)!.visible = !next.plate;
    },
    dispose() {
      gone = true;
      object.removeFromParent();
      object.traverse((o) => o instanceof Mesh && o.geometry.dispose());
      material.dispose();
      texture.dispose();
    },
  };
  sign.set(face);
  // Draw again once the road-sign typeface has arrived.
  if (document.fonts && !document.fonts.check(`800 64px ${FONT}`)) {
    void document.fonts.load(`800 64px ${FONT}`).then(() => {
      const now = shown;
      if (gone) return;
      shown = '';
      sign.set(JSON.parse(now));
    });
  }
  return sign;
}

function draw(canvas: HTMLCanvasElement, { arrow, words, plate }: SignFace) {
  const g = canvas.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = YELLOW;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.strokeStyle = g.fillStyle = INK;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.lineWidth = 17;
  g.beginPath();
  g.roundRect(30, 30, SIDE - 60, SIDE - 60, 52);
  g.stroke();

  g.save();
  // The panel is turned 45 degrees, so the picture is drawn turned back.
  g.translate(SIDE / 2, SIDE / 2);
  g.rotate(Math.PI / 4);
  if (words) {
    const lines = words.toUpperCase().split('\n');
    const size = fit(g, lines, (line, at) => {
      const off = Math.abs((line - (lines.length - 1) / 2) * at * 1.02) + at * 0.36;
      return 2 * (SIDE * 0.645 - off);
    }, 250);
    lines.forEach((t, i) => g.fillText(t, 0, (i - (lines.length - 1) / 2) * size * 1.02 + size * 0.35));
  } else {
    g.scale(arrow === 'left' ? -1 : 1, 1);
    g.lineWidth = 104;
    g.beginPath();
    g.moveTo(-104, 400);
    g.lineTo(-104, 150);
    g.bezierCurveTo(-104, -40, -60, -100, 72, -176);
    g.stroke();
    g.translate(72, -176);
    g.rotate(Math.atan2(-76, 132));
    g.beginPath();
    g.moveTo(228, 0);
    g.lineTo(-18, -158);
    g.lineTo(-18, 158);
    g.fill();
  }
  g.restore();

  if (!plate) return;
  const top = SIDE;
  g.lineWidth = 17;
  g.beginPath();
  g.roundRect(26, top + 26, PLATE_W - 52, PLATE_H - 52, 46);
  g.stroke();
  const [big, ...rest] = plate.toUpperCase().split(/[\n ]+/);
  if (rest.length === 1 && /^\d+$/.test(big)) {
    // A number with a small unit under it, like an advisory speed.
    g.font = `800 400px ${FONT}`;
    g.fillText(big, PLATE_W / 2, top + 372);
    g.font = `800 168px ${FONT}`;
    g.fillText(rest[0], PLATE_W / 2, top + 552);
  } else {
    const lines = plate.toUpperCase().split('\n');
    const size = fit(g, lines, () => PLATE_W - 150, lines.length > 1 ? 225 : 330);
    lines.forEach((t, i) => g.fillText(t, PLATE_W / 2, top + PLATE_H / 2 + (i - (lines.length - 1) / 2) * size * 1.05 + size * 0.35));
  }
}

/** Largest type size at which every line fits the room it has. */
function fit(g: CanvasRenderingContext2D, lines: string[], room: (line: number, size: number) => number, most: number): number {
  let size = most;
  for (; size > 40; size -= 6) {
    g.font = `800 ${size}px ${FONT}`;
    if (lines.every((t, i) => g.measureText(t).width <= room(i, size))) break;
  }
  return size;
}
