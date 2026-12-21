import { SUB } from '../config';
import { BUILDINGS, FACTIONS, MEDIC_RANGE, REGEN_DELAY, REGEN_EVERY, UNITS, UPGRADES, isUpgrade, modeProduction } from './defs';
import { gap } from './math';
import { acquire, damage, issueOrder, validTarget } from './orders';
import { itemTime, regenEvery, shieldDelay, shieldEvery, turretRange } from './stats';
import type { BuildingType, Entity, GameState, UnitType } from './types';
import { addUnit, advanceConstruction, computeSupply, findResourceNear, pushMessage, spawnPoint } from './world';

export function updateBuilding(state: GameState, e: Entity): void {
  const def = BUILDINGS[e.type as BuildingType];
  if (!e.built) {
    // Directorate structures only grow while a Rig works on them (see orders.repair).
    if (FACTIONS[def.faction].build !== 'stay') advanceConstruction(state, e);
    return;
  }

  if (e.repeat && e.prod.length === 0 && (state.tick + e.id) % 5 === 0) autoTrain(state, e, e.repeat);

  if (e.prod.length > 0 && isUpgrade(e.prod[0]!)) {
    const up = e.prod[0];
    e.prodTime++;
    if (e.prodTime >= itemTime(state, e.owner, up)) {
      const pl = state.players[e.owner]!;
      pl.upgrades[up] = Math.min(UPGRADES[up].levels, pl.upgrades[up] + 1);
      e.prod.shift();
      e.prodTime = 0;
      state.events.push({ k: 'done', player: e.owner, id: e.id, type: up });
      const lv = UPGRADES[up].levels > 1 ? ` level ${pl.upgrades[up]}` : '';
      pushMessage(state, e.owner, `${UPGRADES[up].name}${lv} complete`);
    }
  } else if (e.prod.length > 0) {
    const ut = e.prod[0] as UnitType;
    e.prodTime++;
    if (e.prodTime >= itemTime(state, e.owner, ut)) {
      const toward = e.hasRally ? { x: e.rallyX, y: e.rallyY } : { x: e.x, y: e.y + 8 * SUB };
      const p = spawnPoint(state, e, toward.x, toward.y, UNITS[ut].domain);
      const u = addUnit(state, ut, e.owner, p.x, p.y);
      state.players[e.owner]!.stats.unitsTrained++;
      state.events.push({ k: 'done', player: e.owner, id: u.id, type: ut });
      e.prod.shift();
      e.prodTime = 0;
      const worker = UNITS[ut].worker;
      const rallyRes = e.rallyId ? state.entities.get(e.rallyId) : undefined;
      if (worker && rallyRes && !rallyRes.dead && rallyRes.kind === 'resource') {
        issueOrder(state, u, { k: 'gather', target: rallyRes.id }, false);
      } else if (e.hasRally) {
        issueOrder(state, u, { k: 'move', x: e.rallyX, y: e.rallyY }, false);
      } else if (worker) {
        // Without a rally point, new workers go straight to work.
        const r = findResourceNear(state, e.x, e.y, 12 * SUB, true);
        if (r) issueOrder(state, u, { k: 'gather', target: r.id }, false);
      }
    }
  }

  if (def.damage > 0) {
    if (e.cooldown > 0) e.cooldown--;
    let t = e.target ? state.entities.get(e.target) : undefined;
    const range = turretRange(state, e);
    if (t && (!validTarget(state, e, t) || gap(e, t) > range)) {
      t = undefined;
      e.target = 0;
    }
    if (!t && (state.tick + e.id) % 4 === 0) {
      t = acquire(state, e, range) ?? undefined;
      if (t) e.target = t.id;
    }
    if (t && e.cooldown === 0) {
      e.cooldown = def.cooldown;
      state.events.push({ k: 'shot', src: e.id, weapon: def.weapon, x1: e.x, y1: e.y, x2: t.x, y2: t.y, owner: e.owner });
      damage(state, e, t, def.damage);
    }
  }
}

/** Auto-repeat: queue one more unit when the owner can pay for it and has the supply. */
function autoTrain(state: GameState, e: Entity, ut: UnitType): void {
  const pl = state.players[e.owner]!;
  const u = UNITS[ut];
  if (pl.ore < u.cost) return;
  const s = computeSupply(state, e.owner);
  if (s.used + u.supply > s.cap) return;
  pl.ore -= u.cost;
  pl.stats.oreSpent += u.cost;
  e.prod.push(ut);
  e.prodTime = 0;
}

/** Horde regeneration, Synod shield recharge and Directorate medics. */
export function updateVitals(state: GameState): void {
  const players = state.players;
  const clinics: Entity[] = [];
  for (const e of state.entities.values()) {
    if (e.dead || e.kind !== 'building' || !e.built || e.owner < 0) continue;
    const f = FACTIONS[players[e.owner]!.faction];
    if (f.medics && (e.type === f.main || e.type === modeProduction(f, state.mode))) clinics.push(e);
  }
  for (const e of state.entities.values()) {
    if (e.dead || e.owner < 0 || (e.kind === 'building' && !e.built)) continue;
    const fac = FACTIONS[players[e.owner]!.faction];
    if (fac.shields) {
      if (e.shield < e.maxShield && state.tick - e.lastHit >= shieldDelay(state, e.owner)
        && (state.tick + e.id) % shieldEvery(state, e.owner) === 0) {
        e.shield = Math.min(e.maxShield, e.shield + (e.kind === 'building' ? 3 : 1));
      }
    } else if (fac.regen) {
      if (e.hp < e.maxHp && state.tick - e.lastHit >= REGEN_DELAY && (state.tick + e.id) % regenEvery(state, e.owner) === 0) {
        e.hp = Math.min(e.maxHp, e.hp + (e.kind === 'building' ? 4 : 1));
      }
    } else if (fac.medics && e.kind === 'unit' && e.hp < e.maxHp && !UNITS[e.type as UnitType].worker
      && state.tick - e.lastHit >= REGEN_DELAY && (state.tick + e.id) % (REGEN_EVERY / 2) === 0) {
      for (const c of clinics) {
        if (c.owner !== e.owner) continue;
        const dx = c.x - e.x;
        const dy = c.y - e.y;
        if (dx * dx + dy * dy <= MEDIC_RANGE * MEDIC_RANGE) {
          e.hp = Math.min(e.maxHp, e.hp + 1);
          break;
        }
      }
    }
  }
}
