/** Who the roads, the map squares and the heights come from. Their licences want this in sight wherever they're used, so every screen has one. */
import './credits.css';
import { HEIGHT_CREDIT, MAP_CREDIT } from '../../core/road';
import { el } from './dom';

/** A row of small links. It takes its size, colour and place from whatever it's put in. `className` is added to its own. */
export function createCredits(className = ''): HTMLElement {
  const link = (text: string, href: string) => el('a', { href, target: '_blank', rel: 'noopener' }, text);
  return el('span', `credits ${className}`.trim(), ...MAP_CREDIT.map(({ text, url }) => link(text, url)), link('Heights: Mapzen, USGS', HEIGHT_CREDIT.url));
}
