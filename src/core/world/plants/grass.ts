import { BufferAttribute, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, type PerspectiveCamera, Vector3, type DataTexture } from 'three';
import type { Ground } from '../ground/heights';
import { MEADOW } from '../ground/meadow';
import { headingAt } from '../ground/path';
import { columnAt, NOWHERE, TOWN_STEP } from '../ground/ribbon';
import { random, smoothstep } from '../random';
import { END, type Shade } from '../shade';

/**
 * Real blades of grass beside the road, around wherever the camera is. A tuft belongs to no fixed place: it
 * wraps around within a window that slides along the road, and looks up in the strip map where that puts it.
 */
export interface Grass {
  mesh: Mesh;
  /** Where it stands from now on. */
  plant(ground: Ground, strip: DataTexture): void;
  update(camera: PerspectiveCamera, winter: number): void;
}

/**
 * Windows: metres along the road, share of all tufts, how much bigger they grow than the ones up close, and how far past
 * the edge of the road they start and end. The last one is the open field, seen flat from a low camera.
 */
const WINDOWS = [[26, 0.37, 1, 0.12, 15.8], [66, 0.3, 1.25, 0.12, 15.8], [150, 0.19, 1.7, 0.12, 15.8], [92, 0.14, 2.1, 15, 46]];
const BLADES = 6;
/** From this high up a blade is too small to see, and the ground alone does it. */
const TOO_HIGH = 34;

export function makeGrass(shade: Shade, most: number): Grass {
  const g = new InstancedBufferGeometry(), rnd = random(404);
  const blade: number[] = [], index: number[] = [];
  for (let k = 0; k < BLADES; k++) {
    const v = blade.length / 3;
    // Side, height, and which blade.
    for (const [x, y] of [[-1, 0], [1, 0], [-0.72, 0.5], [0.72, 0.5], [0, 1]]) blade.push(x, y, k);
    index.push(v, v + 1, v + 2, v + 2, v + 1, v + 3, v + 2, v + 3, v + 4);
  }
  g.setAttribute('position', new BufferAttribute(new Float32Array(blade), 3));
  g.setIndex(index);
  const tufts = new Float32Array(most * 4);
  for (let i = 0, w = 0, until = WINDOWS[0][1]; i < most; i++) {
    if (i / most >= until && w < WINDOWS.length - 1) until += WINDOWS[++w][1];
    // More of them near the road, where you look.
    const [, , , near, far] = WINDOWS[w], o = i * 4;
    // Straight into place, in the same order as ever: a list for each one of thousands takes a while.
    tufts[o] = rnd();
    const past = near + (far - near) * rnd() ** 1.5;
    tufts[o + 1] = columnAt(past, rnd() < 0.5 ? -1 : 1);
    tufts[o + 2] = rnd();
    tufts[o + 3] = w;
  }
  g.setAttribute('tuft', new InstancedBufferAttribute(tufts, 4));
  g.instanceCount = most;

  const own = { uStrip: { value: null as DataTexture | null }, uWindow: { value: new Vector3() }, uEdges: { value: [0, 0] } };
  const mesh = new Mesh(g, shade.material({
    own,
    lightOnce: true,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 tuft;
      uniform sampler2D uStrip;
      uniform vec3 uWindow; // the row the windows sit around, which way along the road they reach, and how high the camera is
      uniform vec2 uEdges, uScreen;
      uniform float uDry, uReal;
      varying vec3 vColor;
      ${MEADOW}
      const vec3 WINDOWS[4] = vec3[4](${WINDOWS.map(([long, , big]) => `vec3(${long.toFixed(1)}, ${big.toFixed(2)}, 0.0)`).join(', ')});
      float dice(float k) { return fract(sin(k * 12.9898 + tuft.x * 78.233 + tuft.z * 37.719) * 43758.5453); }
      void main() {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vColor = vec3(0.0);
        vec3 window = WINDOWS[int(tuft.w)];
        float middle = uWindow.x + uWindow.y * window.x * 0.36;
        float row = mod(tuft.x * window.x - middle, window.x) + middle - window.x * 0.5;
        // The same tuft looks different every time it comes round.
        float lap = floor((tuft.x * window.x - middle) / window.x);
        ivec2 size = textureSize(uStrip, 0);
        if (row < 0.0 || row > float(size.y) - 1.01) return;
        ivec2 at = ivec2(int(tuft.y), int(row));
        vec2 f = vec2(fract(tuft.y), fract(row));
        vec4 p00 = texelFetch(uStrip, at, 0), p10 = texelFetch(uStrip, at + ivec2(1, 0), 0);
        vec4 p01 = texelFetch(uStrip, at + ivec2(0, 1), 0), p11 = texelFetch(uStrip, at + ivec2(1, 1), 0);
        // Places to keep clear are marked by being nowhere near.
        vec4 told = vec4(p00.w, p10.w, p01.w, p11.w);
        if (max(max(told.x, told.y), max(told.z, told.w)) > ${(NOWHERE / 2).toFixed(1)}) return;
        // How much of a town it is comes with the distance from the road. See ribbon.ts.
        vec4 eighths = floor((told + ${(TOWN_STEP / 2).toFixed(1)}) / ${TOWN_STEP.toFixed(1)});
        told -= eighths * ${TOWN_STEP.toFixed(1)};
        float town = mix(mix(eighths.x, eighths.y, f.x), mix(eighths.z, eighths.w, f.x), f.y) / 8.0;
        vec4 spot = vec4(mix(mix(p00.xyz, p10.xyz, f.x), mix(p01.xyz, p11.xyz, f.x), f.y), mix(mix(told.x, told.y, f.x), mix(told.z, told.w, f.x), f.y));
        float past = spot.w < 0.0 ? uEdges.x - spot.w : spot.w - uEdges.y;
        vec3 root = spot.xyz;
        float dist = distance(root, cameraPosition);
        float edge = 1.0 - smoothstep(0.34, 0.48, abs(row - middle) / window.x);

        vec4 wide = textureLod(uNoise, root.xz * 0.0083, 0.0), mid = textureLod(uNoise, mat2(0.79, 0.61, -0.61, 0.79) * root.xz * 0.057 + 0.31, 0.0);
        // The same ragged line as the ground draws between worn earth and grass.
        float sown = past + (mid.r - 0.5) * 1.5 - 0.12 - 0.2 * uGravel;
        float own = tuft.z + lap * 0.37; own = fract(own);
        float grows = smoothstep(0.05 + own * 0.35, 0.5 + own * 0.5, sown);
        if (uDry > 0.0) grows *= 1.0 - uDry * (1.0 - 0.75 * step(own, scrub(mid.r, textureLod(uNoise, root.xz * 0.31, 0.0).r)));
        // Short where wheels and mowers get to, tall in the ditch, knee-high in patches of the field.
        float tall = mix(0.1, 0.2, smoothstep(0.3, 1.2, sown)) + 0.26 * smoothstep(1.0, 2.0, past) * smoothstep(5.5, 3.4, past);
        tall += 0.16 * smoothstep(0.52, 0.66, mid.r) * smoothstep(3.0, 6.0, past);
        // A lawn begins behind the pavement, and it's short.
        tall = mix(tall, 0.055 * step(2.2, past), smoothstep(0.3, 0.7, town));
        // Nothing but moss holds on to a rock face.
        if (uReal > 0.0) tall *= smoothstep(0.8, 0.5, abs(p10.y - p00.y) / max(distance(p10.xz, p00.xz), 0.01));
        // The field thins out to nothing, so it has no edge.
        tall *= smoothstep(46.0, 30.0, past);
        tall *= (0.6 + 0.75 * dice(1.0)) * window.y * grows * edge * smoothstep(own * 0.4 + 0.6, own * 0.4, uWinter) * smoothstep(${TOO_HIGH.toFixed(1)}, ${(TOO_HIGH * 0.6).toFixed(1)}, uWindow.z);
        if (tall < 0.015) return;
        vec2 q = abs(inCar(root) - vec2(uBody.x, 0.0)) - uBody.yz;
        if (uCar.w > 0.0 && q.x < 0.25 && q.y < 0.2 && abs(root.y - uCar.y) < 2.0) tall *= 0.22;

        float k = position.z, turn = dice(k + 3.0) * 6.283, t = position.y;
        vec2 way = vec2(cos(turn), sin(turn));
        float out_ = (0.03 + 0.16 * dice(k + 11.0)) * window.y;
        float high = tall * (0.65 + 0.5 * dice(k + 23.0));
        // A breeze runs over it in waves.
        float gust = sin(uTime * 1.9 + dot(root.xz, vec2(0.35, 0.22)) + k) * 0.5 + sin(uTime * 3.1 + root.x * 1.3 + k * 2.0) * 0.2;
        vec2 bend = way * (0.35 + 0.35 * dice(k + 31.0)) * high + (uDrift.xy * 0.02 + vec2(0.012, 0.008)) * gust * high * 3.0;
        vec3 p = root + vec3(way.x * out_ + bend.x * t * t, high * t * (1.0 - 0.12 * t) - 0.015, way.y * out_ + bend.y * t * t);
        // Never thinner than a pixel, or it would flicker.
        float pixel = dist * 2.0 / (projectionMatrix[1][1] * uScreen.y);
        float half_ = max(0.0042 * window.y, pixel * 0.62) * (1.0 - t * 0.35);
        vec3 toEye = normalize(cameraPosition - p);
        vec2 flat_ = normalize(vec2(-toEye.z, toEye.x) + way * 0.35);
        p.xz += flat_ * position.x * half_;

        vec3 light, dark;
        meadow(root.xz, wide.r, mid.r, past, town, light, dark);
        float tone = dice(k + 41.0);
        vec3 c = mix(dark * 0.55, light * (0.82 + 0.42 * tone), smoothstep(0.0, 0.85, t));
        // Some have dried.
        c = mix(c, vec3(dot(light, vec3(0.6, 0.7, 0.2))) * vec3(1.1, 0.92, 0.56), step(0.8, tone) * t * 0.75 * (1.0 - 0.8 * town));
        c *= mix(vec3(1.0), vec3(0.62, 0.7, 0.66), uWet);
        vec3 N = normalize(vec3(way.x * 0.45, 1.0, way.y * 0.45));
        float shade_ = treeShadow(root) * carShadow(root).y;
        float facing = max(dot(N, uKeyDir) * 0.75 + 0.2, 0.0) + 0.75 * t * pow(max(dot(-toEye, uKeyDir), 0.0), 3.0);
        vec3 lamps = dot(root - uCar.xyz, root - uCar.xyz) < 2500.0 ? carLights(p, N) : vec3(0.0);
        c *= skyLight(N) * mix(0.55, 1.0, t) + uKey * facing * shade_ * mix(0.4, 1.0, t) + lamps;
        vColor = throughHaze(c, p);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        gl_FragColor = finish(vColor, 1.0);
        ${END}
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.visible = false;
  const way = new Vector3();
  let field: Ground | null = null;

  return {
    mesh,
    plant(ground, strip) {
      own.uStrip.value?.dispose();
      own.uStrip.value = strip;
      own.uEdges.value = [ground.path.right, ground.path.left];
      field = ground;
    },
    update(camera, winter) {
      if (!field) return;
      const { position: eye } = camera, { path } = field;
      const { s } = field.locate(eye.x, -eye.z), along = headingAt(path, s);
      const high = eye.y - field.at(eye.x, -eye.z, s);
      mesh.visible = winter < 1 && high < TOO_HIGH;
      if (!mesh.visible) return;
      camera.getWorldDirection(way);
      // Looking along the road, what counts is ahead. Looking across it, it's on both sides.
      const ahead = way.x * Math.cos(along) - way.z * Math.sin(along);
      own.uWindow.value.set(s - path.first, Math.sign(ahead) * smoothstep(0.1, 0.8, Math.abs(ahead)), high);
    },
  };
}
