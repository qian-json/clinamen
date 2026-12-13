/** How we know: the model, the sums anyone can redo, the checks, the limits, and where the facts come from. */
import { brakeBy, brakingDistance, curveSpeedLimit, F, makeCurve, run, startState, STRIDE, type Setup } from '../../../core/sim';
import { CURVE_CREDIT } from '../../../core/road';
import { FIRM, REACTS, type Facts } from '../exposure/facts';
import { ordinaryOf, type Exposure } from '../exposure/types';
import { link, make } from './dom';
import { makeSheet, type Sheet } from './sheet';
import { distance, place, setUnits, speed, units } from './units';
import { surface, whole } from './words';

let sheet: Sheet | null = null;

export function openKnow(exposure: Exposure, facts: Facts, answered: boolean, retell: () => void): void {
  sheet ??= makeSheet('How we know', 'know');
  fill(sheet, exposure, facts, answered, retell);
  sheet.open();
}

/** Brakes as hard as it can on a straight road and measures how far the simulated car went. */
function measuredStop({ speed: pace, grip }: Setup): number {
  const road = makeCurve({ radius: 80, angleDeg: 20, lead: 1500, left: true, runout: 20 }), setup = { speed: pace, grip };
  const drive = run(road, startState(road, setup), setup, (_car, _chi, _time, _dt, ask) => {
    ask.steer = ask.gas = 0;
    ask.brake = 1;
  }, { seconds: 120 });
  return drive.data[(drive.frames - 1) * STRIDE + F.s];
}

function table(heading: string, unit: string, rows: [string, string][]): HTMLTableElement {
  const head = make('tr', '', make('th', '', heading), make('th', '', unit));
  for (const cell of head.children) (cell as HTMLTableCellElement).scope = 'col';
  return make('table', '', make('thead', '', head), make('tbody', '', ...rows.map(([name, value]) => make('tr', '', make('td', '', name), make('td', '', value)))));
}

function fill(into: Sheet, exposure: Exposure, facts: Facts, answered: boolean, retell: () => void): void {
  const { road, setup, grid } = exposure, people = ordinaryOf(grid.tries), { radius } = road.curve;
  const limit = curveSpeedLimit(radius, setup.grip), perfect = brakingDistance(setup.speed, limit, setup.grip);

  const choice = make('div', 'switch', ...(['us', 'metric'] as const).map((kind) => {
    const pick = make('input');
    pick.type = 'radio';
    pick.name = 'units';
    pick.checked = units() === kind;
    pick.addEventListener('change', () => {
      setUnits(kind);
      retell();
      fill(into, exposure, facts, answered, retell);
      into.body.querySelector<HTMLInputElement>('.switch :checked')?.focus();
    });
    return make('label', '', pick, kind === 'us' ? 'Miles and feet' : 'Kilometres and metres');
  }));

  const results: [string, string][] = [];
  if (answered && facts.crashes) {
    const searched = brakeBy(road, setup.speed, setup.grip, { reaction: REACTS, firmness: FIRM }).searched;
    results.push(['Last way out the search found', facts.last === null ? 'none' : place(facts.last)]);
    if (facts.hopeless || facts.late !== null) results.push(['Proven too late, even for an ideal car', facts.late === null ? 'from the start' : place(facts.late)]);
    if (perfect > 0) results.push(['Perfect reflexes, all the grip, by hand', place(perfect)], ['A real person, by hand', place(facts.person)]);
    if (facts.quick !== null) results.push(['The last ordinary driver who made it in the photo', place(facts.quick)]);
    if (searched !== null && searched > 0) results.push(['The same person in the simulation, steering perfectly', place(searched)]);
  }

  into.body.replaceChildren(
    make('p', '', `Every line is a drive. Your browser simulated ${whole(grid.moments * grid.tries)} of them for this photo: ${grid.tries} from each of ${grid.moments} moments, with the same car on the same road. All ${grid.tries} act at that very moment.`),
    make('p', '', `${people} of them are ordinary drivers. Their foot takes 0.7 to 1.5 seconds to reach the brake, they use 35 to 75% of the grip, and one in four steers for the wrong place. Their lines are white. The other ${grid.tries - people} have perfect hands: they act at once, know the grip, and try ways like the ones the search found. Their lines are orange once the answer is out. Either way, a line is red if any part of the car left the lane.`),
    make('p', '', `Higher up in the sculpture means acting later, so the wall gets thinner as fewer ways are left. Where many are left we also draw them a little brighter. A count like “5 of ${people}” is out of the drivers we made up. It isn’t your odds.`),
    choice,

    make('h3', '', 'Finding the last line'),
    make('p', '', 'A driver with perfect reflexes takes over at some moment and tries hundreds of ways to stay in the lane, braking and steering and using all its width. If one works, we ask again from a later moment, until later moments come up empty.'),
    make('p', '', 'A search can miss something. So there’s also a proof, with an ideal car that can push with all its grip in any direction at once. When even that car can’t stay in the lane, it’s too late for any car with that grip. The true last chance is somewhere between the two marks.'),

    make('h3', '', `Check it by hand: ${speed(setup.speed)} on ${surface(setup.grip)}`),
    make('p', '', 'The fastest a flat curve can hold a car:'),
    make('p', 'sum', 'speed² = grip × 9.81 × radius'),
    make('p', '', 'The road it takes to brake from one speed to a lower one:'),
    make('p', 'sum', 'distance = (speed² − lower speed²) ÷ (2 × grip × 9.81)'),
    table('This curve', 'Result', [
      ['Grip, and radius of the curve', `${setup.grip.toFixed(2)}, ${road.name ? 'about ' : ''}${distance(radius)}`],
      ['Fastest it can hold, by hand', speed(limit)],
      ...results,
    ]),
    ...(answered ? [make('p', '', 'A real person here takes a second to react, then brakes with 60% of the grip until the car is slow enough for the curve. The search needs less road, because it steers perfectly and keeps slowing inside the curve. Don’t count on that.')] : []),
    table('Full braking on a straight road', 'Stops in', [
      [`By hand, from ${speed(setup.speed)}`, distance(brakingDistance(setup.speed, 0, setup.grip))],
      ['The simulated car', distance(measuredStop(setup))],
    ]),

    make('h3', '', 'What it leaves out'),
    make('p', '', 'Hills, banked curves, wind, patches of better grip, stability control and other cars. Nobody can read the grip of a real road off a map, and real ice varies a lot. This shows where the model runs out of grip, never a safe speed.'),
    make('p', '', 'The last line that stays is what the car could still do, not a way to drive. When you take the wheel, the keys stay just inside the grip there is, and the car rolls as if it were in neutral.'),

    make('h3', '', 'Where the facts come from'),
    make('ul', '',
      make('li', '', 'Bare ice at −6°C measured about 0.09 grip and packed snow about 0.35, in University of British Columbia tests from 1993 and 1994. ', link('SAE 960652', 'https://saemobilus.sae.org/papers/vehicle-traction-experiments-snow-ice-960652'), '. We start at 0.12, which is a bit kinder.'),
      make('li', '', 'Getting a foot to the brake takes about 0.7 seconds when you’re waiting for it, and about 1.5 after a real surprise. ', link('Green, 2000', 'https://doi.org/10.1207/sthf0203_1'), '. We use one second.'),
      make('li', '', 'Official advice is to slow down before an icy curve. ', link('Georgia’s driver manual', 'https://dds.georgia.gov/section-26'), ' is one example. The advice we found doesn’t say how far before.'),
      make('li', '', 'In a study of physics classes, students who predicted a result before seeing it understood it better than students who only watched. ', link('Crouch and others, 2004', 'https://doi.org/10.1119/1.1707018'), '. That’s why you guess first.'),
      make('li', '', 'Mapping points of no return, with short simulated futures in red and green, goes back to ', link('Viability envelopes', 'https://www.dgp.toronto.edu/~mac/research/viability-envelopes/index.html'), ', University of Toronto, 2004. We start from the crash, on ice, on your road.'),
    ),
    make('p', 'fine', link(CURVE_CREDIT.text, CURVE_CREDIT.url), '. Sizes read off a map are rough, so we say “about”. The snow, the trees and the house are made up.'),
  );
}
