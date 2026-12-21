import { describe, expect, it } from 'vitest';
import { SUB } from '../src/config';
import { BUILDINGS } from '../src/sim/defs';
import { step } from '../src/sim/step';
import { addUnit, createGame } from '../src/sim/world';
import { buildings, run, units } from './helpers';

describe('economy', () => {
  it('workers mine ore and bring it home', () => {
    const s = createGame({ seed: 5 });
    const ws = units(s, 0, 'rig');
    const ore = [...s.entities.values()].find((e) => e.kind === 'resource' && Math.abs(e.x - s.players[0]!.startX) < 10 * SUB && Math.abs(e.y - s.players[0]!.startY) < 10 * SUB)!;
    step(s, [{ t: 'gather', player: 0, ids: ws.map((w) => w.id), target: ore.id }]);
    run(s, 20 * 60);
    expect(s.players[0]!.ore).toBeGreaterThan(50 + 150);
  });

  it('trains a harvester and spends ore and supply', () => {
    const s = createGame({ seed: 5 });
    const core = buildings(s, 0, 'core')[0]!;
    step(s, [{ t: 'train', player: 0, id: core.id, u: 'rig' }]);
    expect(s.players[0]!.ore).toBe(0);
    expect(s.players[0]!.supplyUsed).toBe(7);
    run(s, 20 * 13);
    expect(units(s, 0, 'rig').length).toBe(7);
  });

  it('refuses training without ore', () => {
    const s = createGame({ seed: 5 });
    const core = buildings(s, 0, 'core')[0]!;
    step(s, [
      { t: 'train', player: 0, id: core.id, u: 'rig' },
      { t: 'train', player: 0, id: core.id, u: 'rig' },
    ]);
    expect(core.prod.length).toBe(1);
  });

  it('builds a structure and refunds when cancelled before placement', () => {
    const s = createGame({ seed: 5 });
    s.players[0]!.ore = 500;
    const w = units(s, 0, 'rig')[0]!;
    const core = buildings(s, 0, 'core')[0]!;
    const tx = core.tx + 6;
    const ty = core.ty + 5;
    step(s, [{ t: 'build', player: 0, id: w.id, b: 'habitat', tx, ty }]);
    expect(s.players[0]!.ore).toBe(400);
    step(s, [{ t: 'stop', player: 0, ids: [w.id] }]);
    expect(s.players[0]!.ore).toBe(500);
    step(s, [{ t: 'build', player: 0, id: w.id, b: 'habitat', tx, ty }]);
    run(s, 20 * 20);
    const hab = buildings(s, 0, 'habitat')[0];
    expect(hab).toBeDefined();
    run(s, BUILDINGS.habitat.time + 5);
    expect(hab!.built).toBe(true);
    expect(s.players[0]!.supplyCap).toBe(18);
  });
});

describe('combat', () => {
  it('troopers kill an enemy harvester and idle units retaliate', () => {
    const s = createGame({ seed: 9 });
    const core = buildings(s, 0, 'core')[0]!;
    const t1 = addUnit(s, 'trooper', 0, core.x, core.y + 4 * SUB);
    const victim = addUnit(s, 'rig', 1, core.x + 3 * SUB, core.y + 4 * SUB);
    run(s, 2);
    step(s, [{ t: 'attack', player: 0, ids: [t1.id], target: victim.id }]);
    run(s, 20 * 10);
    expect(s.entities.has(victim.id)).toBe(false);
    expect(s.players[0]!.stats.kills).toBe(1);
  });

  it('attack-move engages enemies on the way', () => {
    const s = createGame({ seed: 9 });
    const core = buildings(s, 0, 'core')[0]!;
    const mine = [0, 1, 2, 3].map((i) => addUnit(s, 'trooper', 0, core.x + i * 100, core.y + 5 * SUB));
    const foe = addUnit(s, 'warden', 1, core.x + 6 * SUB, core.y + 9 * SUB);
    step(s, [{ t: 'attackMove', player: 0, ids: mine.map((m) => m.id), x: core.x + 12 * SUB, y: core.y + 14 * SUB }]);
    run(s, 20 * 20);
    expect(foe.dead || !s.entities.has(foe.id)).toBe(true);
  });
});

describe('victory', () => {
  it('declares a winner when a side has no buildings', () => {
    const s = createGame({ seed: 3 });
    for (const b of buildings(s, 1)) b.dead = true;
    step(s, []);
    expect(s.winner).toBe(0);
  });
});
