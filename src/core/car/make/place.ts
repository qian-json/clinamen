/** Finding spots on the body to put things. */
import { gradient } from './mesh';
import { body } from './shape';

/** Where a path from inside the body to outside it crosses the surface, as a share of the way. */
function crossing(at: (t: number) => number[]) {
  let inner = 0, outer = 1;
  for (let i = 0; i < 40; i++) {
    const t = (inner + outer) / 2, [x, y, z] = at(t);
    if (body(x, y, z) < 0) inner = t;
    else outer = t;
  }
  return at(inner);
}

/** The spot on the body nearest to a guess, lifted off the surface, and which way is out there. */
export function onBody(guess: number[], lift: number) {
  const at = [...guess], up = [0, 0, 0];
  for (let i = 0; i < 12; i++) {
    const s = body(at[0], at[1], at[2]) / gradient(body, at[0], at[1], at[2], up);
    for (let c = 0; c < 3; c++) at[c] -= up[c] * s;
  }
  return { at: at.map((v, c) => v + up[c] * lift), up };
}

/** The spot on the roof straight above or below. */
export function onRoof(x: number, y: number, lift: number) {
  const [, , z] = crossing((t) => [x, y, 1.3 + 0.4 * t]);
  return [x, y, z + lift];
}

/** The very front of the nose (1) or back of the tail (-1) at a height. */
export const endAt = (z: number, facing: 1 | -1) => crossing((t) => [facing * (1.6 + t), 0, z])[0];

/** The nose's surface at a distance round from the middle of the car. */
export const onNose = (round: number, z: number) => crossing((t) => [2.085 + 0.2 + 0.8 * t - round, 0.2 + 0.8 * t, z]);
