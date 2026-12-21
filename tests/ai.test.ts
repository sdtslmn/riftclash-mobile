import { describe, expect, it } from 'vitest';
import { hashState } from '../src/sim/hash';
import { aiMatch, buildings, units } from './helpers';

describe('determinism', () => {
  it('two identical AI matches produce identical states', () => {
    const a = aiMatch(2024, 'normal', 'hard');
    const b = aiMatch(2024, 'normal', 'hard');
    for (let i = 0; i < 6; i++) {
      a.run(1000);
      b.run(1000);
      expect(hashState(a.state)).toBe(hashState(b.state));
    }
  });
});

describe('AI', () => {
  it('builds an economy and an army', () => {
    const m = aiMatch(77, 'normal', 'normal');
    m.run(20 * 60 * 5);
    for (const p of [0, 1]) {
      expect(units(m.state, p, 'rig').length).toBeGreaterThanOrEqual(12);
      expect(buildings(m.state, p, 'garrison').length).toBeGreaterThanOrEqual(1);
      expect(buildings(m.state, p, 'habitat').length).toBeGreaterThanOrEqual(1);
      expect(units(m.state, p).length).toBeGreaterThan(units(m.state, p, 'rig').length);
    }
  });

  it('hard beats easy within 25 minutes', () => {
    for (const seed of [11, 12]) {
      const m = aiMatch(seed, 'hard', 'easy');
      const t0 = performance.now();
      m.run(20 * 60 * 25);
      const ms = performance.now() - t0;
      const s = m.state;
      console.log(`seed ${seed}: winner=${s.winner} tick=${s.tick} (${(s.tick / 1200).toFixed(1)} min) sim=${ms.toFixed(0)}ms`,
        JSON.stringify(s.players.map((p) => p.stats)));
      expect(s.winner).toBe(0);
    }
  });
});
