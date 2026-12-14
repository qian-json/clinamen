/** Finding spots on the body to put things. */
import { gradient, type Field } from './mesh';
import type { Model } from './model';

/** Where a path from inside the body to outside it crosses the surface, as a share of the way. */
function crossing(body: Field, at: (t: number) => number[]) {
  let inner = 0, outer = 1;
  for (let i = 0; i < 40; i++) {
    const t = (inner + outer) / 2, [x, y, z] = at(t);
    if (body(x, y, z) < 0) inner = t;
    else outer = t;
  }
  return at(inner);
}

/** The spot on the body nearest to a guess, lifted off the surface, and which way is out there. */
export function onBody({ body }: Model, guess: number[], lift: number) {
  const at = [...guess], up = [0, 0, 0];
  for (let i = 0; i < 12; i++) {
    const s = body(at[0], at[1], at[2]) / gradient(body, at[0], at[1], at[2], up);
    for (let c = 0; c < 3; c++) at[c] -= up[c] * s;
  }
  return { at: at.map((v, c) => v + up[c] * lift), up };
}

/** The spot on the roof straight above or below. */
export function onRoof({ body, design }: Model, x: number, y: number, lift: number) {
  const [, , z] = crossing(body, (t) => [x, y, design.tall - 0.45 + 0.6 * t]);
  return [x, y, z + lift];
}

/** The very front of the nose (1) or back of the tail (-1) at a height. */
export const endAt = ({ body, design }: Model, z: number, facing: 1 | -1) => {
  const tip = facing > 0 ? design.nose : design.tail;
  return crossing(body, (t) => [tip + facing * (t - 0.5), 0, z])[0];
};

/** The nose's surface at a distance round from the middle of the car. */
export const onNose = ({ body, design }: Model, round: number, z: number) => crossing(body, (t) => [design.nose + 0.2 + 0.8 * t - round, 0.2 + 0.8 * t, z]);

/** The car's side at a spot along it. */
export const onFlank = ({ body, design }: Model, x: number, z: number) => crossing(body, (t) => [x, 0.4 + t * (design.box[3] - 0.4), z])[1];
