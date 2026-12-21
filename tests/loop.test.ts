import { describe, expect, it } from 'vitest';
import { advance } from '../src/loop';

describe('fixed timestep accumulator', () => {
  it('runs whole ticks and keeps the remainder', () => {
    const r = advance(0, 120, 50, 5);
    expect(r.ticks).toBe(2);
    expect(r.acc).toBeCloseTo(20);
  });
  it('accumulates across frames', () => {
    let acc = 0;
    let total = 0;
    for (let i = 0; i < 60; i++) {
      const r = advance(acc, 1000 / 60, 50, 5);
      acc = r.acc;
      total += r.ticks;
    }
    expect(total).toBe(20);
  });
  it('caps catch-up after a long pause', () => {
    const r = advance(0, 10_000, 50, 5);
    expect(r.ticks).toBe(5);
    expect(r.acc).toBe(0);
  });
});
