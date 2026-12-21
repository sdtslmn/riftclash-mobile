import { SUB } from '../config';
import { BUILDINGS, FACTIONS, UNITS, UPGRADES, domainOf, isWorker, modeBuilds, requirementFor, upgradeInMode } from './defs';
import { itemCost, level, researching, unitSpeed } from './stats';
import { isqrt } from './math';
import { canHit, clearOrders, hasBuilt, issueOrder, stopMoving } from './orders';
import type { Command, Entity, GameState, Order } from './types';
import { canPlace, computeSupply, entityVisibleTo, isHostile, nearestPassable, passableAt, pushMessage, removeEntity, tileAt } from './world';

function ownedUnits(state: GameState, player: number, ids: number[]): Entity[] {
  const out: Entity[] = [];
  const seen = new Set<number>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const e = state.entities.get(id);
    if (e && !e.dead && e.owner === player && e.kind === 'unit') out.push(e);
  }
  return out;
}

/** Per-unit destinations that keep the group's shape, compressed if it is spread out. */
export function formationGoals(state: GameState, units: Entity[], x: number, y: number): [number, number][] {
  if (units.length === 1) return [[x, y]];
  let cx = 0;
  let cy = 0;
  for (const u of units) {
    cx += u.x;
    cy += u.y;
  }
  cx = Math.trunc(cx / units.length);
  cy = Math.trunc(cy / units.length);
  const maxR = (isqrt(units.length) + 1) * 150;
  const maxX = state.map.w * SUB - 1;
  const maxY = state.map.h * SUB - 1;
  return units.map((u) => {
    let ox = u.x - cx;
    let oy = u.y - cy;
    const d = isqrt(ox * ox + oy * oy);
    if (d > maxR) {
      ox = Math.trunc((ox * maxR) / d);
      oy = Math.trunc((oy * maxR) / d);
    }
    const gx = Math.min(maxX, Math.max(0, x + ox));
    const gy = Math.min(maxY, Math.max(0, y + oy));
    const dom = domainOf(u.type);
    if (passableAt(state, gx, gy, dom)) return [gx, gy];
    if (dom === 'water') {
      // Ships sent toward land each take their own nearby stretch of water instead of all crowding one tile.
      const n = nearestPassable(state, tileAt(gx), tileAt(gy), 14, 'water');
      if (n) return [n.tx * SUB + SUB / 2, n.ty * SUB + SUB / 2];
    }
    return [x, y];
  });
}

export function applyCommand(state: GameState, cmd: Command): void {
  const player = state.players[cmd.player];
  if (!player) return;
  switch (cmd.t) {
    case 'move':
    case 'attackMove': {
      const units = ownedUnits(state, cmd.player, cmd.ids);
      const goals = formationGoals(state, units, cmd.x, cmd.y);
      let pace = 0;
      if (units.length > 1) {
        pace = Infinity;
        for (const u of units) pace = Math.min(pace, unitSpeed(state, u));
      }
      units.forEach((u, i) => {
        const [gx, gy] = goals[i]!;
        const o: Order = cmd.t === 'move' ? { k: 'move', x: gx, y: gy } : { k: 'attackMove', x: gx, y: gy };
        issueOrder(state, u, o, !!cmd.queue);
        u.groupSpeed = pace;
      });
      return;
    }
    case 'attack': {
      const t = state.entities.get(cmd.target);
      const units = ownedUnits(state, cmd.player, cmd.ids);
      if (!t || t.dead || !isHostile(state, cmd.player, t) || !entityVisibleTo(state, cmd.player, t)) {
        if (t) applyCommand(state, { t: 'move', player: cmd.player, ids: cmd.ids, x: t.x, y: t.y, queue: cmd.queue });
        return;
      }
      for (const u of units) {
        // Units that cannot hit this target (a bomber against a plane, say) just go there.
        if (canHit(u, t)) issueOrder(state, u, { k: 'attack', target: t.id }, !!cmd.queue);
        else issueOrder(state, u, { k: 'move', x: t.x, y: t.y }, !!cmd.queue);
      }
      return;
    }
    case 'gather': {
      const t = state.entities.get(cmd.target);
      if (!t || t.dead || t.kind !== 'resource') return;
      for (const u of ownedUnits(state, cmd.player, cmd.ids)) {
        if (isWorker(u.type)) issueOrder(state, u, { k: 'gather', target: t.id }, !!cmd.queue);
        else issueOrder(state, u, { k: 'move', x: t.x, y: t.y + SUB }, !!cmd.queue);
      }
      return;
    }
    case 'return': {
      for (const u of ownedUnits(state, cmd.player, cmd.ids)) {
        if (isWorker(u.type) && u.carrying > 0) issueOrder(state, u, { k: 'return' }, !!cmd.queue);
      }
      return;
    }
    case 'repair': {
      const t = state.entities.get(cmd.target);
      if (!t || t.dead || t.kind !== 'building' || t.owner !== cmd.player) return;
      if (t.built && t.hp >= t.maxHp) return;
      for (const u of ownedUnits(state, cmd.player, cmd.ids)) {
        const f = FACTIONS[UNITS[u.type as keyof typeof UNITS].faction];
        if (!isWorker(u.type) || !f.repair) continue;
        issueOrder(state, u, { k: 'repair', target: t.id }, !!cmd.queue);
      }
      return;
    }
    case 'stop': {
      for (const u of ownedUnits(state, cmd.player, cmd.ids)) {
        clearOrders(state, u);
        u.homeX = u.x;
        u.homeY = u.y;
      }
      return;
    }
    case 'hold': {
      for (const u of ownedUnits(state, cmd.player, cmd.ids)) {
        clearOrders(state, u);
        u.order = { k: 'hold' };
        stopMoving(u);
      }
      return;
    }
    case 'build': {
      const w = state.entities.get(cmd.id);
      if (!w || w.dead || w.owner !== cmd.player || !isWorker(w.type)) return;
      const def = BUILDINGS[cmd.b];
      if (!def || def.faction !== player.faction) return;
      // Only this mode's structures: no Garrison in Naval War, no Shipyard in Classic.
      if (!modeBuilds(FACTIONS[player.faction], state.mode).includes(cmd.b)) return;
      const req = requirementFor(cmd.b, state.mode);
      if (req && !hasBuilt(state, cmd.player, req)) {
        pushMessage(state, cmd.player, `${def.name} requires a ${BUILDINGS[req].name}`);
        return;
      }
      if (player.ore < def.cost) {
        pushMessage(state, cmd.player, 'Not enough ore');
        return;
      }
      const chk = canPlace(state, cmd.player, cmd.b, cmd.tx, cmd.ty);
      if (!chk.ok) {
        pushMessage(state, cmd.player, `Cannot build there: ${chk.reason}`);
        return;
      }
      player.ore -= def.cost;
      player.stats.oreSpent += def.cost;
      issueOrder(state, w, { k: 'build', b: cmd.b, tx: cmd.tx, ty: cmd.ty, paid: true }, !!cmd.queue);
      return;
    }
    case 'repeat': {
      for (const id of cmd.ids) {
        const b = state.entities.get(id);
        if (!b || b.dead || b.owner !== cmd.player || b.kind !== 'building' || !b.built) continue;
        const def = BUILDINGS[b.type as keyof typeof BUILDINGS];
        if (cmd.u && !def.trains.includes(cmd.u)) continue;
        b.repeat = cmd.u;
      }
      return;
    }
    case 'train': {
      const b = state.entities.get(cmd.id);
      if (!b || b.dead || b.owner !== cmd.player || b.kind !== 'building' || !b.built) return;
      const def = BUILDINGS[b.type as keyof typeof BUILDINGS];
      if (!def || !def.trains.includes(cmd.u)) return;
      const u = UNITS[cmd.u];
      if (b.prod.length >= 5) {
        pushMessage(state, cmd.player, 'Production queue is full');
        return;
      }
      if (player.ore < u.cost) {
        pushMessage(state, cmd.player, 'Not enough ore');
        return;
      }
      const s = computeSupply(state, cmd.player);
      if (s.used + u.supply > s.cap) {
        const sup = BUILDINGS[FACTIONS[player.faction].supply].name;
        pushMessage(state, cmd.player, s.cap >= 100 ? 'Supply limit reached' : `Not enough supply: build a ${sup}`);
        return;
      }
      player.ore -= u.cost;
      player.stats.oreSpent += u.cost;
      b.prod.push(cmd.u);
      return;
    }
    case 'research': {
      const b = state.entities.get(cmd.id);
      if (!b || b.dead || b.owner !== cmd.player || b.kind !== 'building' || !b.built) return;
      const def = BUILDINGS[b.type as keyof typeof BUILDINGS];
      const up = UPGRADES[cmd.up];
      if (!def || !up || !def.researches.includes(cmd.up) || !upgradeInMode(cmd.up, state.mode)) return;
      if (level(state, cmd.player, cmd.up) >= up.levels) {
        pushMessage(state, cmd.player, `${up.name} is fully researched`);
        return;
      }
      if (researching(state, cmd.player, cmd.up)) {
        pushMessage(state, cmd.player, `${up.name} is already being researched`);
        return;
      }
      if (b.prod.length >= 5) {
        pushMessage(state, cmd.player, 'Queue is full');
        return;
      }
      const cost = itemCost(state, cmd.player, cmd.up);
      if (player.ore < cost) {
        pushMessage(state, cmd.player, 'Not enough ore');
        return;
      }
      player.ore -= cost;
      player.stats.oreSpent += cost;
      b.prod.push(cmd.up);
      return;
    }
    case 'cancelTrain': {
      const b = state.entities.get(cmd.id);
      if (!b || b.dead || b.owner !== cmd.player || b.kind !== 'building') return;
      const idx = cmd.index < 0 ? b.prod.length - 1 : cmd.index;
      const item = b.prod[idx];
      if (!item) return;
      const cost = itemCost(state, cmd.player, item);
      b.prod.splice(idx, 1);
      if (idx === 0) b.prodTime = 0;
      player.ore += cost;
      player.stats.oreSpent -= cost;
      return;
    }
    case 'cancelBuilding': {
      const b = state.entities.get(cmd.id);
      if (!b || b.dead || b.owner !== cmd.player || b.kind !== 'building' || b.built) return;
      const def = BUILDINGS[b.type as keyof typeof BUILDINGS];
      const refund = Math.floor((def.cost * 3) / 4);
      player.ore += refund;
      player.stats.oreSpent -= refund;
      player.stats.buildingsBuilt--;
      b.dead = true;
      removeEntity(state, b);
      return;
    }
    case 'rally': {
      for (const id of cmd.ids) {
        const b = state.entities.get(id);
        if (!b || b.dead || b.owner !== cmd.player || b.kind !== 'building') continue;
        b.hasRally = true;
        b.rallyX = cmd.x;
        b.rallyY = cmd.y;
        b.rallyId = cmd.target;
      }
      return;
    }
  }
}
