import { BufferAttribute, BufferGeometry, Color, DoubleSide, type ShaderMaterial } from 'three';
import { END, type Shade } from '../shade';
import { CAST } from '../shadows';

/**
 * How a surface behaves: snow that settles on top of it, light thrown straight back, its own glow, metal.
 * `bare` is its colour once the snow has gone, for things that are snow or wear a blanket of it.
 */
export interface Finish { color: string; bare?: string; snow?: number; reflector?: number; glow?: number; metal?: number }

/** `sinks` is how far the ground under it goes down when the snow melts. */
interface Frame { x: number; y: number; h: number; turn: number; sinks?: number }

/**
 * Builds all the hand-made things beside the road into a single mesh, so the rail, posts, poles and
 * house together cost one draw call. Inside `at(...)`, x is forward, y is left and h is up. A corner may have
 * a fourth number: how far it comes down when the snow melts, for the top of a layer of snow.
 */
export class Solid {
  private position: number[] = [];
  private normal: number[] = [];
  private color: number[] = [];
  private finish: number[] = [];
  private bare: number[] = [];
  private index: number[] = [];
  private frame: Frame = { x: 0, y: 0, h: 0, turn: 0 };
  private paint = new Color();

  at(x: number, y: number, h: number, turn: number, sinks = 0): this {
    this.frame = { x, y, h, turn, sinks };
    return this;
  }

  private vertex(p: number[], n: number[], f: Finish): number {
    const { x, y, h, turn } = this.frame, c = Math.cos(turn), s = Math.sin(turn);
    this.position.push(x + p[0] * c - p[1] * s, h + p[2], -(y + p[0] * s + p[1] * c));
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    this.normal.push((n[0] * c - n[1] * s) / l, n[2] / l, -(n[0] * s + n[1] * c) / l);
    this.paint.set(f.color);
    this.color.push(this.paint.r, this.paint.g, this.paint.b);
    if (f.bare) this.paint.set(f.bare);
    this.bare.push(this.paint.r, this.paint.g, this.paint.b, (this.frame.sinks ?? 0) + (p[3] ?? 0));
    this.finish.push(f.snow ?? 1, f.reflector ?? 0, f.glow ?? 0, f.metal ?? 0);
    return this.position.length / 3 - 1;
  }

  /** A flat face with any number of corners, counter-clockwise seen from the front. */
  face(points: number[][], f: Finish): this {
    const [a, b, c] = points;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const ids = points.map((p) => this.vertex(p, n, f));
    for (let i = 1; i < ids.length - 1; i++) this.index.push(ids[0], ids[i], ids[i + 1]);
    return this;
  }

  /** A box from its middle and its full sizes. */
  box(x: number, y: number, h: number, sx: number, sy: number, sh: number, f: Finish): this {
    const [a, b, c, d, e, g] = [x - sx / 2, x + sx / 2, y - sy / 2, y + sy / 2, h - sh / 2, h + sh / 2];
    this.face([[a, c, g], [b, c, g], [b, d, g], [a, d, g]], f);
    this.face([[a, d, e], [b, d, e], [b, c, e], [a, c, e]], f);
    this.face([[a, c, e], [b, c, e], [b, c, g], [a, c, g]], f);
    this.face([[b, d, e], [a, d, e], [a, d, g], [b, d, g]], f);
    this.face([[b, c, e], [b, d, e], [b, d, g], [b, c, g]], f);
    return this.face([[a, d, e], [a, c, e], [a, c, g], [a, d, g]], f);
  }

  /** An upright round post. */
  post(x: number, y: number, from: number, to: number, r0: number, r1: number, sides: number, f: Finish): this {
    const ring: number[] = [];
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      ring.push(this.vertex([x + c * r0, y + s * r0, from], [c, s, 0], f), this.vertex([x + c * r1, y + s * r1, to], [c, s, 0], f));
    }
    for (let i = 0; i < sides; i++) {
      const k = i * 2;
      this.index.push(ring[k], ring[k + 2], ring[k + 1], ring[k + 1], ring[k + 2], ring[k + 3]);
    }
    const top = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      return [x + Math.cos(a) * r1, y + Math.sin(a) * r1, to];
    });
    return this.face(top, f);
  }

  /** Sweeps an outline (sideways offset, height, and how far that melts down) along a line of frames, smoothly shaded. */
  sweep(line: Frame[], outline: number[][], f: Finish): this {
    const rows = line.map((frame) => {
      this.frame = frame;
      return outline.map((p, i) => {
        const a = outline[Math.max(0, i - 1)], b = outline[Math.min(outline.length - 1, i + 1)];
        return this.vertex([0, ...p], [0, b[1] - a[1], a[0] - b[0]], f);
      });
    });
    for (let r = 0; r < rows.length - 1; r++) {
      for (let i = 0; i < outline.length - 1; i++) {
        const a = rows[r][i], b = rows[r][i + 1], c = rows[r + 1][i], d = rows[r + 1][i + 1];
        this.index.push(a, c, b, b, c, d);
      }
    }
    return this;
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.color), 3));
    g.setAttribute('bare', new BufferAttribute(new Float32Array(this.bare), 4));
    g.setAttribute('finish', new BufferAttribute(new Float32Array(this.finish), 4));
    g.setIndex(this.index);
    return g;
  }
}

/**
 * One material for everything a Solid can be made of. With `falls`, things tip over when a car reaches
 * them. `foot` is the point they turn around, `hit` is when that was and how fast the car came, in x and z.
 */
export function solidMaterial(shade: Shade, falls = false): ShaderMaterial {
  return shade.material({
    side: DoubleSide,
    defines: falls ? { FALLS: '' } : {},
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute vec4 bare, finish;
      uniform float uWinter;
      #ifdef FALLS
      attribute vec3 foot, hit;
      uniform float uNow;
      #endif
      varying vec3 vPos, vNormal, vColor;
      varying vec4 vFinish;
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.0);
        vNormal = mat3(modelMatrix) * normal;
        #ifdef FALLS
        float since = uNow - hit.x;
        if (since > 0.0) {
          // It leans on the front of the car until it lies flat, and is pressed into the ground.
          float speed = length(hit.yz), lean = min(atan(since * speed / 0.3), 1.5), c = cos(lean), s = sin(lean);
          vec3 way = vec3(hit.y, 0.0, hit.z) / speed, r = p.xyz - foot;
          float a = dot(r, way), b = dot(vNormal, way);
          p.xyz += way * (a * c + r.y * s - a);
          p.y += r.y * c - a * s - r.y - 0.2 * s;
          vNormal += way * (b * c + vNormal.y * s - b) + vec3(0.0, vNormal.y * c - b * s - vNormal.y, 0.0);
        }
        #endif
        p.y -= bare.w * (1.0 - uWinter);
        vPos = p.xyz;
        vColor = mix(bare.rgb, color, uWinter);
        vFinish = finish;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vPos, vNormal, vColor;
      varying vec4 vFinish;
      void main() {
        vec3 V = normalize(cameraPosition - vPos);
        vec3 N = normalize(vNormal);
        if (!gl_FrontFacing) N = -N;
        float grain = texture2D(uNoise, vec2(vPos.x + vPos.z, vPos.y * 0.3) * 0.7).b;
        float lie = smoothstep(0.35, 0.6, N.y + (grain - 0.5) * 0.3) * vFinish.x;
        // Rime on the side the wind came from.
        lie = max(lie, smoothstep(0.72, 1.05, grain * 0.45 + 0.8 * dot(N.xz, vec2(0.83, 0.55))) * 0.6 * vFinish.x);
        lie *= smoothstep(grain * 0.6, grain * 0.6 + 0.4, uWinter);
        vec3 albedo = mix(vColor * (0.75 + 0.5 * grain) * (1.0 - 0.35 * uWet), vec3(0.84, 0.88, 0.93), lie);
        vec3 direct = uKey * max(vec3(0.0), (dot(N, uKeyDir) + vec3(0.04, 0.05, 0.08)) / 1.06);
        vec3 c = albedo * (skyLight(N) + direct + carLights(vPos, N) + houseLight(vPos, N) * (1.0 - vFinish.z));
        if (vFinish.w > 0.0) {
          vec3 R = reflect(-V, N);
          c = mix(c, skyColor(vec3(R.x, abs(R.y), R.z)) * 0.8, 0.35 * vFinish.w * (1.0 - lie));
          c += uKey * vFinish.w * pow(max(dot(R, uKeyDir), 0.0), 30.0) * 0.6;
        }
        if (uWet > 0.0) {
          // Wet things shine at a flat angle, roofs most of all.
          vec3 R = reflect(-V, N);
          c = mix(c, skyColor(vec3(R.x, abs(R.y), R.z)), uWet * (0.04 + 0.5 * pow(1.0 - max(dot(N, V), 0.0), 4.0)) * max(N.y, 0.25));
        }
        if (vFinish.y > 0.0) {
          vec3 toLamp = normalize(uCar.xyz + lampOffset(0.0) - vPos);
          c += vColor * headlights(vPos) * vFinish.y * 26.0 * pow(max(dot(V, toLamp), 0.0), 6.0);
        }
        c += vColor * vFinish.z * uWindows * 3.2;
        gl_FragColor = finish(throughHaze(c, vPos), 1.0);
        ${END}
      }`,
  });
}

/** The same shapes as the sun sees them. `foot` is the level the shadow falls on. */
export function solidShadow(shade: Shade): ShaderMaterial {
  return shade.material({
    side: DoubleSide,
    vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `void main() { float height = 1.5; ${CAST} }`,
  });
}
