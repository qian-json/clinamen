/** What the ground looks like on each of the five roads, and what its cut sides show. */
import { Color, MeshStandardMaterial, Vector3, Vector4, type IUniform } from 'three';
import { dry as dried, five, PARTS, YELLOW } from '../paint';
import { FIELD_GLSL } from './field';
import { LAND_GLSL } from './land';
import { NOISE_GLSL, noiseUniform } from './noise';
import { SEASON_GLSL } from './season';

/** How thick the block is under the road. */
export const THICK = 5.2;

export interface Surface {
  top: MeshStandardMaterial;
  side: MeshStandardMaterial;
  /** The coloured lane: how many metres before the curve it starts, how many before it turns from yellow to red, and how strong it is, 0 to 1. */
  setLane(back: number, late: number, strength: number): void;
  /** The lane in its parts instead: how many metres before the curve noticing, slowing down and the room for a worse day are over, and how much of that shows, 0 to 1. */
  setParts(notice: number, slowing: number, spare: number, strength: number): void;
  /** Two yellow lines down the middle, as in America, or one broken white one. */
  setMiddle(colour: 'yellow' | 'white'): void;
  /** How dry the land is there, 0 to 1. */
  setDry(share: number): void;
}

const SHARED = `${FIELD_GLSL}\n${LAND_GLSL}\n${SEASON_GLSL}
float landAt(vec2 p) {
  return groundHeight(onLand(p), pastRoad(roadAt(p).x), pastStreet(p), snowyAt(p));
}`;

/** `paper` is the colour of the sky behind the board, for water to show. */
export function makeSurface(shared: Record<string, IUniform>, paper: Color): Surface {
  const uLane = { value: new Vector3(0, 0, 0) };
  const uEnds = { value: new Vector4(0, 0, 0, 0) };
  const uWhite = { value: 0 };
  const ground = { ground: five('ground'), groundDark: five('groundDark') };
  const own: Record<string, IUniform> = {
    ...shared, uNoise: noiseUniform, uLane, uEnds, uParts: { value: PARTS.map((colour) => new Color(colour)) }, uWhite, uPaper: { value: paper }, uYellow: { value: new Color(YELLOW) },
    uGround: ground.ground, uGroundDark: ground.groundDark, uRoad: five('road'), uRoadWorn: five('roadWorn'),
  };
  const make = (name: string, change: (shader: { vertexShader: string; fragmentShader: string }) => void) => {
    const material = new MeshStandardMaterial({ roughness: 1, metalness: 0 });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, own);
      change(shader);
    };
    material.customProgramCacheKey = () => `table ${name}`;
    return material;
  };

  const top = make('top', (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vSpot, vSlope;\n${SHARED}`)
      // How steep it is gets worked out here, once for every corner. Doing it for every pixel looks the same and costs a lot more.
      .replace('#include <begin_vertex>', /* glsl */ `
        vSpot = vec2(position.x, -position.z);
        float e = 0.28;
        vSlope = vec2(landAt(vSpot + vec2(e, 0)) - landAt(vSpot - vec2(e, 0)), landAt(vSpot + vec2(0, e)) - landAt(vSpot - vec2(0, e))) / (2.0 * e);
        vec3 transformed = vec3(position.x, landAt(vSpot), position.z);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vSpot, vSlope;\nuniform vec3 uPaper;\n${SHARED}\n${TOP}`)
      .replace('#include <color_fragment>', 'Look look = lookAt(vSpot);\ndiffuseColor.rgb = look.colour;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = look.rough;')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(look.normal, 0.0)).xyz);\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
        // Snow passes light on inside itself, so its shade is never grey. Wet and icy roads throw back more of the room.
        reflectedLight.indirectDiffuse += look.snow * vec3(0.010, 0.032, 0.062);
        reflectedLight.indirectSpecular *= 1.0 + look.gloss * 1.5;
        // Standing water shows the sky, more of it the flatter you look at it.
        float skim = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        reflectedLight.indirectSpecular += look.wet * uPaper * (0.16 + 0.95 * skim * skim * skim);
        // Looking into the lamp, a shiny road would go plain white and hide itself. Let it glint and stop there.
        reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(0.16));`);
  });

  const side = make('side', (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vSpot; varying float vTop, vHigh;\n${SHARED}`)
      .replace('#include <begin_vertex>', /* glsl */ `
        vSpot = vec2(position.x, -position.z);
        vTop = landAt(vSpot);
        vHigh = mix(-${THICK.toFixed(1)}, vTop, position.y);
        vec3 transformed = vec3(position.x, vHigh, position.z);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vSpot; varying float vTop, vHigh;\n${SHARED}\n${CUT}`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb = cutAt(vSpot, vHigh, vTop);')
      // The end that faces the lamp would go plain white, and the layers are the point of it.
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= 0.4;');
  });

  return {
    top, side,
    setLane: (back, late, strength) => void uLane.value.set(back, late, strength),
    setParts: (notice, slowing, spare, strength) => void uEnds.value.set(notice, slowing, spare, strength),
    setMiddle: (colour) => void (uWhite.value = colour === 'white' ? 1 : 0),
    setDry: (share) => (['ground', 'groundDark'] as const).forEach((key) => dried(ground[key], key, share)),
  };
}

/** What the top looks like at one spot. */
const TOP = /* glsl */ `${NOISE_GLSL}
uniform vec3 uLane, uParts[3];
uniform vec4 uEnds;
uniform float uWhite;
uniform vec3 uYellow, uGround[5], uGroundDark[5], uRoad[5], uRoadWorn[5];
struct Look { vec3 colour, normal; float rough, snow, gloss, wet; };
/** Everything about a spot that all five roads need. */
struct Here { vec2 near, far, roadNear, roadFar; float part, n, past, street, rough, patches, pixel; };
/** A road and the land beside it. */
struct Ground { vec3 road, land; float roadRough, landRough, roadGloss, bump, paint, wet; };

/** A line of a given width, drawn no thinner than a pixel and fainter instead. */
float line(float d, float width) {
  float w = max(fwidth(d), 1e-4);
  return clamp((width * 0.5 - abs(d)) / w + 0.5, 0.0, 1.0) * min(1.0, width / w);
}
float over(float edge, float d) { return clamp((d - edge) / max(fwidth(d), 1e-4) + 0.5, 0.0, 1.0); }

/** Hairline cracks in the ice: the straight lines between the nearest two of some scattered spots. */
float cracks(vec2 p, float pixel) {
  vec2 cell = floor(p), f = p - cell;
  float near = 9.0, next = 9.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
    vec2 at = vec2(float(i), float(j));
    vec2 d = at + texelFetch(uNoise, ivec2(mod(cell + at, 256.0)), 0).rg - f;
    float far = dot(d, d);
    if (far < near) { next = near; near = far; } else next = min(next, far);
  }
  float edge = sqrt(next) - sqrt(near);
  return smoothstep(0.012 + pixel * 1.4, 0.0, edge) * min(1.0, 0.03 / pixel);
}

/** Two dark strips where everybody's tyres go, in both lanes. */
float ruts(float n) {
  float lane = n * uOther > 1.8 ? n - 3.6 * uOther : n;
  return smoothstep(0.5, 0.1, abs(abs(lane) - 0.78));
}
/** The same, along a road that isn't quite a ruler. */
float streaks(Here h, float tight) {
  return mix(grain(vec2(h.roadNear.y * 0.16, h.roadNear.x * tight)), grain(vec2(h.roadFar.y * 0.16, h.roadFar.x * tight)), h.part);
}

Ground dry(Here h) {
  // Felt: short fibres every which way, and slow patches where it's worn.
  float fibre = mix(grains(h.near * vec2(9.0, 2.6)).r + grains(h.near * vec2(2.6, 9.0)).g, grains(h.far * vec2(9.0, 2.6)).r + grains(h.far * vec2(2.6, 9.0)).g, h.part) * 0.5;
  vec3 land = mix(uGroundDark[0], uGround[0], clamp(h.patches * 0.95 + fibre * 0.55 - 0.15, 0.0, 1.0)) * (0.86 + 0.26 * fibre);
  vec3 road = mix(uRoad[0], uRoadWorn[0], 0.25 * h.rough + 0.35 * ruts(h.n)) * (0.5 + 0.1 * h.rough);
  return Ground(road, land, 0.86, 0.95, 0.0, 0.75, 1.0, 0.0);
}
Ground rain(Here h) {
  Ground g = dry(h);
  g.land = mix(uGroundDark[1], uGround[1], h.patches) * (0.62 + 0.2 * h.rough);
  float puddle = smoothstep(0.5, 0.72, mix(grain(h.roadNear.yx * vec2(0.13, 0.5)), grain(h.roadFar.yx * vec2(0.13, 0.5)), h.part) + 0.16 * ruts(h.n));
  g.road = mix(uRoad[1], uRoadWorn[1], 0.3 * h.rough) * mix(0.4, 0.28, puddle);
  g.roadRough = mix(0.24, 0.05, puddle);
  g.landRough = 0.5;
  g.roadGloss = 0.75 + 0.5 * puddle;
  g.paint = 0.8;
  g.wet = 0.12 + 0.88 * puddle;
  return g;
}
Ground gravel(Here h) {
  float stones = grains(h.near * 6.0).r * 0.5 + grains(h.near * 13.0).g * 0.5;
  vec3 land = mix(uGroundDark[2], uGround[2], clamp(h.patches * 0.9 + 0.3 * h.rough - 0.2, 0.0, 1.0)) * (0.66 + 0.24 * h.rough);
  float worn = ruts(h.n) * (0.65 + 0.35 * h.patches);
  vec3 loose = uRoad[2] * vec3(1.22, 1.22, 1.3);
  vec3 road = mix(loose * (0.78 + 0.42 * stones), uRoadWorn[2] * 0.95, worn * 0.8);
  // Loose stones gather in the middle and along the sides.
  road = mix(road, loose * (0.8 + 0.6 * step(0.62, stones)), 0.4 * (1.0 - worn));
  return Ground(road, land, 0.95, 0.96, 0.0, 1.0, 0.0, 0.0);
}
Ground snow(Here h) {
  vec3 land = uGround[3] * (0.86 + 0.08 * h.rough + 0.05 * h.patches);
  float worn = ruts(h.n) * smoothstep(0.15, 0.6, streaks(h, 1.3) + 0.15);
  vec3 road = mix(uRoad[3] * (0.8 + 0.14 * h.rough), uRoadWorn[3] * 0.7, worn * 0.72);
  return Ground(road, land, 0.8, 0.92, 0.1, 1.0, 0.16, 0.0);
}
Ground ice(Here h) {
  vec3 land = uGround[4] * (0.88 + 0.07 * h.rough + 0.05 * h.patches);
  float cloud = grain(vec2(h.roadNear.y * 0.13, h.roadNear.x * 0.36)) * 0.7 + grain(h.near * 0.9) * 0.3;
  vec3 deep = uRoadWorn[4] * vec3(0.55, 0.85, 1.0), pale = uRoad[4] * vec3(1.15, 1.75, 1.75);
  vec3 road = mix(deep, pale, smoothstep(0.15, 0.85, cloud) * 0.85);
  if (h.past < 0.5) {
    vec2 bent = h.far + (grains(h.far * 0.7).rg - 0.5) * 0.5, small = h.near + (grains(h.near * 0.7).rg - 0.5) * 0.5;
    // Most of the ice has no cracks, and working them out is the dearest thing on the board.
    float wide = smoothstep(0.36, 0.6, grain(h.far * 0.2 + 5.0)), fine = 0.7 * smoothstep(0.5, 0.7, grain(h.near * 0.2));
    float broken = wide > 0.0 ? wide * cracks(bent * 0.42, h.pixel * 0.3) : 0.0;
    if (fine > 0.0) broken = max(broken, fine * cracks(small * 0.62 + 7.0, h.pixel * 0.6));
    road = mix(road, vec3(0.74, 0.88, 0.95), broken * 0.75);
  }
  // Snow the wind drags across it, in long thin wisps that follow the road.
  float wisp = smoothstep(0.56, 0.86, grain(vec2(h.roadNear.y * 0.16 + h.roadNear.x * 0.22, h.roadNear.x * 1.9 + sin(h.roadNear.y * 0.11) * 1.4)) * 0.84 + grain(vec2(h.roadNear.y * 0.4, h.roadNear.x * 4.0)) * 0.16);
  road = mix(road, vec3(0.80, 0.87, 0.92), wisp * 0.7);
  return Ground(road, land, 0.12 + 0.5 * wisp, 0.92, 1.0 - wisp, 1.0, 0.9, 0.0);
}
Ground groundOf(float id, Here h) {
  if (id < 0.5) return dry(h);
  if (id < 1.5) return rain(h);
  if (id < 2.5) return gravel(h);
  if (id < 3.5) return snow(h);
  return ice(h);
}

Look lookAt(vec2 p) {
  vec2 land = onLand(p), road = roadAt(p);
  vec2 slope = vSlope;

  Here h;
  h.near = land * uGrain.x;
  h.far = land * uGrain.y;
  h.part = uGrain.z;
  h.n = road.x;
  // The road's own pattern is as fine as the land's, and measured along it.
  h.roadNear = vec2(road.x * uView.y / uView.x, road.y) * uGrain.x;
  h.roadFar = h.roadNear * 0.5;
  h.street = pastStreet(p);
  float main = pastRoad(road.x);
  // Where a street joins the road the two are one: the corners between them are rounded off.
  float round_ = 2.0 * uView.y, meet = max(round_ - abs(main - h.street), 0.0) / round_;
  h.past = min(main, h.street) - meet * meet * round_ * 0.25;
  h.pixel = length(fwidth(p));
  h.rough = mix(grains(h.near * 2.3).r * 0.6 + grains(h.near * 7.0).g * 0.4, grains(h.far * 2.3).r * 0.6 + grains(h.far * 7.0).g * 0.4, h.part);
  h.patches = mix(grain(h.near * 0.35) * 0.65 + grains(h.near * 1.1).b * 0.35, grain(h.far * 0.35) * 0.65 + grains(h.far * 1.1).b * 0.35, h.part);

  float change = changeAt(p, (h.rough - 0.5) * 5.0 + (h.patches - 0.5) * 5.0);
  Ground g;
  float snowy;
  if (change <= 0.0 || change >= 1.0) {
    float id = change <= 0.0 ? uChange.x : uChange.y;
    g = groundOf(id, h);
    snowy = isSnowy(id);
  } else {
    Ground a = groundOf(uChange.x, h), b = groundOf(uChange.y, h);
    g = Ground(mix(a.road, b.road, change), mix(a.land, b.land, change), mix(a.roadRough, b.roadRough, change), mix(a.landRough, b.landRough, change),
      mix(a.roadGloss, b.roadGloss, change), mix(a.bump, b.bump, change), mix(a.paint, b.paint, change),
      mix(a.wet, b.wet, change));
    snowy = mix(isSnowy(uChange.x), isSnowy(uChange.y), change);
  }

  float ragged = mix(0.25, 0.7, snowy);
  float onLand_ = smoothstep(-0.25 * ragged, 0.5 * ragged, h.past + (h.patches - 0.5) * ragged);
  // Only the main road has lines. Where a side street joins, its edge line has a gap.
  float n = h.n * uOther;
  float middle = n - 1.8;
  float yellow = max(line(middle - 0.17, 0.15), line(middle + 0.17, 0.15)) * (1.0 - uWhite);
  float broken = line(middle, 0.16) * over(-0.1, sin(road.y * 0.7)) * uWhite;
  float white = max(broken, max(line(n + 1.6, 0.16), line(n - 5.2, 0.16)) * smoothstep(-0.2, 0.4, h.street));
  float worn = (0.75 + 0.25 * h.rough) * g.paint * step(main, 0.0);
  vec3 tar = mix(g.road, vec3(0.80, 0.52, 0.05), yellow * worn * 0.92);
  tar = mix(tar, vec3(0.86, 0.89, 0.91), white * worn * 0.92);

  // Side streets are the same road, a little paler with less traffic, and more of the season lies on them.
  tar = mix(tar, mix(g.road * 1.1, g.land, mix(0.14, 0.45, snowy)), over(0.0, main) * over(h.street, main));

  // The stretch to slow down on comes up gently at the sign and ends crisply where the curve starts. It's yellow while
  // there's still time. Where it's too late it's dark red with pale bars across it, so nobody needs to tell red from green.
  float lane = over(-1.45, -abs(h.n)) * smoothstep(-uLane.x - 1.5, -uLane.x + min(3.0 + uLane.x * 0.05, 0.4 * (uLane.x - uLane.y)), road.y) * over(0.0, -road.y) * uLane.z;
  float late = over(-uLane.y, road.y) * step(0.5, uLane.y);
  float bars = over(0.42, sin((road.y * uView.x + h.n * uOther * uView.y) * 2.35));
  vec3 red = mix(vec3(0.46, 0.012, 0.010), vec3(0.93, 0.86, 0.80), bars);
  // Taken apart, each part has its own colour, with a pale line between two of them. Past an earlier bend it's only pale.
  vec3 ends = vec3(over(-uEnds.x, road.y), over(-uEnds.y, road.y), over(-uEnds.z, road.y));
  vec3 apart = mix(mix(mix(uParts[0], uParts[1], ends.x), uParts[2], ends.y), vec3(0.62, 0.60, 0.55), ends.z);
  vec3 between = abs(road.y + uEnds.xyz) * uView.x;
  apart = mix(apart, vec3(0.93, 0.93, 0.90), 1.0 - smoothstep(0.22, 0.34, min(between.x, min(between.y, between.z))));
  late *= 1.0 - uEnds.w;
  tar = mix(tar, mix(mix(uYellow, red, late), apart, uEnds.w) * (0.84 + 0.16 * h.rough), lane * mix(0.82, 0.96, late));

  // A little roughness in the ground, so the light has something to catch.
  slope += onLand_ * g.bump * (grains(h.near * 5.0).rg - 0.5) * 0.17;
  slope += onLand_ * g.bump * (grains(h.near * 1.7).ba - 0.5) * 0.15;

  Look o;
  o.colour = mix(tar, g.land, onLand_);
  o.normal = normalize(vec3(-slope.x, 1.0, slope.y));
  o.rough = mix(mix(g.roadRough, 0.5, max(lane * 0.8, (yellow + white) * worn * 0.5)), g.landRough, onLand_);
  o.snow = onLand_ * snowy;
  o.wet = (1.0 - onLand_) * g.wet * (1.0 - lane * 0.5);
  o.normal = normalize(mix(o.normal, vec3(0.0, 1.0, 0.0), o.wet * 0.85));
  o.gloss = (1.0 - onLand_) * g.roadGloss * (1.0 - lane * 0.7);
  return o;
}`;

/** The cut sides, sliced like a cake: what lies on top, then soil, then clay with stones in it, and the road's own bed. */
const CUT = /* glsl */ `${NOISE_GLSL}
uniform vec3 uGround[5], uGroundDark[5], uRoad[5];
vec3 layersOf(float id, float high, float deep, float layer, float along) {
  bool snowy = id > 2.5;
  int i = int(id + 0.5);
  vec3 soil = (i == 2 ? vec3(0.36, 0.23, 0.12) : i == 1 ? vec3(0.085, 0.06, 0.045) : vec3(0.15, 0.095, 0.06)) * (0.8 + 0.5 * layer);
  vec3 clay = (i == 2 ? vec3(0.50, 0.35, 0.19) : i == 1 ? vec3(0.20, 0.14, 0.095) : vec3(0.32, 0.215, 0.13)) * (0.85 + 0.35 * layer);
  if (snowy) clay = soil * 1.1;
  float stone = smoothstep(0.74, 0.78, grain(vec2(along * 0.85, high * 1.15 + 4.0))) * smoothstep(-2.6, -3.3, high);
  clay = mix(clay, (i == 1 ? vec3(0.24, 0.235, 0.22) : i == 2 ? vec3(0.50, 0.42, 0.31) : vec3(0.42, 0.39, 0.34)) * (0.8 + 0.4 * layer), stone * (snowy ? 0.4 : 0.8));
  float wave = 0.25 * sin(along * 0.11) + 0.12 * sin(along * 0.37 + 1.0);
  vec3 colour = mix(soil, clay, smoothstep(-2.35, -2.75, high + wave));
  if (snowy) {
    vec3 packed_ = uGround[i] * mix(vec3(0.80, 0.89, 0.96), vec3(1.0), smoothstep(0.25, 0.75, layer));
    // Light gets a little way into packed snow before it turns blue.
    packed_ *= mix(vec3(1.06), vec3(0.80, 0.91, 1.0), smoothstep(0.0, 2.4, deep));
    return mix(packed_, colour, smoothstep(-2.75, -2.95, high + wave * 1.6));
  }
  // Grass, with roots that let go at uneven depths.
  float roots = 0.34 + 0.35 * grain(vec2(along * 4.0, 3.0)) + 0.25 * grain(vec2(along * 11.0, 8.0));
  vec3 turf = mix(uGroundDark[i], uGround[i], smoothstep(0.3, 0.0, deep)) * (i == 1 ? 0.6 : 0.8) * (0.75 + 0.5 * grain(vec2(along * 13.0, high * 2.0)));
  return mix(turf, colour, smoothstep(roots - 0.12, roots + 0.1, deep));
}
vec3 slabOf(float id, float deep, float along, float high) {
  vec3 stones = mix(vec3(0.30, 0.30, 0.29), vec3(0.58, 0.57, 0.54), smoothstep(0.3, 0.7, grain(vec2(along * 7.0, high * 7.0))));
  int i = int(id + 0.5);
  if (i == 2) return mix(uRoad[2] * 0.8, vec3(0.40, 0.31, 0.21), smoothstep(0.0, 0.9, deep)) * (0.65 + 0.7 * stones.r);
  vec3 skin = i == 4 ? vec3(0.42, 0.66, 0.78) : i == 3 ? uRoad[3] : vec3(0.07, 0.075, 0.085);
  return deep < 0.22 ? skin : deep < 0.75 ? vec3(0.07, 0.075, 0.085) : stones;
}
vec3 cutAt(vec2 p, float high, float top) {
  // Layers lie still while the land zooms. They're part of the block.
  float along = p.x + p.y;
  float deep = top - high;
  float layer = grain(vec2(along * 0.12, high * 2.6)) * 0.6 + grain(vec2(along * 0.9, high * 7.0)) * 0.4;
  float change = changeAt(p, (layer - 0.5) * 4.0);
  vec3 colour = layersOf(uChange.x, high, deep, layer, along);
  if (change > 0.0) colour = mix(colour, layersOf(uChange.y, high, deep, layer, along), change);
  // The road's bed spreads out below it. A side street's is only its own width and not as deep, so one that runs
  // close beside the cut doesn't show along it.
  float past = min(pastRoad(roadAt(p).x) - 0.3 - max(0.0, deep - 0.55) * 0.7, pastStreet(p) - 0.15 + step(0.75, deep) * 1e3);
  float under = 1.0 - smoothstep(-0.02, 0.02, past);
  if (under > 0.0 && deep < 1.75) colour = mix(colour, mix(slabOf(uChange.x, deep, along, high), slabOf(uChange.y, deep, along, high), change), under);
  // It gets darker where it meets the wood.
  colour *= mix(0.62, 1.0, smoothstep(-${THICK.toFixed(1)}, -${(THICK - 1.1).toFixed(1)}, high));
  // Light from the room reaches the cut sides even though the lamp is behind them.
  return colour * 1.5;
}`;
