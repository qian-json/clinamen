/** "How we know": the model, the hand formula beside the search, the checks, the limits and the sources. */
import { curveSpeedLimit, brakingDistance } from '../../../core/sim';
import { HEIGHT_CREDIT } from '../../../core/road/elevation';
import type { Evidence } from '../drive/room';
import * as say from '../units';
import { button, el, icon } from './dom';

export interface HowPanel {
  readonly element: HTMLDialogElement;
  open(evidence: Evidence | null): void;
}

const link = (text: string, href: string) => el('a', { href, target: '_blank', rel: 'noopener' }, text);

export function createHowPanel(): HowPanel {
  const numbers = el('div', 'how-numbers');
  const unitButton = button('', 'plain', () => {
    say.units.flip();
    tellUnits();
  });
  const tellUnits = () => (unitButton.textContent = say.units.now === 'us' ? 'Use kilometers' : 'Use miles');
  tellUnits();

  const element = el('dialog', { class: 'sheet how', 'aria-labelledby': 'how-title' },
    button(icon('close'), 'round sheet-close', () => element.close(), 'Close'),
    el('h2', { id: 'how-title' }, 'How we know'),
    numbers,
    el('h3', '', 'The car'),
    el('p', '', "It's a computer model of an ordinary car with anti-lock brakes, moved a hundred times a second. Each tire has one budget of grip. Use it all for braking and there's hardly any left for turning. That's why braking in the curve fails on ice."),
    el('h3', '', 'The driver'),
    el('p', '', 'All three cars get the same driver. They hold your speed to the flag, press the brake hard, let go at the speed on the sign, and steer for the middle of the lane. "Stayed" means the whole car kept to its lane all the way through.'),
    el('h3', '', 'The sign'),
    el('p', '', "First we find the last chance: the last spot where that driver can start to brake and still make it. The sign stands sooner. From the sign you can react 1.5 seconds late, slow down 2 mph more than it says, and have ice with 0.02 less grip than the slider shows, all at once, and still stay in your lane. Every sign is checked for that before you see it."),
    el('p', '', "About 1.5 seconds is how long it takes to get on the brake when something really surprises you. ", link('Green, 2000', 'https://doi.org/10.1207/sthf0203_1')),
    el('h3', '', 'The road'),
    el('p', '', 'Yellow is too late for our ordinary driver. Stripes start where our search found its last way out, with perfect steering and the whole lane to use. Black is proven: even an ideal car that can push any way at once, with the same grip, can\'t stay in from there. The real last chance is somewhere in the stripes.'),
    el('h3', '', 'What we checked'),
    el('p', '', "The model stops in 71.5 m from 29 mph at grip 0.12. The formula says 71.3 m. It takes an 80 m curve at up to 21.6 mph, and the formula says 21.7. We let the ideal car try to beat its own proof on 40 random curves and it never did."),
    el('h3', '', 'What it leaves out'),
    el('ul', '',
      el('li', '', 'Hills, banked curves, wind, other cars, stability control, and your tires. The ice slider stands in for tires and weather together.'),
      el('li', '', "Nobody can read today's grip off a map. In one test, cars needed 107 to 238 feet to stop from 20 mph on glare ice, so treat any single number with care."),
      el('li', '', 'Curve shapes come from OpenStreetMap. A gentle or short curve can be off by a lot, so its size is "about".'),
      el('li', '', 'Streets, buildings and mountains stand where they really are, but the road itself is flat in the model. Building heights are a guess, kept low so you can see the road.'),
      el('li', '', 'The road before your curve is drawn straight here. A bend before it would be a different question.'),
      el('li', '', "Speeds on the signs are the model's limit, not a promise.")),
    el('h3', '', 'Why before, and why guess first'),
    el('p', '', 'Driver manuals say to slow down before a curve. The ones we read don\'t say how far before. ', link('Georgia Department of Driver Services, section 2.6', 'https://dds.georgia.gov/section-26')),
    el('p', '', 'In a Finnish study, only 14% of drivers on slippery roads said the road was slippery. ', link('VTT Publications 447, 2001, reporting a 1994 study', 'https://sarjaweb.vtt.fi/pdf/publications/2001/P447.pdf')),
    el('p', '', 'People who predict a result before they see it understand it better than people who just watch. ', link('Crouch and others, 2004, in physics classes', 'https://doi.org/10.1119/1.1707018')),
    el('p', '', 'The 107 to 238 feet comes from ', link('National Safety Council tests, 1946 and 1947', 'https://onlinepubs.trb.org/onlinepubs/hrbproceedings/27/27-034.pdf'), '. Grip near 0.35 on packed snow and 0.09 on bare ice comes from ', link('tests in British Columbia, 1993 and 1994', 'https://saemobilus.sae.org/papers/vehicle-traction-experiments-snow-ice-960652'), '.'),
    el('p', '', 'Working out the last moment a car can still be saved builds on ', link('"viability envelopes" from the University of Toronto, 2004', 'https://www.dgp.toronto.edu/~mac/research/viability-envelopes/index.html'), '.'),
    el('h3', '', 'Maps and privacy'),
    el('p', '', 'Roads, woods and lakes © ', link('OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright'), ', served by ', link('VersaTiles', 'https://versatiles.org'), '. ', link(HEIGHT_CREDIT.text, HEIGHT_CREDIT.url)),
    el('p', '', "What you type in the search goes to VersaTiles, or to Photon if that's down. Nothing is saved. A link you send holds the shape of the curve, its name, your speed, ice and flag, and your first name if you typed one. It doesn't say where the road is."),
    unitButton);
  element.addEventListener('click', (event) => {
    if (event.target === element) element.close();
  });

  return {
    element,
    open(evidence) {
      numbers.replaceChildren(...(evidence ? table(evidence) : []));
      element.showModal();
      element.scrollTop = 0;
    },
  };
}

function table({ road, speed, grip, answer, last, lastWay, hopeless }: Evidence): HTMLElement[] {
  const { radius, start } = road.curve;
  const limit = curveSpeedLimit(radius, grip);
  const formula = Math.max(0, brakingDistance(speed, limit, grip));
  const far = (metres: number) => (metres > 0 ? say.distance(metres) : 'inside the curve');
  const steady = answer.kind === 'brake' ? start - answer.last : null;
  const rows: [string, string][] = [];
  if (answer.kind === 'brake') rows.push(['Your sign, with 1.5 seconds to react and slicker ice', say.distance(start - answer.sign)], ['Last chance for our steady driver', say.distance(steady!)]);
  else rows.push(['Our steady driver', answer.kind === 'holds' ? 'no need to brake' : 'no spot found']);
  rows.push(['By hand formula, with every bit of grip', speed > limit ? say.distance(formula) : 'no need to brake']);
  if (last && lastWay !== null) rows.push([`Last way out found, in ${last.tried.toLocaleString('en-US')} tries`, far(lastWay)]);
  if (last && last.t === null) rows.push([`A way out, in ${last.tried.toLocaleString('en-US')} tries`, 'none found']);
  if (hopeless !== null) rows.push(['Proven too late, even for an ideal car', far(hopeless)]);
  const list = el('dl');
  for (const [name, value] of rows) list.append(el('div', '', el('dt', '', name), el('dd', '', value)));
  const story = [
    steady === null ? '' : `An ordinary driver has until ${far(steady)}.`,
    lastWay === null ? '' : `A perfect one has until ${far(lastWay)}.`,
    hopeless === null ? '' : `After ${far(hopeless)}, nobody does.`,
  ].filter(Boolean).join(' ');
  return [
    el('p', 'story', story),
    el('p', '', `Distances before the curve${road.name ? ` on ${road.name}` : ''} at ${say.speed(speed)}. Grip ${grip.toFixed(2)}, radius about ${say.distance(radius)}.`),
    list,
    el('p', 'formula', 'Formula: (speed² − grip × g × radius) ÷ (2 × grip × g)'),
    el('p', 'formula', "The formula can only say how far it takes to slow down. It can't say how late is too late. That's what the search is for."),
  ];
}
