import { describe, expect, it } from 'vitest';
import { SUB } from '../src/config';
import { BUILDINGS, FACTIONS, FACTION_IDS, UNITS, modeArmy, modeBuilds, modeProduction } from '../src/sim/defs';
import { hashState } from '../src/sim/hash';
import { canHit } from '../src/sim/orders';
import { step } from '../src/sim/step';
import type { GameMode, GameState } from '../src/sim/types';
import { addUnit, canPlace, createGame, passableTile } from '../src/sim/world';
import { botMatch, buildings, run, units } from './helpers';

const MODES: GameMode[] = ['naval', 'air'];

/** Every water tile reachable from (sx, sy) by swimming. */
function seaFrom(s: GameState, sx: number, sy: number): Uint8Array {
  const { w, h } = s.map;
  const seen = new Uint8Array(w * h);
  const stack = [sy * w + sx];
  seen[stack[0]!] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    const y = (i - x) / w;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (!seen[j] && s.map.swim[j]) {
        seen[j] = 1;
        stack.push(j);
      }
    }
  }
  return seen;
}

describe('game modes', () => {
  it('every faction has a full roster in each mode', () => {
    for (const id of FACTION_IDS) {
      for (const mode of MODES) {
        const prod = modeProduction(FACTIONS[id], mode);
        const domain = mode === 'naval' ? 'water' : 'air';
        expect(BUILDINGS[prod].faction).toBe(id);
        expect(modeArmy(FACTIONS[id], mode).length).toBe(3);
        for (const u of modeArmy(FACTIONS[id], mode)) {
          expect(BUILDINGS[prod].trains).toContain(u);
          expect(UNITS[u].domain).toBe(domain);
          expect(UNITS[u].faction).toBe(id);
        }
        expect(modeBuilds(FACTIONS[id], mode)).toContain(prod);
        expect(modeBuilds(FACTIONS[id], mode)).not.toContain(FACTIONS[id].production);
      }
      expect(BUILDINGS[modeProduction(FACTIONS[id], 'naval')].shore).toBe(true);
    }
  });

  it('naval games always use the Archipelago and other modes never do', () => {
    expect(createGame({ seed: 4, mode: 'naval', map: 'plains' }).mapType).toBe('islands');
    expect(createGame({ seed: 4, mode: 'air', map: 'islands' }).mapType).not.toBe('islands');
    expect(createGame({ seed: 4, mode: 'classic', map: 'islands' }).mapType).not.toBe('islands');
  });

  it('every start on the Archipelago touches one shared sea', () => {
    for (const seed of [1, 2, 3, 50, 1017]) {
      for (const teams of [[0, 1], [0, 1, 2, 3]]) {
        const s = createGame({ seed, teams, mode: 'naval' });
        let first: Uint8Array | null = null;
        for (const p of s.players) {
          const docks = (() => {
            for (let r = 3; r < 26; r++) {
              for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
                const tx = Math.floor(p.startX / SUB) + dx;
                const ty = Math.floor(p.startY / SUB) + dy;
                if (canPlace(s, p.id, modeProduction(FACTIONS[p.faction], 'naval'), tx, ty).ok) return { tx, ty };
              }
            }
            return null;
          })();
          expect(docks, `seed ${seed} player ${p.id} has a coast to build docks on`).not.toBeNull();
          // Find a water tile next to that dock spot and check it reaches the others.
          let water: [number, number] | null = null;
          for (let dy = -2; dy <= 4 && !water; dy++) for (let dx = -2; dx <= 4 && !water; dx++) {
            if (passableTile(s, docks!.tx + dx, docks!.ty + dy, 'water')) water = [docks!.tx + dx, docks!.ty + dy];
          }
          expect(water).not.toBeNull();
          if (!first) first = seaFrom(s, water![0], water![1]);
          else expect(first[water![1] * s.map.w + water![0]]).toBe(1);
        }
      }
    }
  });

  it('shore buildings must be placed on the coast', () => {
    const s = createGame({ seed: 8, mode: 'naval' });
    const p = s.players[0]!;
    const cx = Math.floor(p.startX / SUB);
    const cy = Math.floor(p.startY / SUB);
    let inland = 0;
    let coast = 0;
    for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) {
      if (!canPlace(s, 0, 'garrison', cx + dx, cy + dy).ok) continue;
      const shipyard = canPlace(s, 0, 'shipyard', cx + dx, cy + dy);
      if (shipyard.ok) coast++;
      else inland++;
    }
    expect(inland).toBeGreaterThan(0);
    expect(coast).toBeGreaterThan(0);
  });

  it('targeting follows each unit kind', () => {
    const s = createGame({ seed: 5, mode: 'air' });
    const at = (t: Parameters<typeof addUnit>[1], o: number) => addUnit(s, t, o, 30 * SUB, 30 * SUB);
    const marine = at('trooper', 0);
    const zealot = at('raider', 1);
    const fighter = at('interceptor', 0);
    const bomber = at('bomber', 0);
    const ship = at('cutter', 1);
    expect(canHit(marine, fighter)).toBe(true);
    expect(canHit(zealot, fighter)).toBe(false); // melee cannot reach the air
    expect(canHit(bomber, fighter)).toBe(false); // bombs only fall on the surface
    expect(canHit(bomber, ship)).toBe(true);
    expect(canHit(ship, fighter)).toBe(false); // ships have no anti-air
    expect(canHit(fighter, ship)).toBe(true);
  });

  it('aircraft fly over rock and ships stay on water', () => {
    const s = createGame({ seed: 6, mode: 'naval' });
    const p = s.players[0]!;
    // A plane crosses the whole map in a straight line, whatever is under it.
    const plane = addUnit(s, 'interceptor', 0, 4 * SUB, 4 * SUB);
    run(s, 1, () => [{ t: 'move', player: 0, ids: [plane.id], x: (s.map.w - 5) * SUB, y: (s.map.h - 5) * SUB }]);
    run(s, 20 * 40);
    expect(Math.hypot(plane.x - (s.map.w - 5) * SUB, plane.y - (s.map.h - 5) * SUB)).toBeLessThan(2 * SUB);
    // A ship told to sail onto an island stops at the water's edge.
    let wx = -1;
    let wy = -1;
    for (let r = 4; r < 30 && wx < 0; r++) {
      for (let d = -r; d <= r && wx < 0; d++) {
        const tx = Math.floor(p.startX / SUB) + d;
        const ty = Math.floor(p.startY / SUB) + r;
        if (passableTile(s, tx, ty, 'water')) { wx = tx; wy = ty; }
      }
    }
    const boat = addUnit(s, 'cutter', 0, wx * SUB + SUB / 2, wy * SUB + SUB / 2);
    run(s, 1, () => [{ t: 'move', player: 0, ids: [boat.id], x: p.startX, y: p.startY }]);
    for (let i = 0; i < 20 * 20; i++) {
      step(s, []);
      expect(passableTile(s, Math.floor(boat.x / SUB), Math.floor(boat.y / SUB), 'water')).toBe(true);
    }
  });

  it('only the mode\'s own buildings can be ordered', () => {
    const s = createGame({ seed: 9, mode: 'air', factions: ['horde', 'synod'] });
    const crawler = units(s, 0, 'crawler')[0]!;
    const p = s.players[0]!;
    const cx = Math.floor(p.startX / SUB);
    const cy = Math.floor(p.startY / SUB);
    let spot: { tx: number; ty: number } | null = null;
    for (let r = 4; r < 20 && !spot; r++) {
      for (let dy = -r; dy <= r && !spot; dy++) for (let dx = -r; dx <= r && !spot; dx++) {
        if (canPlace(s, 0, 'pit', cx + dx, cy + dy).ok) spot = { tx: cx + dx, ty: cy + dy };
      }
    }
    // The ground army's pit is not available in Air War.
    run(s, 2, () => [{ t: 'build', player: 0, id: crawler.id, b: 'pit', tx: spot!.tx, ty: spot!.ty }]);
    run(s, 20 * 30);
    expect(buildings(s, 0, 'pit').length).toBe(0);
  });

  for (const mode of MODES) {
    it(`${mode}: bot matches are deterministic`, () => {
      const a = botMatch(31, ['normal', 'hard'], [0, 1], ['synod', 'horde'], undefined, mode);
      const b = botMatch(31, ['normal', 'hard'], [0, 1], ['synod', 'horde'], undefined, mode);
      for (let i = 0; i < 4; i++) {
        a.run(1200);
        b.run(1200);
        expect(hashState(a.state)).toBe(hashState(b.state));
      }
    });

    it(`${mode}: bots build the mode's army and finish a game`, () => {
      const m = botMatch(41, ['hard', 'easy'], [0, 1], ['directorate', 'horde'], undefined, mode);
      m.run(20 * 60 * 8);
      const army = modeArmy(FACTIONS.directorate, mode);
      expect(units(m.state, 0).some((u) => army.includes(u.type as never))).toBe(true);
      expect(buildings(m.state, 0, modeProduction(FACTIONS.directorate, mode)).length).toBeGreaterThan(0);
      expect(units(m.state, 0, 'trooper').length).toBe(0);
      m.run(20 * 60 * 22);
      expect(m.state.winner).toBe(0);
    });
  }
});

describe('auto-repeat production', () => {
  it('keeps training the chosen unit while ore and supply allow', () => {
    const s = createGame({ seed: 12, factions: ['directorate', 'horde'] });
    const main = buildings(s, 0, FACTIONS.directorate.main)[0]!;
    const worker = FACTIONS.directorate.worker;
    s.players[0]!.ore = 400;
    run(s, 1, () => [{ t: 'repeat', player: 0, ids: [main.id], u: worker }]);
    expect(main.repeat).toBe(worker);
    const before = units(s, 0, worker).length;
    run(s, 20 * 60);
    expect(units(s, 0, worker).length).toBeGreaterThanOrEqual(before + 3);
    // Switching it off stops new items from being queued.
    run(s, 1, () => [{ t: 'repeat', player: 0, ids: [main.id], u: null }]);
    run(s, 20 * 30);
    expect(main.prod.length).toBe(0);
  });

  it('ignores units the building cannot train', () => {
    const s = createGame({ seed: 12, factions: ['directorate', 'horde'] });
    const main = buildings(s, 0, FACTIONS.directorate.main)[0]!;
    run(s, 1, () => [{ t: 'repeat', player: 0, ids: [main.id], u: 'trooper' }]);
    expect(main.repeat).toBeNull();
  });
});
