import type { Random } from './random';

/**
 * Look for numbers that bring `cost` to zero or below, starting from a first guess. Stops as soon as it
 * does, or after `tries`. The caller keeps the best one it saw.
 *
 * This is CMA-ES (covariance matrix adaptation, by Nikolaus Hansen): try a small cloud of guesses, move
 * toward the better half, and stretch the cloud along the directions that have been paying off. It needs
 * no gradients, which suits a car that can suddenly lose grip. `spread` is how far each number may
 * reasonably be off.
 */
export function improve(
  cost: (x: Float64Array) => number,
  guess: Float64Array,
  spread: Float64Array,
  tries: number,
  random: Random,
): void {
  const n = guess.length;
  const cloud = 8 + 2 * Math.floor(1.5 * Math.log(n));
  const keep = cloud >> 1;

  const weights = new Float64Array(keep);
  let sum = 0;
  for (let i = 0; i < keep; i++) sum += weights[i] = Math.log(keep + 0.5) - Math.log(i + 1);
  let squares = 0;
  for (let i = 0; i < keep; i++) squares += (weights[i] /= sum) ** 2;
  const strength = 1 / squares;

  // Learning rates from Hansen's tutorial.
  const pathRate = 4 / (n + 4);
  const stepRate = (strength + 2) / (n + strength + 3);
  const oneRate = 2 / ((n + 1.3) ** 2 + strength);
  const manyRate = Math.min(1 - oneRate, (2 * (strength - 2 + 1 / strength)) / ((n + 2) ** 2 + strength));
  const damping = 1 + stepRate + 2 * Math.max(0, Math.sqrt((strength - 1) / (n + 1)) - 1);
  const typical = Math.sqrt(n) * (1 - 1 / (4 * n) + 1 / (21 * n * n));

  let tried = 1;
  if (cost(guess) <= 0) return;

  const mean = guess.slice();
  let size = 1;
  const shape = identity(n);
  const root = identity(n);
  const stepPath = new Float64Array(n);
  const shapePath = new Float64Array(n);
  const z = Array.from({ length: cloud }, () => new Float64Array(n));
  const y = Array.from({ length: cloud }, () => new Float64Array(n));
  const x = new Float64Array(n);
  const costs = new Float64Array(cloud);
  const order = Array.from({ length: cloud }, (_, i) => i);
  const moveZ = new Float64Array(n);
  const moveY = new Float64Array(n);

  for (let round = 0; tried < tries && size > 1e-3; round++) {
    for (let i = 0; i < cloud; i++) {
      for (let a = 0; a < n; a++) z[i][a] = random.gauss();
      for (let a = 0; a < n; a++) {
        let value = 0;
        for (let b = 0; b <= a; b++) value += root[a * n + b] * z[i][b];
        y[i][a] = value;
        x[a] = mean[a] + size * spread[a] * value;
      }
      costs[i] = cost(x);
      tried++;
      if (costs[i] <= 0) return;
    }
    order.sort((a, b) => costs[a] - costs[b]);

    let length = 0;
    for (let a = 0; a < n; a++) {
      moveZ[a] = moveY[a] = 0;
      for (let i = 0; i < keep; i++) {
        moveZ[a] += weights[i] * z[order[i]][a];
        moveY[a] += weights[i] * y[order[i]][a];
      }
      mean[a] += size * spread[a] * moveY[a];
      stepPath[a] = (1 - stepRate) * stepPath[a] + Math.sqrt(stepRate * (2 - stepRate) * strength) * moveZ[a];
      length += stepPath[a] ** 2;
    }
    length = Math.sqrt(length);
    const steady = length / Math.sqrt(1 - (1 - stepRate) ** (2 * round + 2)) < (1.4 + 2 / (n + 1)) * typical;
    for (let a = 0; a < n; a++) {
      shapePath[a] = (1 - pathRate) * shapePath[a];
      if (steady) shapePath[a] += Math.sqrt(pathRate * (2 - pathRate) * strength) * moveY[a];
    }
    for (let a = 0; a < n; a++) {
      for (let b = 0; b <= a; b++) {
        let many = 0;
        for (let i = 0; i < keep; i++) many += weights[i] * y[order[i]][a] * y[order[i]][b];
        shape[a * n + b] =
          (1 - oneRate - manyRate) * shape[a * n + b] + oneRate * shapePath[a] * shapePath[b] + manyRate * many;
      }
    }
    size *= Math.exp((stepRate / damping) * (length / typical - 1));
    if (round % 3 === 2) squareRoot(shape, root, n);
  }
}

function identity(n: number): Float64Array {
  const m = new Float64Array(n * n);
  for (let i = 0; i < n; i++) m[i * n + i] = 1;
  return m;
}

/** Lower triangle L with L L' = m (Cholesky). */
function squareRoot(m: Float64Array, out: Float64Array, n: number): void {
  for (let a = 0; a < n; a++) {
    for (let b = 0; b <= a; b++) {
      let value = m[a * n + b];
      for (let k = 0; k < b; k++) value -= out[a * n + k] * out[b * n + k];
      out[a * n + b] = a === b ? Math.sqrt(Math.max(value, 1e-14)) : value / out[b * n + b];
    }
  }
}
