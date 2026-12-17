/** "How we know": what this does, where the numbers come from, and what it leaves out. The only place with more than a line to read. */
import { CAR_CREDIT } from '../../core/cars';
import { HEIGHT_CREDIT } from '../../core/road';
import { CLIMATE_CREDIT } from '../../core/world/climate';
import { units } from '../units';
import { button, el, icon } from './dom';

export interface How {
  readonly element: HTMLDialogElement;
  open(): void;
}

const link = (text: string, href: string) => el('a', { href, target: '_blank', rel: 'noopener' }, text);

/** What each source gave us, in a few words. */
const SOURCES: readonly [what: string, name: string, href: string][] = [
  ['Speeds on curve signs', 'MUTCD, 2023, section 2C.59', 'https://mutcd.fhwa.dot.gov/pdfs/11th_Edition/Chapter2c.pdf'],
  ['Posted curve speeds', 'Sign Faces, Utah Department of Transportation', 'https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/Sign_Faces/FeatureServer'],
  ['Where curve signs stand', 'Texas Transportation Institute, 2007', 'https://library.ctr.utexas.edu/hostedPDFs/tti/0-5439-1.pdf'],
  ['2.5 seconds to react', 'Texas Roadway Design Manual', 'https://www.txdot.gov/manuals/des/rdw/chapter-4--basic-design-criteria/4-11-sight-distance/4-11-1-stopping-sight-distance.html'],
  ['Grip in rain, and worn tires', 'AAA, 2018', 'https://newsroom.aaa.com/wp-content/uploads/2019/06/Tire-Study-Report.pdf'],
  ['Longer stops on gravel with anti-lock brakes', 'Forkenbrock and others, 1999', 'https://saemobilus.sae.org/content/1999-01-1287'],
  ['Grip on snow and ice', 'Navin and others, 1996', 'https://saemobilus.sae.org/papers/vehicle-traction-experiments-snow-ice-960652'],
  ['Stops on glare ice', 'National Safety Council, 1947', 'https://onlinepubs.trb.org/onlinepubs/hrbproceedings/27/27-034.pdf'],
];

export function createHow(): How {
  const unit = button('', 'link', () => {
    units.flip();
    tell();
  });
  const tell = () => (unit.textContent = units.now === 'us' ? 'Use kilometers' : 'Use miles');
  tell();
  const element = el('dialog', { class: 'how', 'aria-labelledby': 'how-title' },
    button(icon('close'), 'round how-close', () => element.close(), 'Close'),
    el('h2', { id: 'how-title' }, 'How we know'),
    el('p', '', 'It’s for new drivers learning the roads they’ll drive. Each yellow sign stands where a normal driver would start slowing for that curve. Bigger signs mean earlier. White means your speed is fine.'),
    el('p', '', 'The curve’s shape comes from the map. Its speed follows the rule US curve signs are set by, lower when it’s slippery. Add 2.5 seconds to notice and react, then gentle braking. Downhill counts in full, uphill as flat.'),
    el('p', '', 'On dry roads, that speed came within 5 mph of 136 of 154 real curve signs in Utah. Nobody has checked the distances on a real road.'),
    el('p', '', 'The sign leaves room for the road being more slippery than usual. On the board, a simulated car drives the curve to check the answer. Your tires change it more than your car does.'),
    el('p', '', 'The map can’t see ice, potholes, other cars or how a curve is banked. Its curves and hills are rough, so a short bend can be off. Grip numbers come from tests, or are our guesses where we found none.'),
    el('p', 'how-model', 'It’s a model. The real road can be better or worse, and no map can promise you a safe speed.'),
    el('p', '', 'What you search and the map tiles you look at go to VersaTiles, or to Photon and OpenStreetMap when it’s down. Heights come from Amazon. Open-Meteo gets a rough location for the weather. Your settings stay in this browser. A link you share shows where its curve is.'),
    unit,
    el('h3', '', 'Sources'),
    el('ul', '', ...SOURCES.map(([what, name, href]) => el('li', '', `${what}: `, link(name, href))),
      el('li', '', 'Roads, woods and water: © ', link('OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright'), ', served by ', link('VersaTiles', 'https://versatiles.org')),
      el('li', '', link(HEIGHT_CREDIT.text, HEIGHT_CREDIT.url)),
      el('li', '', 'Weather: ', link('Open-Meteo', 'https://open-meteo.com/'), ', ', link('CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/')),
      el('li', '', link(CLIMATE_CREDIT.text, CLIMATE_CREDIT.url)),
      el('li', '', link(CAR_CREDIT.text, CAR_CREDIT.licence)),
      el('li', '', 'Code and letters: ', link('three.js and Overpass', './licences.txt'))));
  element.addEventListener('click', (event) => event.target === element && element.close());

  return {
    element,
    open() {
      element.showModal();
      element.scrollTop = 0;
    },
  };
}
