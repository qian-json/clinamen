/**
 * Where one thing stops and the next starts on the body's surface: lamps, glass, doors, trim.
 * Each is a signed distance, negative inside, drawn in the view where it is easiest to draw.
 */
import { box, graph, smax, smin } from './curves';
import type { Line } from './design';
import { above, inlay, outline, type Flat } from './draw';
import type { Field } from './mesh';
import type { Shape } from './shape';

export type Regions = ReturnType<typeof regionsOf>;

/** Thickness of the frame round the side windows. */
const EDGE = 0.014;

export function regionsOf(shape: Shape) {
  const { design: d, cabin, cabinPlan, screenBow, noseBow, roundNose, roundTail } = shape, [front, rear] = d.axles;

  // Drawn flat, then wrapped round the nose or the tail, or seen from the side.
  const ahead = d.nose - 0.685, behind = d.tail + (d.rear.reach ?? 0.725);
  const nose = (g: Flat): Field => (x, y, z) => (x < ahead ? ahead + 0.2 - x : g(roundNose(x, y), z));
  const tail = (g: Flat): Field => (x, y, z) => (x > behind ? x - behind + 0.2 : g(roundTail(x, y), z));
  const onSide = (g: Flat): Field => (x, y, z) => (Math.abs(y) < 0.45 ? 0.65 - Math.abs(y) : g(x, z));
  const views = { nose, tail, side: onSide };

  // Wheel openings, and the dark trim around the bottom of the car.
  const fromAxle = (x: number, z: number) => Math.min(Math.hypot(x - front, z - d.tyre), Math.hypot(x - rear, z - d.tyre));
  const arch: Field = (x, y, z) => Math.max(fromAxle(x, z) - d.arch, 0.5 - Math.abs(y));
  const trimTop = graph(d.trim.top);
  const cladding: Field = (x, y, z) => Math.min(z - trimTop(x), Math.max(fromAxle(x, z) - d.arch - d.trim.arch, 0.5 - Math.abs(y)));
  const underside: Field = (_x, _y, z) => z - d.floor;

  // Side glass: one curve for the roof line and one for the belt line.
  const glassTop = above(d.glass.top), belt = above(d.glass.belt);
  const { back: glassBack = -Infinity } = d.glass;
  const daylight: Flat = (x, z) => smax(smax(glassTop(x, z), -belt(x, z), 0.05), glassBack - EDGE - x, 0.05);
  const pillars = d.glass.pillars.map((p) => ({ ...p, g: (x: number, z: number) => x - p.x + (z - d.glass.at) * p.lean }));
  /** One pane ahead of each pillar, and one behind the last, front to back. */
  const sidePanes = [...pillars, undefined].map((behindIt, i) => {
    const aheadOfIt = pillars[i - 1];
    return onSide((x, z) => {
      let g = daylight(x, z) + EDGE;
      if (aheadOfIt) g = smax(g, aheadOfIt.g(x, z) + aheadOfIt.back, behindIt ? aheadOfIt.round[0] : aheadOfIt.round[1]);
      if (behindIt) g = smax(g, behindIt.ahead - behindIt.g(x, z), behindIt.round[0]);
      if (i === 0) g = smax(g, x - d.glass.front, 0.02);
      return d.glass.back !== undefined && !behindIt ? smax(g, d.glass.back - x, 0.04) : g;
    });
  });
  const sideGlassFrame = onSide(daylight);

  // Windscreen. The pillars keep an even width because the edge follows the side glass.
  const screenSide = (x: number, y: number, z: number, pillar: number) => (Math.abs(y) - cabin(z) - cabinPlan(x) + pillar) * 0.9;
  const beltAt = Math.min(...d.glass.belt.map(([, z]) => z)) - 0.08;
  const screen = (pillar: number, low: number, high: number, round: number): Field => (x, y, z) => {
    if (x < high - 0.235 || z < beltAt) return 0.3;
    const back = x + screenBow(y);
    return smax(smax(screenSide(x, y, z, pillar), back - low, round), high - back, round);
  };
  const { screen: s, rearWindow: w } = d;
  const windscreen = screen(s.pillar, s.low, s.high, s.round), windscreenFrame = screen(...s.frame);
  // A rear window in a tailgate is drawn from behind. One that slopes down to a boot lid is a windscreen turned round.
  const sloped = (pillar: number, low: number, high: number, round: number): Field => (x, y, z) => {
    if (x > high + 0.235 || z < beltAt) return 0.3;
    const back = x - d.bow.back * (y / 0.7) ** 2;
    return smax(smax(screenSide(x, y, z, pillar), low - back, round), back - high, round);
  };
  let rearWindow: Field, rearWindowFrame: Field;
  if ('outline' in w) {
    const g = outline(w.outline, w.soft), above = Math.min(...w.outline.map(([, z]) => z)) - 0.1;
    rearWindowFrame = (x, y, z) => (x > w.from || z < above ? 0.3 : g(Math.abs(y), z));
    rearWindow = (x, y, z) => rearWindowFrame(x, y, z) + 0.026;
  } else {
    rearWindow = sloped(w.pillar, w.low, w.high, w.round);
    rearWindowFrame = sloped(...w.frame);
  }
  const { roofGlass: r } = d;
  const roofGlass: Field | undefined = r && ((x, y, z) => (z < d.tall - 0.162 ? 0.3 : box(x - r.x, y, r.long, r.wide, 0.06)));

  // Lamps.
  const headShape = outline(d.head.outline, d.head.soft), tailShape = outline(d.rear.outline, d.rear.soft);
  const [highX, highZ, highWide] = d.highLamp;
  const highLamp: Field = (x, y, z) => (x > highX || z < highZ - 0.1 ? 0.2 : box(y, z + d.bow.roof * (y / 0.7) ** 2 - highZ, highWide, 0.0075, 0.004));

  // Grille and intake.
  const grilleShape = d.grille && outline(d.grille.outline, d.grille.soft);
  const { vent } = d;

  // Doors. Below the belt they have edges of their own. Above it they run round the window frame at an even distance.
  const frontEdge = graph(d.doors.front), middleEdge = graph(d.doors.middle), rearEdge = graph(d.doors.rear);
  const doorTop: Flat = (x, z) => smin(belt(x, z) + 0.02, daylight(x, z) - 0.021, 0.05);
  const bothDoors: Flat = (x, z) => smax(smax(smax(x - frontEdge(z), rearEdge(z) - x, 0.02), d.doors.foot - z, 0.08), doorTop(x, z), 0.03);
  const sideLine = (g: Flat, on: (x: number, z: number) => boolean = () => true): Line => ({
    g: (x, _y, z) => g(x, z), on: (x, y, z) => Math.abs(y) > 0.45 && on(x, z),
  });
  const bonnetShape = outline([...d.bonnet.line, ...d.bonnet.close]), gateShape = outline([...d.gate.line, ...d.gate.close]);
  const frontSeam = graph(d.bumpers.front), rearSeam = graph(d.bumpers.rear), { lid } = d.gate;
  const walked = lid === undefined ? (_x: number, z: number) => z : (x: number, z: number) => z + Math.max(0, x - lid);

  const lines = {
    bonnet: { g: (x, y) => bonnetShape(Math.abs(y), x + noseBow(y)), on: (x, _y, z) => z > d.bonnet.low && x > 0 },
    doors: sideLine(bothDoors),
    doorSplit: sideLine((x, z) => x - middleEdge(z), (x, z) => bothDoors(x, z) < 0.004),
    frontBumper: sideLine((x, z) => x - frontSeam(z), (x, z) => x > front + 0.3 && z < d.bumpers.frontTop),
    rearBumper: sideLine((x, z) => x - rearSeam(z), (x, z) => x < rear - 0.3 && z < d.bumpers.rearTop),
    gate: { g: (x, y, z) => gateShape(Math.abs(y), walked(x, z)), on: (x, _y, z) => x < d.gate.ahead && z < d.gate.top },
    fuelDoor: { g: (x, _y, z) => box(x - d.fuelDoor[0], z - d.fuelDoor[1], 0.085, 0.072, 0.03), on: (_x, y) => y > 0.5 },
  } satisfies Record<string, Line>;

  return {
    arch, cladding, underside, sidePanes, sideGlassFrame, windscreen, windscreenFrame, rearWindow, rearWindowFrame, roofGlass,
    panes: [...sidePanes, windscreen, rearWindow],
    headlamp: nose(headShape), daylamp: nose(d.head.day(headShape)), indicatorFront: nose(d.head.turn(headShape)),
    taillamp: tail(tailShape), tailStrip: tail(d.rear.tail(tailShape)), tailGlow: tail(d.rear.far(tailShape)),
    brakeLamp: tail(d.rear.brake), indicatorRear: tail(d.rear.turn), reverseLamp: tail(d.rear.reverse), highLamp,
    grille: grilleShape && nose(grilleShape), grilleEdge: grilleShape && nose(inlay(grilleShape, 0.0045, 0.0045)), grilleBars: d.grille && nose(d.grille.bars),
    intake: d.intake && nose(outline(d.intake.outline, d.intake.soft)), intakeBars: d.intake && nose(d.intake.bars),
    vent: vent && nose((t, z) => vent.g(t, z) + 0.003),
    patches: d.patches.map((p) => ({ ...p, g: p.view === 'any' ? p.g : views[p.view](p.g) })),
    plateHollow: ((x, y, z) => (x > d.tail + 0.425 ? 0.3 : box(y, z - d.plates.rear, 0.24, 0.125, 0.03))) as Field,
    handles: onSide((x, z) => Math.min(...d.handles.x.map((h) => box(x - h, z - d.handles.z, 0.1, 0.045, 0.02)))),
    lines, frontEdge, middleEdge, rearEdge,
  };
}
