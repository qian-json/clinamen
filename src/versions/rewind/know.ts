/** How we know: the model, the sums anyone can redo, the checks, the limits, and where the facts come from. */
import {
  brakeBy, brakingDistance, curveSpeedLimit, F, makeCurve, run, startState, STRIDE, type Setup, type Sim,
} from '../../core/sim';
import { CURVE_CREDIT } from '../../core/road';
import { conditions } from './copy';
import { FIRM, momentAt, REACTS } from './night';
import { link, make, makeSheet, type Sheet } from './sheet';
import type { Story } from './story';
import { setUnits, shortDistance, speedText, units } from './units';

let sheet: Sheet | null = null;

export function openKnow(story: Story, sim: Sim): void {
  sheet ??= makeSheet('How we know', 'know');
  fill(sheet, story, sim);
  sheet.open();
}

/** Brakes as hard as it can on a straight road and measures how far the simulated car went. */
function measuredStop({ speed, grip }: Setup): number {
  const road = makeCurve({ radius: 80, angleDeg: 20, lead: 1500, left: true, runout: 20 });
  const drive = run(road, startState(road, { speed, grip }), { speed, grip }, (_car, _chi, _time, _dt, ask) => {
    ask.steer = ask.gas = 0;
    ask.brake = 1;
  }, { seconds: 120 });
  return drive.data[(drive.frames - 1) * STRIDE + F.s];
}

type Row = [string, string | Node];

function table(head: [string, string], ...rows: Row[]): HTMLTableElement {
  const heading = make('tr', '', ...head.map((text) => {
    const cell = make('th', '', text);
    cell.scope = 'col';
    return cell;
  }));
  return make('table', '', make('thead', '', heading), make('tbody', '', ...rows.map(([name, value]) => make('tr', '', make('td', '', name), make('td', '', value)))));
}

function fill(into: Sheet, story: Story, sim: Sim): void {
  const { night } = story, { answer, setup, road, drive } = night, { radius, start } = road.curve;
  const limit = curveSpeedLimit(radius, setup.grip), byHand = brakingDistance(setup.speed, limit, setup.grip);
  const place = (t: number) => {
    const gap = start - momentAt(drive, t).s;
    return `${shortDistance(gap)} ${gap >= 0 ? 'before it' : 'into it'}`;
  };
  const found = answer?.t ?? null, sure = answer?.hopelessFrom ?? null;

  // This search takes a moment, so its row fills in by itself.
  const searched = make('span', '', 'Working it out'), person = { reaction: REACTS, firmness: FIRM };
  void sim.brakeMap(road, [setup.speed], setup.grip, person).catch(() => [brakeBy(road, setup.speed, setup.grip, person)]).then((map) => {
    const distance = map?.[0].searched;
    if (map) searched.textContent = distance == null ? 'Never enough' : `${shortDistance(distance)} before it`;
  });

  const system = make('div', 'switch', ...(['us', 'metric'] as const).map((kind) => {
    const pick = make('input');
    pick.type = 'radio';
    pick.name = 'units';
    pick.checked = units() === kind;
    pick.addEventListener('change', () => {
      setUnits(kind);
      fill(into, story, sim);
      into.body.querySelector<HTMLInputElement>('.switch :checked')?.focus();
    });
    return make('label', '', pick, kind === 'us' ? 'Miles and feet' : 'Kilometres and metres');
  }));

  into.body.replaceChildren(
    make('p', '', 'Nothing here is an animation. Your browser drives a simulated car. The crash, every line of light and the last chance come from those drives.'),
    system,

    make('h3', '', 'How the last chance is found'),
    make('p', '', 'A driver with perfect reflexes takes over at some moment and tries hundreds of ways to stay in the lane: braking, steering, using the whole width. If one works, we try again from a later moment. When two later moments in a row come up empty, the last one that worked is the last chance.'),
    make('p', '', 'A search can miss something. So we also do a separate proof with an ideal car, one that can push with all its grip in any direction at once. When even that car can’t stay in the lane, it’s over for certain. The true last chance is somewhere between the two. That’s the striped part of the road.'),
    make('p', '', 'BRAKE HERE is for a real person, so it’s a plain sum and not a search: one second of road while they react, then braking with 60% of the grip until the car is down to what the curve can hold. It leaves nothing over for steering mistakes. Sooner is always better.'),

    make('h3', '', `Check it by hand: ${conditions(night)}`),
    make('p', '', 'On a flat curve, tyres can hold a car up to this speed:'),
    make('p', 'formula', 'speed² = grip × 9.81 × radius'),
    make('p', '', 'And braking from one speed to a lower one takes this much road:'),
    make('p', 'formula', 'distance = (speed² − lower speed²) ÷ (2 × grip × 9.81)'),
    table(['This curve', 'Result'],
      ['Grip, and radius of the curve', `${setup.grip.toFixed(2)}, ${night.place ? 'about ' : ''}${shortDistance(radius)}`],
      ['Fastest the curve can hold, by hand', speedText(limit)],
      ...(byHand > 0 ? [['Brake here, by hand: one second to react, 60% braking', `${shortDistance(night.brake)} before it`], ['The same driver, by search, with perfect steering', searched], ['Perfect reflexes and full braking, by hand', `${shortDistance(byHand)} before it`]] as Row[] : []),
      ...(found !== null && answer?.leavesAt != null ? [['Last way out the search found', place(found)] as Row] : []),
      ...(found !== null && sure !== null && answer?.leavesAt != null ? [['Proven too late, even for an ideal car', place(sure)] as Row] : []),
    ),
    make('p', '', 'The search needs less road than the sum, because it steers perfectly, cuts across the lane and keeps slowing down inside the curve. Nobody should count on that, so the road and the sign use the sum.'),
    table(['Full braking on a straight road', 'Stops in'],
      [`By hand, from ${speedText(setup.speed)}`, shortDistance(brakingDistance(setup.speed, 0, setup.grip))],
      ['The simulated car', shortDistance(measuredStop(setup))],
    ),

    make('h3', '', 'What the model leaves out'),
    make('p', '', 'Hills, banked curves, wind, patches of better grip, stability control and other cars. The tyres and the driver are averages. Nobody can read the grip of a real road off a map, and real ice varies a lot. So this shows where the model runs out of grip. It never shows a safe speed.'),
    make('p', '', 'Your last chance in the model also needs perfect hands. The way out it finds is what the car could still do, not a way to drive. When you take the wheel, the keys split the grip between steering and braking for you, and the car rolls as if it were in neutral.'),

    make('h3', '', 'Where the facts come from'),
    make('ul', '',
      make('li', '', 'Bare ice at −6°C measured about 0.09 grip and packed snow about 0.35, in University of British Columbia tests from 1993 and 1994. ', link('SAE 960652', 'https://saemobilus.sae.org/papers/vehicle-traction-experiments-snow-ice-960652'), '. Our ice starts at 0.12, which is a bit kinder.'),
      make('li', '', 'Getting a foot to the brake takes about 0.7 seconds when you’re waiting for it, and about 1.5 after a real surprise. ', link('Green, 2000', 'https://doi.org/10.1207/sthf0203_1'), '. We use one second.'),
      make('li', '', 'In a Finnish study, only 14% of drivers on slippery roads said the road was slippery. ', link('VTT, 2001', 'https://sarjaweb.vtt.fi/pdf/publications/2001/P447.pdf'), ', reporting a 1994 study.'),
      make('li', '', 'Official advice is to slow down before an icy curve. ', link('Georgia’s driver manual', 'https://dds.georgia.gov/section-26'), ' is one example. The advice we found doesn’t say how far before, and that’s what this page is for.'),
      make('li', '', 'People who guess before they see a result understand it better than people who only watch, in a study of physics classes. ', link('Crouch and others, 2004', 'https://doi.org/10.1119/1.1707018'), '. That’s why you plant your sign first.'),
      make('li', '', 'The idea of mapping points of no return, and drawing doomed futures in red, goes back to ', link('Viability envelopes', 'https://www.dgp.toronto.edu/~mac/research/viability-envelopes/index.html'), ' from the University of Toronto in 2004. We run it backwards from a crash, on ice, on your road.'),
    ),
    make('p', 'fine', link(CURVE_CREDIT.text, CURVE_CREDIT.url), '. Curve sizes from a map are rough, so we say “about”. Type is Overpass, drawn after the letters on American highway signs.'),
  );
}
