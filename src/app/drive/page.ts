/** A bare page with one drive on it, for working on it. Try ?curve=tail-of-the-dragon&mph=40&road=ice&tyres=worn&car=pickup */
import { STARTERS } from '../../core/cars';
import { builtInCurve, builtInCurves } from '../../core/road';
import { mphToMps, SURFACES, type TyreId } from '../../core/sim';
import { createDrive } from './drive';

const asked = new URLSearchParams(location.search);
const TYRES: TyreId[] = ['allSeason', 'winter', 'worn'];
let curve = builtInCurve(asked.get('curve') ?? '') ?? builtInCurves[0];

async function go(): Promise<void> {
  await drive.prepare({
    curve, name: curve.name, place: curve.place, speed: mphToMps(Number(asked.get('mph')) || 45),
    surface: SURFACES.find(({ id }) => id === asked.get('road'))?.id ?? 'snow',
    tyres: TYRES.find((id) => id === asked.get('tyres')) ?? 'allSeason',
    car: STARTERS.find(({ shape }) => shape === asked.get('car')) ?? STARTERS[2],
  });
  await drive.show();
}
const drive = createDrive({
  onBack: () => void drive.hide().then(go),
  next: () => () => {
    curve = builtInCurves[(builtInCurves.findIndex(({ id }) => id === curve.id) + 1) % builtInCurves.length];
    void drive.hide().then(go);
  },
});
document.body.append(drive.element);
if (!asked.has('wait')) await go();
// So it can be worked from the console.
Object.assign(window, { drive });
