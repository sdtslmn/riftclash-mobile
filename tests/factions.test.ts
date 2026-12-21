import { describe, expect, it } from 'vitest';
import { SUB } from '../src/config';
import { BUILDINGS, FACTIONS, FACTION_IDS, UNITS } from '../src/sim/defs';
import { hashState } from '../src/sim/hash';
import { step } from '../src/sim/step';
import type { BuildingType, FactionId } from '../src/sim/types';
import { addUnit, canPlace, createGame } from '../src/sim/world';
import { aiMatch, buildings, run, units } from './helpers';

const game = (f0: FactionId, f1: FactionId = 'directorate') => createGame({ seed: 9, factions: [f0, f1] });

/** A free spot near the player's main for a building of this type. */
function spot(s: ReturnType<typeof createGame>, p: number, type: BuildingType) {
  const pl = s.players[p]!;
  const cx = Math.floor(pl.startX / SUB);
  const cy = Math.floor(pl.startY / SUB);
  for (let r = 4; r < 20; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (canPlace(s, p, type, cx + dx, cy + dy).ok) return { tx: cx + dx, ty: cy + dy };
    }
  }
  throw new Error('no spot');
}

describe('factions', () => {
  it('every faction is complete and self-consistent', () => {
    for (const id of FACTION_IDS) {
      const f = FACTIONS[id];
      expect(UNITS[f.worker].worker).toBe(true);
      expect(BUILDINGS[f.main].main).toBe(true);
      expect(BUILDINGS[f.main].trains).toContain(f.worker);
      expect(BUILDINGS[f.supply].supply).toBeGreaterThan(0);
      expect(BUILDINGS[f.defense].damage).toBeGreaterThan(0);
      for (const u of f.army) expect(BUILDINGS[f.production].trains).toContain(u);
      for (const b of f.builds) expect(BUILDINGS[b].faction).toBe(id);
      for (const b of f.builds) for (const t of BUILDINGS[b].trains) expect(UNITS[t].faction).toBe(id);
    }
  });

  it('starts each player with their own faction', () => {
    const s = createGame({ seed: 3, teams: [0, 1, 2], factions: ['directorate', 'horde', 'synod'] });
    expect(buildings(s, 0, 'core').length).toBe(1);
    expect(buildings(s, 1, 'warren').length).toBe(1);
    expect(buildings(s, 2, 'sanctum').length).toBe(1);
    expect(units(s, 1, 'crawler').length).toBe(6);
    expect(units(s, 2, 'lifter')[0]!.shield).toBe(20);
  });

  it('players cannot build structures of another faction', () => {
    const s = game('horde');
    const w = units(s, 0, 'crawler')[0]!;
    s.players[0]!.ore = 1000;
    step(s, [{ t: 'build', player: 0, id: w.id, b: 'habitat', tx: 5, ty: 5 }]);
    expect(s.players[0]!.ore).toBe(1000);
  });

  it('Horde Crawlers turn into the building', () => {
    const s = game('horde');
    s.players[0]!.ore = 500;
    const w = units(s, 0, 'crawler')[0]!;
    const at = spot(s, 0, 'den');
    run(s, 1, () => [{ t: 'build', player: 0, id: w.id, b: 'den', tx: at.tx, ty: at.ty }]);
    run(s, 400);
    expect(s.entities.has(w.id)).toBe(false);
    expect(units(s, 0, 'crawler').length).toBe(5);
    expect(buildings(s, 0, 'den').length).toBe(1);
    expect(s.players[0]!.stats.unitsLost).toBe(0);
    run(s, BUILDINGS.den.time);
    expect(buildings(s, 0, 'den')[0]!.built).toBe(true);
  });

  it('Directorate structures only grow while a Rig works on them, and Rigs repair', () => {
    const s = game('directorate');
    s.players[0]!.ore = 500;
    const w = units(s, 0, 'rig')[0]!;
    const at = spot(s, 0, 'habitat');
    run(s, 1, () => [{ t: 'build', player: 0, id: w.id, b: 'habitat', tx: at.tx, ty: at.ty }]);
    run(s, 200);
    const hab = buildings(s, 0, 'habitat')[0]!;
    expect(hab).toBeDefined();
    expect(w.order?.k).toBe('repair');
    const p0 = hab.progress;
    run(s, 50);
    expect(hab.progress).toBeGreaterThan(p0);
    // Pull the Rig away: construction stops.
    run(s, 1, () => [{ t: 'stop', player: 0, ids: [w.id] }]);
    const p1 = hab.progress;
    run(s, 60);
    expect(hab.progress).toBe(p1);
    // Send it back and let it finish.
    run(s, 1, () => [{ t: 'repair', player: 0, ids: [w.id], target: hab.id }]);
    run(s, BUILDINGS.habitat.time + 100);
    expect(hab.built).toBe(true);
    // Repair.
    hab.hp = 100;
    run(s, 1, () => [{ t: 'repair', player: 0, ids: [w.id], target: hab.id }]);
    run(s, 200);
    expect(hab.hp).toBeGreaterThan(150);
  });

  it('Synod structures need power and build themselves', () => {
    const s = game('synod');
    s.players[0]!.ore = 1000;
    const far = spot(s, 0, 'garrison');
    expect(canPlace(s, 0, 'gate', far.tx, far.ty).ok).toBe(false);
    const cat = spot(s, 0, 'conduit');
    const w = units(s, 0, 'lifter')[0]!;
    run(s, 1, () => [{ t: 'build', player: 0, id: w.id, b: 'conduit', tx: cat.tx, ty: cat.ty }]);
    run(s, 300);
    const c = buildings(s, 0, 'conduit')[0]!;
    expect(c).toBeDefined();
    expect(w.order?.k).not.toBe('build');
    run(s, BUILDINGS.conduit.time + 10);
    expect(c.built).toBe(true);
    expect(c.shield).toBe(BUILDINGS.conduit.shield);
    const g = spot(s, 0, 'gate');
    expect(canPlace(s, 0, 'gate', g.tx, g.ty).ok).toBe(true);
    const d = Math.hypot((g.tx + 1.5) * SUB - c.x, (g.ty + 1.5) * SUB - c.y);
    expect(d).toBeLessThanOrEqual(BUILDINGS.conduit.power);
  });

  it('shields absorb damage first and recharge; Horde regenerates', () => {
    const s = createGame({ seed: 4, factions: ['synod', 'horde'] });
    const sen = addUnit(s, 'sentinel', 0, 40 * SUB, 40 * SUB);
    const rai = addUnit(s, 'raider', 1, 40 * SUB + 120, 40 * SUB);
    run(s, 40);
    expect(sen.shield).toBeLessThan(UNITS.sentinel.shield);
    expect(sen.hp).toBe(60);
    // Separate them and wait: shields come back, the Raider heals.
    rai.dead = true;
    run(s, 2);
    const hurt = addUnit(s, 'raider', 1, 10 * SUB, 40 * SUB);
    hurt.hp = 10;
    run(s, 20 * 30);
    expect(sen.shield).toBe(UNITS.sentinel.shield);
    expect(hurt.hp).toBeGreaterThan(30);
  });

  it('every faction pairing plays out deterministically', () => {
    const pairs: [FactionId, FactionId][] = [['horde', 'synod'], ['synod', 'directorate']];
    for (const f of pairs) {
      const a = aiMatch(31, 'hard', 'hard', f, 'plains');
      const b = aiMatch(31, 'hard', 'hard', f, 'plains');
      a.run(6000);
      b.run(6000);
      expect(hashState(a.state)).toBe(hashState(b.state));
      for (const p of [0, 1]) {
        const army = units(a.state, p).filter((u) => !UNITS[u.type as keyof typeof UNITS].worker);
        expect(army.length + a.state.players[p]!.stats.unitsLost).toBeGreaterThan(4);
      }
    }
  });

  it('bots of each faction beat an Easy bot', () => {
    for (const f of FACTION_IDS) {
      const m = aiMatch(21, 'hard', 'easy', [f, 'directorate']);
      m.run(20 * 60 * 25);
      expect(m.state.winner, `${f} hard vs easy`).toBe(0);
    }
  });
});
