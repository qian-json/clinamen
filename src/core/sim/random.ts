/** Seeded random numbers, so the same question always gets the same answer. */
export class Random {
  private a: number;
  private spare = Number.NaN;

  constructor(seed: number) {
    this.a = seed >>> 0;
  }

  /** Even spread over [0, 1). This is the mulberry32 generator. */
  next(): number {
    this.a = (this.a + 0x6d2b79f5) | 0;
    let t = Math.imul(this.a ^ (this.a >>> 15), 1 | this.a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Bell curve with mean 0 and spread 1 (Marsaglia's polar method). */
  gauss(): number {
    if (!Number.isNaN(this.spare)) {
      const value = this.spare;
      this.spare = Number.NaN;
      return value;
    }
    let a: number;
    let b: number;
    let q: number;
    do {
      a = 2 * this.next() - 1;
      b = 2 * this.next() - 1;
      q = a * a + b * b;
    } while (q >= 1 || q === 0);
    const k = Math.sqrt((-2 * Math.log(q)) / q);
    this.spare = b * k;
    return a * k;
  }
}
