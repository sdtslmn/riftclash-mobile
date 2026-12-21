import { describe, expect, it } from 'vitest';
import { SUB } from '../src/config';
import { step } from '../src/sim/step';
import { addUnit, createGame, isAlly, isHostile } from '../src/sim/world';
import { botMatch, buildings, run, units } from './helpers';

describe('teams and multi-player games', () => {
  it('creates 4 players on a larger map, one per corner', () => {
    const s = createGame({ seed: 8, teams: [0, 1, 2, 3] });
    expect(s.players.length).toBe(4);
    expect(s.map.w).toBe(112);
    const cores = [0, 1, 2, 3].map((p) => buildings(s, p, 'core')[0]!);
    const corners = new Set(cores.map((c) => `${c.tx < 64 ? 'L' : 'R'}${c.ty < 64 ? 'T' : 'B'}`));
    expect(corners.size).toBe(4);
  });

  it('puts 2v2 teammates on the same side of the map', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const s = createGame({ seed, teams: [0, 1, 0, 1] });
      const c = [0, 1, 2, 3].map((p) => buildings(s, p, 'core')[0]!);
      const sameSide = (a: number, b: number): boolean => (c[a]!.tx < 64) === (c[b]!.tx < 64) || (c[a]!.ty < 64) === (c[b]!.ty < 64);
      expect(sameSide(0, 2)).toBe(true);
      expect(sameSide(1, 3)).toBe(true);
    }
  });

  it('treats teammates as allies with shared vision', () => {
    const s = createGame({ seed: 8, teams: [0, 1, 0, 1] });
    const ally = buildings(s, 2, 'core')[0]!;
    const enemy = buildings(s, 1, 'core')[0]!;
    expect(isAlly(s, 0, ally)).toBe(true);
    expect(isHostile(s, 0, ally)).toBe(false);
    expect(isHostile(s, 0, enemy)).toBe(true);
    const i = Math.floor(ally.y / SUB) * s.map.w + Math.floor(ally.x / SUB);
    expect(s.fog[0]!.visible[i]).toBe(1);
  });

  it('ignores attack orders on allies', () => {
    const s = createGame({ seed: 8, teams: [0, 1, 0, 1] });
    const core = buildings(s, 0, 'core')[0]!;
    const t = addUnit(s, 'trooper', 0, core.x, core.y + 4 * SUB);
    const friend = addUnit(s, 'trooper', 2, core.x + SUB, core.y + 4 * SUB);
    step(s, [{ t: 'attack', player: 0, ids: [t.id], target: friend.id }]);
    run(s, 60);
    expect(friend.hp).toBe(friend.maxHp);
  });

  it('eliminates a player with no structures and removes their units', () => {
    const s = createGame({ seed: 8, teams: [0, 1, 2] });
    for (const b of buildings(s, 2)) b.dead = true;
    step(s, []);
    expect(s.players[2]!.alive).toBe(false);
    expect(units(s, 2).length).toBe(0);
    expect(s.winner).toBe(-1);
    for (const b of buildings(s, 1)) b.dead = true;
    step(s, []);
    expect(s.winner).toBe(0);
  });

  it('a 2v2 team wins once both enemies are gone', () => {
    const s = createGame({ seed: 8, teams: [0, 1, 0, 1] });
    for (const b of buildings(s, 1)) b.dead = true;
    step(s, []);
    expect(s.winner).toBe(-1);
    for (const b of buildings(s, 3)) b.dead = true;
    step(s, []);
    expect(s.winner).toBe(0);
  });

  it('four bots in a free-for-all finish with one winner', () => {
    const m = botMatch(31, ['hard', 'easy', 'easy', 'easy'], [0, 1, 2, 3]);
    const t0 = performance.now();
    m.run(20 * 60 * 40);
    console.log(`FFA: winner team ${m.state.winner} at ${(m.state.tick / 1200).toFixed(1)} min, ${(performance.now() - t0).toFixed(0)} ms`);
    expect(m.state.winner).toBe(0);
  });

  it('two hard bots beat two easy bots in a 2v2', () => {
    const m = botMatch(41, ['hard', 'easy', 'hard', 'easy'], [0, 1, 0, 1]);
    m.run(20 * 60 * 30);
    console.log(`2v2: winner team ${m.state.winner} at ${(m.state.tick / 1200).toFixed(1)} min`);
    expect(m.state.winner).toBe(0);
  });
});
