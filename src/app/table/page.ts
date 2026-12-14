/** A bare page with one curve on the table, for working on it. Try ?curve=tail-of-the-dragon&mph=40&road=ice */
import { STARTERS } from '../../core/cars';
import { builtInCurve, builtInCurves } from '../../core/road';
import { mphToMps, SURFACES } from '../../core/sim';
import { createTable } from './table';

const asked = new URLSearchParams(location.search);
const curve = builtInCurve(asked.get('curve') ?? '') ?? builtInCurves[0];
const table = createTable({
  onDrive: () => void table.hide(),
  onBack: () => void table.hide().then(() => table.show({ x: innerWidth * 0.5, y: innerHeight * 0.5 })),
  onChange: () => {},
});
document.body.append(table.element);
await table.prepare({
  curve, name: curve.name, place: curve.place, speed: mphToMps(Number(asked.get('mph')) || 40), tyres: 'allSeason',
  surface: SURFACES.find(({ id }) => id === asked.get('road'))?.id ?? 'snow', car: STARTERS[2],
});
await table.show({ x: innerWidth * 0.5, y: innerHeight * 0.5 });
// So it can be worked from the console.
Object.assign(window, { table });
