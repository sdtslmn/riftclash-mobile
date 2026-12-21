import { SUB } from '../config';
import {
  BUILDINGS, CARRY_AMOUNT, REGEN_EVERY, SHIELD_DELAY, SHIELD_DELAY_FAST, SHIELD_EVERY, UNITS, UPGRADES, UPGRADE_IDS, isUpgrade,
  type Effect,
} from './defs';
import type { BuildingType, Entity, GameState, QueueItem, UnitType, UpgradeId } from './types';

/** Upgrade level of a player (0 for neutral or unknown players). */
export function level(state: GameState, owner: number, id: UpgradeId): number {
  return owner >= 0 ? (state.players[owner]?.upgrades[id] ?? 0) : 0;
}

const byKind = (k: Effect['k']): UpgradeId[] => UPGRADE_IDS.filter((id) => UPGRADES[id].effect.k === k);
const forUnit = (k: 'range' | 'speed' | 'splash'): Map<UnitType, { id: UpgradeId; pct: number }[]> => {
  const m = new Map<UnitType, { id: UpgradeId; pct: number }[]>();
  for (const id of UPGRADE_IDS) {
    const e = UPGRADES[id].effect;
    if (e.k !== k) continue;
    const list = m.get(e.unit) ?? [];
    list.push({ id, pct: 'pct' in e ? e.pct : 0 });
    m.set(e.unit, list);
  }
  return m;
};

const DAMAGE = byKind('damage');
const ARMOR = byKind('armor');
const SHIELD_ARMOR = byKind('shieldArmor');
const STRUCTURES = byKind('structures');
const CARRY = byKind('carry');
const REGEN = byKind('regen');
const RECHARGE = byKind('recharge');
const RANGE = forUnit('range');
const SPEED = forUnit('speed');
const SPLASH = forUnit('splash');

function sum(state: GameState, owner: number, ids: UpgradeId[]): number {
  if (owner < 0) return 0;
  const up = state.players[owner]?.upgrades;
  if (!up) return 0;
  let s = 0;
  for (const id of ids) s += up[id];
  return s;
}

export function unitDamage(state: GameState, e: Entity): number {
  const d = UNITS[e.type as UnitType];
  return d.damage + d.dmgPerLevel * sum(state, e.owner, DAMAGE);
}

export function unitArmor(state: GameState, e: Entity): number {
  const d = UNITS[e.type as UnitType];
  return d.armor + (d.worker ? 0 : sum(state, e.owner, ARMOR));
}

export function shieldArmor(state: GameState, e: Entity): number {
  return sum(state, e.owner, SHIELD_ARMOR);
}

export function unitRange(state: GameState, e: Entity): number {
  const d = UNITS[e.type as UnitType];
  const ups = RANGE.get(e.type as UnitType);
  if (!ups) return d.range;
  let n = 0;
  for (const u of ups) n += level(state, e.owner, u.id);
  return d.range + n * SUB;
}

export function unitSpeed(state: GameState, e: Entity): number {
  const d = UNITS[e.type as UnitType];
  const ups = SPEED.get(e.type as UnitType);
  if (!ups) return d.speed;
  let pct = 0;
  for (const u of ups) if (level(state, e.owner, u.id) > 0) pct += u.pct;
  return pct ? Math.trunc((d.speed * (100 + pct)) / 100) : d.speed;
}

export function unitSplash(state: GameState, e: Entity): number {
  const d = UNITS[e.type as UnitType];
  const ups = SPLASH.get(e.type as UnitType);
  if (!ups) return d.splash;
  let pct = 0;
  for (const u of ups) if (level(state, e.owner, u.id) > 0) pct += u.pct;
  return pct ? Math.trunc((d.splash * (100 + pct)) / 100) : d.splash;
}

export function carryAmount(state: GameState, e: Entity): number {
  return CARRY_AMOUNT + sum(state, e.owner, CARRY);
}

export function buildingArmor(state: GameState, e: Entity): number {
  return BUILDINGS[e.type as BuildingType].armor + 2 * sum(state, e.owner, STRUCTURES);
}

export function turretRange(state: GameState, e: Entity): number {
  return BUILDINGS[e.type as BuildingType].range + sum(state, e.owner, STRUCTURES) * SUB;
}

/** Ticks per heal step for Horde regeneration. */
export function regenEvery(state: GameState, owner: number): number {
  return sum(state, owner, REGEN) > 0 ? REGEN_EVERY / 2 : REGEN_EVERY;
}

export function shieldDelay(state: GameState, owner: number): number {
  return sum(state, owner, RECHARGE) > 0 ? SHIELD_DELAY_FAST : SHIELD_DELAY;
}

export function shieldEvery(state: GameState, owner: number): number {
  return sum(state, owner, RECHARGE) > 0 ? SHIELD_EVERY / 2 : SHIELD_EVERY;
}

/** Ticks a queue item takes for this player (research time depends on the level being researched). */
export function itemTime(state: GameState, owner: number, item: QueueItem): number {
  if (isUpgrade(item)) {
    const u = UPGRADES[item];
    return u.time[Math.min(level(state, owner, item), u.levels - 1)]!;
  }
  return UNITS[item].time;
}

export function itemCost(state: GameState, owner: number, item: QueueItem): number {
  if (isUpgrade(item)) {
    const u = UPGRADES[item];
    return u.cost[Math.min(level(state, owner, item), u.levels - 1)]!;
  }
  return UNITS[item].cost;
}

/** True if any of the player's buildings is researching this upgrade. */
export function researching(state: GameState, owner: number, id: UpgradeId): boolean {
  for (const e of state.entities.values()) {
    if (!e.dead && e.owner === owner && e.kind === 'building' && e.prod.includes(id)) return true;
  }
  return false;
}
