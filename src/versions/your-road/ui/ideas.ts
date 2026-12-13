/** Roads that came with the page, for someone who wants to look around or has no network. */
import { builtInCurve, toRoad, type BuiltInCurve } from '../../../core/road';
import { trapSvg } from '../map/traps';
import type { Idea } from './search';

const SHOWN = ['tail-of-the-dragon', 'innerbelt-curve', 'teton-pass', 'big-bend', 'appalachian-gap'];

export function roadIdeas(open: (curve: BuiltInCurve) => void): Idea[] {
  return SHOWN.flatMap((id) => {
    const curve = builtInCurve(id);
    if (!curve) return [];
    const { x, y, ds } = toRoad(curve);
    const lead = Math.max(22, Math.min(70, (curve.end - curve.start) * 0.45));
    const shape = Array.from(x, (value, i) => ({ x: value, y: y[i] })).filter((_, i) => i * ds >= curve.start - lead && i * ds <= curve.end + lead * 0.55);
    return [{ name: curve.name, detail: curve.place, sign: trapSvg(shape), choose: () => open(curve) }];
  });
}
