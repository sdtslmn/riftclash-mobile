import { describe, expect, it } from 'vitest';
import { Pathfinder } from '../src/sim/pathfinding';

function grid(rows: string[]): { walk: Uint8Array; occ: Int32Array; w: number; h: number } {
  const h = rows.length, w = rows[0]!.length;
  const walk = new Uint8Array(w * h);
  rows.forEach((r, y) => [...r].forEach((c, x) => (walk[y * w + x] = c === '#' ? 0 : 1)));
  return { walk, occ: new Int32Array(w * h), w, h };
}

describe('Pathfinder', () => {
  it('finds a path around a wall', () => {
    const g = grid(['.....', '.###.', '.#...', '.#.#.', '...#.']);
    const pf = new Pathfinder(g.w, g.h);
    const p = pf.find(g.walk, g.occ, 0, 4, 2, 2, 1000)!;
    expect(p).not.toBeNull();
    expect(p[p.length - 1]).toBe(2 * g.w + 2);
    for (const i of p) expect(g.walk[i]).toBe(1);
  });
  it('does not cut corners', () => {
    const g = grid(['.#', '#.']);
    const pf = new Pathfinder(g.w, g.h);
    expect(pf.find(g.walk, g.occ, 0, 0, 1, 1, 100)).toBeNull();
  });
  it('returns a partial path toward an unreachable goal', () => {
    const g = grid(['....#.', '....#.', '....#.']);
    const pf = new Pathfinder(g.w, g.h);
    const p = pf.find(g.walk, g.occ, 0, 1, 5, 1, 1000)!;
    expect(p).not.toBeNull();
    expect(p[p.length - 1]! % g.w).toBe(3);
  });
  it('treats occupied tiles as blocked', () => {
    const g = grid(['...', '...', '...']);
    g.occ[1] = 5; g.occ[4] = 5; g.occ[7] = 5;
    const pf = new Pathfinder(g.w, g.h);
    expect(pf.find(g.walk, g.occ, 0, 0, 2, 0, 100)).toBeNull();
  });
});
