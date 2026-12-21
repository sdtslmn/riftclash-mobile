import { describe, expect, it } from 'vitest';
import { MAP_IDS, generateMap } from '../src/sim/map';

function reachable(walk: Uint8Array, w: number, h: number, sx: number, sy: number): Uint8Array {
  const seen = new Uint8Array(w * h);
  const st = [sy * w + sx];
  seen[sy * w + sx] = 1;
  while (st.length) {
    const i = st.pop()!;
    const x = i % w, y = (i / w) | 0;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (seen[j] || !walk[j]) continue;
      seen[j] = 1;
      st.push(j);
    }
  }
  return seen;
}

describe('map generation', () => {
  it('is identical for the same seed', () => {
    const a = generateMap(42);
    const b = generateMap(42);
    expect(Array.from(a.map.tiles)).toEqual(Array.from(b.map.tiles));
    expect(a.ore).toEqual(b.ore);
  });
  it('differs between seeds', () => {
    expect(Array.from(generateMap(1).map.tiles)).not.toEqual(Array.from(generateMap(2).map.tiles));
  });
  it('every map type is mirrored four ways and fully connected', () => {
    for (const type of MAP_IDS) for (const players of [2, 4]) {
      for (const seed of [1, 7, 42, 1337, 98765]) {
        const g = generateMap(seed, players, type);
        const { w, h, tiles, walk } = g.map;
        expect(w).toBe(players === 2 ? 80 : 112);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            expect(tiles[y * w + x]).toBe(tiles[y * w + (w - 1 - x)]);
            expect(tiles[y * w + x]).toBe(tiles[(h - 1 - y) * w + x]);
          }
        }
        const s = g.starts[0]!;
        const seen = reachable(walk, w, h, s.tx + 2, s.ty + 1);
        for (const st of [...g.starts, ...g.expansions]) expect(seen[(st.ty + 1) * w + st.tx + 2]).toBe(1);
        for (let i = 0; i < walk.length; i++) if (walk[i]) expect(seen[i]).toBe(1);
        expect(g.starts.length).toBe(4);
        expect(g.ore.length).toBe(4 * (8 + 6 + 6));
      }
    }
  });
  it('map types look different from each other', () => {
    const water = (t: Uint8Array) => t.filter((v) => v === 3).length;
    const rock = (t: Uint8Array) => t.filter((v) => v === 4).length;
    const gens = Object.fromEntries(MAP_IDS.map((m) => [m, generateMap(5, 2, m).map.tiles]));
    expect(rock(gens.canyons!)).toBeGreaterThan(rock(gens.plains!) * 2);
    expect(water(gens.crater!)).toBeGreaterThan(water(gens.plains!) * 2);
    expect(water(gens.rivers!)).toBeGreaterThan(water(gens.plains!));
  });
});
