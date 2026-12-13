import { BufferAttribute, BufferGeometry, CircleGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh } from 'three';
import { F, STRIDE, type CarState, type Drive } from '../../sim/types';
import { pastEdge, type Ground } from '../ground/heights';
import { besideCar } from '../ground/path';
import { noise2, smoothstep } from '../random';
import { END, type Shade } from '../shade';

/** The part of a car's state that leaves marks. */
export type Moving = Pick<CarState, 't' | 'x' | 'y' | 'psi' | 'u' | 'v' | 'r' | 'steer' | 's' | 'n'>;

/**
 * What a moving car leaves behind: tyre tracks, and snow thrown up by sliding wheels. Everything
 * carries the time it was made, so showing any moment, earlier or later, is one number.
 */
export interface Trace {
  tracks: Mesh;
  spray: Mesh;
  /** Add the next moment of a drive. */
  add(state: Moving): void;
  /** Forget everything after a moment, so a drive can go on differently from there. */
  cutAfter(t: number): void;
  clear(): void;
}

/** Runs through a recorded drive, one moment after another. The state is the same object every time. */
export function replay(drive: Drive, each: (state: Moving) => void) {
  const { data } = drive, state: Moving = { t: 0, x: 0, y: 0, psi: 0, u: 0, v: 0, r: 0, steer: 0, s: 0, n: 0 };
  for (let f = 0; f < drive.frames; f++) {
    const o = f * STRIDE;
    state.t = f * drive.dt;
    for (const k of ['x', 'y', 'psi', 'u', 'v', 'r', 'steer', 's', 'n'] as const) state[k] = data[o + F[k]];
    each(state);
  }
}

const SAMPLES = 2048;
const PUFFS = 2048;
const SPACING = 0.22;
const LIFE = 1.9;
/** Puffs per second from a wheel that throws as much as it can. Their area on screen is what spray costs. */
const RATE = 42;
/** Wheels: forward and sideways from the centre of mass. */
const WHEELS = [[1.2, 0.79], [1.2, -0.79], [-1.5, 0.79], [-1.5, -0.79]];

export function makeTrace(shade: Shade, ground: () => Ground | null, grip: () => number): Trace {
  // ---- tracks: two edges for each of four wheels, per sample ----
  const strip = new BufferGeometry();
  const position = new BufferAttribute(new Float32Array(SAMPLES * 8 * 3), 3).setUsage(DynamicDrawUsage);
  /** time, distance, sliding, metres past the paved edge */
  const mark = new BufferAttribute(new Float32Array(SAMPLES * 8 * 4).fill(1e9), 4).setUsage(DynamicDrawUsage);
  const side = new Float32Array(SAMPLES * 8);
  const index = new Uint32Array((SAMPLES - 1) * 4 * 6);
  for (let i = 0; i < SAMPLES; i++) for (let w = 0; w < 4; w++) {
    const v = i * 8 + w * 2;
    side[v] = -1;
    side[v + 1] = 1;
    if (i < SAMPLES - 1) index.set([v, v + 8, v + 1, v + 1, v + 8, v + 9], (i * 4 + w) * 6);
  }
  strip.setAttribute('position', position);
  strip.setAttribute('mark', mark);
  strip.setAttribute('side', new BufferAttribute(side, 1));
  strip.setIndex(new BufferAttribute(index, 1));
  const tracks = new Mesh(strip, trackMaterial(shade));
  tracks.frustumCulled = false;
  tracks.renderOrder = 12;

  // ---- spray ----
  const puffs = new InstancedBufferGeometry();
  // Eight corners instead of four: a fifth less area to fill.
  const disc = new CircleGeometry(1.08, 8);
  puffs.setIndex(disc.index);
  puffs.setAttribute('position', disc.getAttribute('position'));
  /** where and when it left the tyre */
  const birth = new InstancedBufferAttribute(new Float32Array(PUFFS * 4).fill(1e9), 4).setUsage(DynamicDrawUsage);
  /** its speed, and how much snow it carries */
  const throw_ = new InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4).setUsage(DynamicDrawUsage);
  puffs.setAttribute('birth', birth);
  puffs.setAttribute('speed', throw_);
  puffs.instanceCount = 0;
  const spray = new Mesh(puffs, sprayMaterial(shade));
  spray.frustumCulled = false;
  spray.renderOrder = 25;

  let cursor = 0, used = 0, puffCursor = 0, distance = 0, dice = 0;
  let lastX = NaN, lastY = NaN, lastT = -Infinity;
  const spot = { s: 0, n: 0 };
  const chance = () => noise2(++dice * 1.37, 0.5, 3) * 0.5 + 0.5;

  function add(m: Moving) {
    const g = ground();
    if (!g) return;
    const c = Math.cos(m.psi), q = Math.sin(m.psi);
    const step = Math.hypot(m.x - lastX, m.y - lastY);
    const dt = Math.min(0.1, Math.max(0, m.t - lastT));
    const mark_ = !(step < SPACING);
    if (mark_) {
      distance += Number.isFinite(step) ? Math.min(step, 5) : 0;
      lastX = m.x;
      lastY = m.y;
    }
    lastT = m.t;
    const snowy = 1 - smoothstep(0.5, 0.7, grip());
    const i = cursor % SAMPLES;
    for (let w = 0; w < 4; w++) {
      const [ahead, aside] = WHEELS[w];
      const front = w < 2;
      const x = m.x + c * ahead - q * aside, y = m.y + q * ahead + c * aside;
      const { s, n } = besideCar(g.path, m, ahead, aside, spot), past = pastEdge(g.path, n);
      // Speed of this wheel over the ground, in the car's frame, then how much of it is sideways to the tyre.
      const fx = m.u - m.r * aside, fy = m.v + m.r * ahead, a = front ? m.steer : 0;
      const slide = Math.abs(-fx * Math.sin(a) + fy * Math.cos(a));
      const speed = Math.hypot(fx, fy);
      const dx = (c * fx - q * fy) / (speed || 1), dy = (q * fx + c * fy) / (speed || 1);
      if (mark_) {
        const half = 0.1 + 0.07 * Math.min(1, slide / Math.max(speed, 3));
        for (const e of [-1, 1]) {
          const v = i * 8 + w * 2 + (e > 0 ? 1 : 0);
          const ex = x - dy * half * e, ey = y + dx * half * e;
          position.setXYZ(v, ex, g.on(s, n, ex, ey) + 0.014 + 0.02 * smoothstep(0, 0.6, past), -ey);
          mark.setXYZW(v, m.t, distance, Math.min(1, slide / 4), past);
        }
      }
      // Sliding rubber throws snow; deep snow at the side throws far more.
      const plough = smoothstep(0.1, 1, past) * Math.min(1, speed / 5);
      const amount = Math.max(smoothstep(0.7, 5, slide) * snowy, plough);
      let born = amount * dt * RATE;
      for (born += chance() * 0.98; born >= 1; born--) {
        const p = puffCursor++ % PUFFS;
        const out = Math.sign(fy || 1), r1 = chance(), r2 = chance(), r3 = chance(), back = r1 * dt * speed;
        birth.setXYZW(p, x - dx * back + (r2 - 0.5) * 0.3, g.on(s, n, x, y) + 0.05, -(y - dy * back + (r3 - 0.5) * 0.3), m.t - r1 * dt);
        const carry = 0.3 + r2 * 0.4, fling = (0.6 + r3 * 1.8) * (0.4 + slide * 0.14 + plough * 1.4);
        throw_.setXYZW(
          p,
          dx * speed * carry + -q * out * fling * 0.5 + (r1 - 0.5) * 1.2,
          (0.5 + r1 * 1.5) * (0.5 + amount * 1.1 + plough * 1.5),
          -(dy * speed * carry + c * out * fling * 0.5 + (r2 - 0.5) * 1.2),
          (0.35 + 0.65 * r3) * (0.4 + 0.6 * amount),
        );
      }
    }
    if (mark_) {
      cursor++;
      used = Math.min(SAMPLES, used + 1);
      // Hide the join between the newest mark and the oldest one after it.
      const after = cursor % SAMPLES;
      for (let v = after * 8; v < after * 8 + 8; v++) mark.setX(v, 1e9);
    }
  }

  function flush() {
    position.needsUpdate = mark.needsUpdate = birth.needsUpdate = throw_.needsUpdate = true;
    puffs.instanceCount = Math.min(PUFFS, puffCursor);
  }

  return {
    tracks,
    spray,
    add(m) {
      add(m);
      flush();
    },
    cutAfter(t) {
      while (used > 0 && mark.getX(((cursor - 1) % SAMPLES) * 8) > t) {
        cursor--;
        used--;
        for (let v = (cursor % SAMPLES) * 8, end = v + 8; v < end; v++) mark.setX(v, 1e9);
      }
      for (let p = 0; p < PUFFS; p++) if (birth.getW(p) > t) birth.setW(p, 1e9);
      lastX = lastY = NaN;
      lastT = t;
      flush();
    },
    clear() {
      cursor = used = puffCursor = distance = dice = 0;
      lastX = lastY = NaN;
      lastT = -Infinity;
      (mark.array as Float32Array).fill(1e9);
      (birth.array as Float32Array).fill(1e9);
      flush();
    },
  };
}

function trackMaterial(shade: Shade) {
  return shade.material({
    transparent: true,
    depthWrite: false,
    side: 2,
    vertexShader: /* glsl */ `
      attribute vec4 mark;
      attribute float side;
      varying vec3 vPos;
      varying vec4 vMark;
      varying float vSide;
      void main() {
        vPos = position;
        vMark = mark;
        vSide = side;
        mat4 m = projectionMatrix * viewMatrix;
        gl_Position = m * vec4(position, 1.0);
        // Same place on screen, a little nearer in depth, so lumps in the snow don't swallow it.
        vec3 toEye = cameraPosition - position;
        vec4 q = m * vec4(position + toEye * min(0.3, (0.06 + 0.16 * smoothstep(0.0, 0.6, mark.w)) / length(toEye)), 1.0);
        gl_Position.z = q.z / max(q.w, 0.01) * gl_Position.w;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vPos;
      varying vec4 vMark;
      varying float vSide;
      uniform float uNow, uGrip;
      void main() {
        if (vMark.x > uNow) discard;
        // Not under the car itself, where the wheels have sunk below the snow the mark lies on.
        vec2 q = abs(inCar(vPos));
        if (vMark.w > 0.0 && uCar.w > 0.0 && q.x < 1.85 && q.y < 0.93) discard;
        vec2 w = vPos.xz;
        float grit = texture2D(uNoise, w * 1.9).r, coarse = texture2D(uNoise, w * 0.31).r;
        float deep = smoothstep(0.0, 0.5, vMark.w);
        float dry = smoothstep(0.52, 0.72, uGrip) * (1.0 - deep);
        float ice = (1.0 - smoothstep(0.14, 0.24, uGrip)) * (1.0 - deep);
        float slide = vMark.z;
        float edge = 1.0 - smoothstep(0.35 + 0.4 * grit, 1.0, abs(vSide));
        // Streaks along the way the tyre went.
        float drawn = texture2D(uNoise, vec2(vMark.y * 0.021, vSide * 0.16 + vMark.y * 0.003)).r;
        // Tread blocks, gone once the tyre slides or the pattern is too small to see.
        float fine = fwidth(vMark.y) * 9.0;
        float tread = 0.5 + 0.5 * sin(vMark.y * 56.0 + abs(vSide) * 4.0);
        tread = mix(tread, 0.5, clamp(fine + slide * 1.6, 0.0, 1.0));

        vec3 pressed = vec3(0.4, 0.47, 0.57) * (0.82 + 0.36 * tread);
        vec3 scraped = vec3(0.66, 0.72, 0.79);
        vec3 c = mix(pressed, scraped, ice * 0.9);
        c = mix(c, vec3(0.012), dry);
        // Half-cleared roads are mostly bare where tyres run, so there is little left to mark.
        float left = 1.0 - 0.8 * smoothstep(0.36, 0.48, uGrip);
        float a = mix((0.62 + 0.2 * slide) * left, (0.06 + 0.42 * slide) * smoothstep(0.36, 0.66, drawn * 0.75 + grit * 0.15 + coarse * 0.15 + slide * 0.04), ice);
        a = mix(a, 0.6 * smoothstep(0.15, 0.7, slide) * (0.6 + 0.6 * grit), dry);
        a = mix(a, 0.85, deep);
        vec3 up = vec3(0.0, 1.0, 0.0);
        vec2 car = carShadow(vPos);
        vec3 light = skyLight(up) * car.x * mix(1.0, 0.72, deep) + uKey * max(uKeyDir.y, 0.0) * treeShadow(vPos) * car.y * 0.9 + carLights(vPos, up) + houseLight(vPos, up);
        gl_FragColor = finish(throughHaze(c * light, vPos), a * edge);
        ${END}
      }`,
  });
}

function sprayMaterial(shade: Shade) {
  return shade.material({
    lightOnce: true,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 birth, speed;
      uniform float uNow;
      varying vec2 vAt, vSeed;
      varying vec4 vColor;
      varying float vClear;
      void main() {
        vSeed = fract(birth.xz * 3.7 + birth.w);
        float age = uNow - birth.w, life = age / (${LIFE.toFixed(1)} * (0.6 + 0.4 * vSeed.y));
        if (life < 0.0 || life > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        // Thrown hard, stopped by the air, then drifting down.
        float left = exp(-age * 2.4);
        vec3 p = birth.xyz + speed.xyz * (1.0 - left) / 2.4;
        p.y = max(birth.y, p.y - 0.42 * age * age);
        vec4 v = viewMatrix * vec4(p, 1.0);
        // Never more than a small part of the picture, however close it comes.
        float size = min((0.16 + 0.75 * sqrt(life)) * (0.7 + 0.6 * vSeed.x), -v.z * 0.17 / projectionMatrix[1][1]);
        // Drawn out along its way while it is fast.
        vec2 going = (viewMatrix * vec4(speed.xyz * left, 0.0)).xy;
        float fast = length(going);
        vec2 way = fast > 0.1 ? going / fast : vec2(1.0, 0.0);
        vec2 corner = way * position.x * (size + min(fast * 0.05, size * 1.2)) + vec2(-way.y, way.x) * position.y * size;
        // Upright ones would be cut off in a straight line by the ground, so they sit higher and thin out towards it.
        vec2 upright = viewMatrix[1].xy;
        float tall = size * length(upright);
        v.xyz += viewMatrix[1].xyz * tall * 0.4;
        v.xy += corner;
        vClear = (p.y - birth.y + 0.4 * tall + dot(corner, upright) + 0.02) / (0.7 * tall + 0.02);
        vAt = position.xy;
        vec3 up = vec3(0.0, 1.0, 0.0);
        vec3 c = vec3(0.9, 0.93, 0.97) * (skyLight(up) + uKey * 0.5 + WARM * headlights(p) * 1.2 + carLights(p, up) * 0.35);
        vColor = vec4(throughHaze(c, p), speed.w * smoothstep(0.0, 0.05, life) * pow(1.0 - life, 1.4) * smoothstep(0.3, 1.5, -v.z));
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt, vSeed;
      varying vec4 vColor;
      varying float vClear;
      void main() {
        float r = dot(vAt, vAt);
        // One look at the noise: its clouds make the ragged body, its grain the crumbs.
        vec4 t = texture2D(uNoise, vAt * 0.4 + vSeed);
        float body = smoothstep(1.0, -0.2, r + (t.r - 0.5) * 2.6), crumbs = smoothstep(0.5, 0.72, t.b);
        float a = vColor.a * max(0.0, 1.0 - r) * smoothstep(0.0, 1.0, vClear) * (body * 0.85 + crumbs * 0.5);
        if (a < 0.004) discard;
        gl_FragColor = finish(vColor.rgb, min(a, 0.9));
        ${END}
      }`,
  });
}
