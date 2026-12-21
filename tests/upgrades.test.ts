import { describe, expect, it } from 'vitest';
import { SUB } from '../src/config';
import { UPGRADES } from '../src/sim/defs';
import { carryAmount, unitArmor, unitDamage, unitRange, unitSpeed, unitSplash } from '../src/sim/stats';
import { step } from '../src/sim/step';
import { addBuilding, addUnit, createGame } from '../src/sim/world';
import { buildings, run } from './helpers';

function withForge(seed = 4) {
  const s = createGame({ seed });
  const core = buildings(s, 0, 'core')[0]!;
  const forge = addBuilding(s, 'forge', 0, core.tx + 6, core.ty + 6, true);
  s.players[0]!.ore = 5000;
  return { s, core, forge };
}

describe('upgrades', () => {
  it('researches weapons level by level and applies per-unit damage', () => {
    const { s, forge } = withForge();
    const t = addUnit(s, 'trooper', 0, forge.x, forge.y + 3 * SUB);
    const w = addUnit(s, 'warden', 0, forge.x, forge.y + 3 * SUB);
    const l = addUnit(s, 'lancer', 0, forge.x, forge.y + 3 * SUB);
    expect([unitDamage(s, t), unitDamage(s, w), unitDamage(s, l)]).toEqual([6, 14, 24]);
    step(s, [{ t: 'research', player: 0, id: forge.id, up: 'weapons' }]);
    expect(s.players[0]!.ore).toBe(5000 - 100);
    run(s, UPGRADES.weapons.time[0]! + 2);
    expect(s.players[0]!.upgrades.weapons).toBe(1);
    expect([unitDamage(s, t), unitDamage(s, w), unitDamage(s, l)]).toEqual([7, 16, 27]);
    const before = s.players[0]!.ore;
    step(s, [{ t: 'research', player: 0, id: forge.id, up: 'weapons' }]);
    expect(forge.prod).toEqual(['weapons']);
    expect(s.players[0]!.ore).toBeLessThanOrEqual(before - 175 + 10);
  });

  it('refuses a second copy of the same research and refunds on cancel', () => {
    const { s, core, forge } = withForge();
    const forge2 = addBuilding(s, 'forge', 0, core.tx + 6, core.ty + 10, true);
    step(s, [{ t: 'research', player: 0, id: forge.id, up: 'armor' }]);
    step(s, [{ t: 'research', player: 0, id: forge2.id, up: 'armor' }]);
    expect(forge2.prod.length).toBe(0);
    step(s, [{ t: 'cancelTrain', player: 0, id: forge.id, index: 0 }]);
    expect(s.players[0]!.ore).toBe(5000);
  });

  it('only lets a building research what it offers', () => {
    const { s, core } = withForge();
    step(s, [{ t: 'research', player: 0, id: core.id, up: 'weapons' }]);
    expect(core.prod.length).toBe(0);
    step(s, [{ t: 'research', player: 0, id: core.id, up: 'haul' }]);
    expect(core.prod).toEqual(['haul']);
  });

  it('applies armor, range, speed, splash and carry upgrades', () => {
    const { s, forge } = withForge();
    const p = s.players[0]!;
    const t = addUnit(s, 'trooper', 0, forge.x, forge.y + 3 * SUB);
    const w = addUnit(s, 'warden', 0, forge.x, forge.y + 3 * SUB);
    const l = addUnit(s, 'lancer', 0, forge.x, forge.y + 3 * SUB);
    const h = addUnit(s, 'rig', 0, forge.x, forge.y + 3 * SUB);
    const before = { range: unitRange(s, t), speed: unitSpeed(s, w), splash: unitSplash(s, l) };
    Object.assign(p.upgrades, { weapons: 0, armor: 2, structures: 1, barrels: 1, servos: 1, cluster: 1, haul: 1 });
    expect(unitArmor(s, w)).toBe(3);
    expect(unitArmor(s, h)).toBe(1);
    expect(unitRange(s, t)).toBe(before.range + SUB);
    expect(unitSpeed(s, w)).toBe(Math.trunc((before.speed * 5) / 4));
    expect(unitSplash(s, l)).toBe(Math.trunc((before.splash * 3) / 2));
    expect(carryAmount(s, h)).toBe(6);
  });

  it('cannot research past the last level', () => {
    const { s, forge } = withForge();
    s.players[0]!.upgrades.barrels = 1;
    step(s, [{ t: 'research', player: 0, id: forge.id, up: 'barrels' }]);
    expect(forge.prod.length).toBe(0);
  });

  it('upgraded troopers win an otherwise even fight', () => {
    const s = createGame({ seed: 12 });
    s.players[0]!.upgrades.weapons = 2;
    s.players[0]!.upgrades.armor = 2;
    const c = buildings(s, 0, 'core')[0]!;
    const a = [0, 1, 2, 3, 4].map((i) => addUnit(s, 'trooper', 0, c.x + i * 120, c.y + 6 * SUB));
    const b = [0, 1, 2, 3, 4].map((i) => addUnit(s, 'trooper', 1, c.x + i * 120, c.y + 10 * SUB));
    step(s, [{ t: 'attackMove', player: 1, ids: b.map((u) => u.id), x: c.x, y: c.y + 6 * SUB }]);
    run(s, 20 * 20);
    const aliveA = a.filter((u) => s.entities.has(u.id)).length;
    const aliveB = b.filter((u) => s.entities.has(u.id)).length;
    expect(aliveA).toBeGreaterThan(0);
    expect(aliveB).toBe(0);
  });
});
