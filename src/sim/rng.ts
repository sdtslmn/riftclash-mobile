/**
 * Seeded mulberry32 RNG. The state lives in a plain object so it can be part of
 * serialized game state. Uses only integer ops, so it is identical on every engine.
 */
export interface RngHolder {
  rng: number;
}

export function rngNext(h: RngHolder): number {
  let t = (h.rng = (h.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

/** Integer in [0, n). */
export function rngInt(h: RngHolder, n: number): number {
  return rngNext(h) % n;
}

/** Float in [0, 1). Only + - * / are used on the result, which is deterministic. */
export function rngFloat(h: RngHolder): number {
  return rngNext(h) / 4294967296;
}

export class Rng implements RngHolder {
  rng: number;
  constructor(seed: number) {
    this.rng = seed | 0;
  }
  next(): number {
    return rngNext(this);
  }
  int(n: number): number {
    return rngInt(this, n);
  }
  float(): number {
    return rngFloat(this);
  }
}
