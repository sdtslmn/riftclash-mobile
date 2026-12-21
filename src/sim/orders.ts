import { SUB } from '../config';
import { BUILDINGS, FACTIONS, INTERACT, LEASH, MINE_TICKS, UNITS, domainOf, isBuildingType, isWorker, requirementFor } from './defs';
import { buildingArmor, carryAmount, shieldArmor, unitArmor, unitDamage, unitRange, unitSplash } from './stats';
import { dist, gap, rectDist, rectDistRaw } from './math';
import type { Entity, GameState, Order, UnitType } from './types';
import {
  addBuilding, advanceConstruction, approachPoint, approachRect, canPlace, entityVisibleTo, findResourceNear,
  isHostile, isMinerActive, nearestDropoff, nearestPassable, pushMessage, repairStep, tileAt,
} from './world';

const scratch: Entity[] = [];

// ---------------------------------------------------------------- movement helpers

export function requestPath(e: Entity, x: number, y: number): void {
  e.goalX = x;
  e.goalY = y;
  e.needPath = true;
  e.moving = true;
  e.arrived = false;
  e.bestDist = Number.MAX_SAFE_INTEGER;
  e.stuck = 0;
  e.repaths = 0;
}

export function stopMoving(e: Entity): void {
  e.moving = false;
  e.needPath = false;
  e.path = [];
  e.pathIdx = 0;
}

// ---------------------------------------------------------------- order management

function refundOrder(state: GameState, e: Entity, o: Order | null): void {
  if (o && o.k === 'build' && o.paid) {
    const cost = BUILDINGS[o.b].cost;
    state.players[e.owner]!.ore += cost;
    state.players[e.owner]!.stats.oreSpent -= cost;
    o.paid = false;
  }
}

function releaseMining(state: GameState, e: Entity): void {
  if (!e.resId) return;
  const r = state.entities.get(e.resId);
  if (r && r.miner === e.id) r.miner = 0;
}

export function clearOrders(state: GameState, e: Entity): void {
  refundOrder(state, e, e.order);
  for (const q of e.queue) refundOrder(state, e, q);
  releaseMining(state, e);
  e.order = null;
  e.queue = [];
  e.target = 0;
  e.phase = 0;
  e.chasing = false;
  e.groupSpeed = 0;
  stopMoving(e);
}

export function issueOrder(state: GameState, e: Entity, order: Order, queue: boolean): void {
  if (!queue || !e.order) {
    clearOrders(state, e);
    e.order = order;
    startOrder(state, e);
  } else {
    e.queue.push(order);
  }
}

export function nextOrder(state: GameState, e: Entity): void {
  releaseMining(state, e);
  e.order = e.queue.shift() ?? null;
  e.target = 0;
  e.phase = 0;
  e.chasing = false;
  stopMoving(e);
  if (e.order) startOrder(state, e);
  else {
    e.groupSpeed = 0;
    e.homeX = e.x;
    e.homeY = e.y;
  }
}

function startOrder(state: GameState, e: Entity): void {
  const o = e.order!;
  e.arrived = false;
  switch (o.k) {
    case 'move':
    case 'attackMove':
      requestPath(e, o.x, o.y);
      break;
    case 'gather':
      e.resId = o.target;
      e.phase = e.carrying > 0 ? 2 : 0;
      break;
    case 'return':
      e.phase = 2;
      break;
    case 'attack':
      e.target = o.target;
      break;
    case 'build':
    case 'hold':
    case 'repair':
      stopMoving(e);
      break;
  }
  void state;
}

// ---------------------------------------------------------------- combat

export function validTarget(state: GameState, e: Entity, t: Entity | undefined): t is Entity {
  return !!t && !t.dead && isHostile(state, e.owner, t) && canHit(e, t);
}

/**
 * Who can hit whom. Defenses hit everything. Aircraft can only be hit by units
 * with guns that point up. Melee fighters only reach their own kind (land, sea
 * or air) and structures. Bombers and the like only hit the surface.
 */
export function canHit(e: Entity, t: Entity): boolean {
  if (e.kind === 'building') return true;
  const d = UNITS[e.type as UnitType];
  const td = domainOf(t.type);
  if (td === 'air') return d.hitsAir;
  if (!d.hitsSurface) return false;
  if (d.weapon === 'melee' && t.kind === 'unit' && td !== d.domain) return false;
  return true;
}

function targetPriority(t: Entity): number {
  if (t.kind === 'unit') return isWorker(t.type) ? 1 : 0;
  if (t.built && isBuildingType(t.type) && BUILDINGS[t.type].damage > 0) return 0;
  return 2;
}

/** Best visible enemy within `radius` edge distance of e. */
export function acquire(state: GameState, e: Entity, radius: number): Entity | null {
  state.spatial.query(e.x, e.y, radius + 3 * SUB, scratch);
  let best: Entity | null = null;
  let bestScore = Infinity;
  // Ships do not go looking for targets inland: they only take what is already in reach from the water.
  const coastal = e.kind === 'unit' && domainOf(e.type) === 'water' ? unitRange(state, e) + SUB / 2 : -1;
  for (const c of scratch) {
    if (c.dead || !isHostile(state, e.owner, c) || !canHit(e, c)) continue;
    const g = gap(e, c);
    if (g > radius) continue;
    if (coastal >= 0 && domainOf(c.type) !== 'water' && g > coastal) continue;
    if (!entityVisibleTo(state, e.owner, c)) continue;
    const score = targetPriority(c) * 1e7 + g;
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

/** Queue damage; it is applied in resolveHits() once every unit has acted this tick. */
export function damage(state: GameState, src: Entity, t: Entity, amount: number): void {
  state.hits.push({ src: src.id, srcOwner: src.owner, target: t.id, amount });
}

export function resolveHits(state: GameState): void {
  const hits = state.hits;
  state.hits = [];
  for (const h of hits) {
    const t = state.entities.get(h.target);
    if (!t || t.dead) continue;
    applyDamage(state, h.src, h.srcOwner, t, h.amount);
  }
}

function applyDamage(state: GameState, srcId: number, srcOwner: number, t: Entity, amount: number): void {
  let armor = 0;
  if (t.kind === 'unit') armor = unitArmor(state, t);
  else if (isBuildingType(t.type) && t.built) armor = buildingArmor(state, t);
  if (t.shield > 0) {
    // Shields soak the hit first (with their own armor); the rest carries over to the hull.
    const hit = Math.max(1, amount - shieldArmor(state, t));
    if (hit <= t.shield) t.shield -= hit;
    else {
      const over = hit - t.shield;
      t.shield = 0;
      t.hp -= Math.max(0, over - armor);
    }
  } else {
    t.hp -= Math.max(1, amount - armor);
  }
  t.lastHit = state.tick;
  const owner = state.players[t.owner];
  if (owner && state.tick - owner.lastAlertTick > 20 * 15) {
    owner.lastAlertTick = state.tick;
    state.events.push({ k: 'alert', player: t.owner, x: t.x, y: t.y });
  }
  if (t.hp <= 0) {
    t.hp = 0;
    t.dead = true;
    const sp = state.players[srcOwner];
    if (sp) sp.stats.kills++;
    if (owner) {
      if (t.kind === 'unit') owner.stats.unitsLost++;
      else owner.stats.buildingsLost++;
    }
    state.events.push({
      k: 'death', x: t.x, y: t.y, owner: t.owner, kind: t.kind,
      size: t.kind === 'unit' ? t.r : Math.max(t.w, t.h) * SUB,
    });
    return;
  }
  // Retaliation: idle combat units (and idle neighbours) respond to the attacker.
  if (t.kind === 'unit' && !isWorker(t.type) && !t.order && !t.target) {
    t.target = srcId;
    t.homeX = t.x;
    t.homeY = t.y;
  }
  state.spatial.query(t.x, t.y, 6 * SUB, scratch);
  for (const a of scratch) {
    if (a.dead || a.owner !== t.owner || a.kind !== 'unit' || isWorker(a.type)) continue;
    if (a.order || a.target) continue;
    const src = state.entities.get(srcId);
    if (src && !canHit(a, src)) continue;
    if (dist(a.x, a.y, t.x, t.y) > 6 * SUB) continue;
    a.target = srcId;
    a.homeX = a.x;
    a.homeY = a.y;
  }
}

function fire(state: GameState, e: Entity, t: Entity): void {
  const def = UNITS[e.type as UnitType];
  const dmg = unitDamage(state, e);
  const splash = unitSplash(state, e);
  e.cooldown = def.cooldown;
  state.events.push({ k: 'shot', src: e.id, weapon: def.weapon, x1: e.x, y1: e.y, x2: t.x, y2: t.y, owner: e.owner });
  damage(state, e, t, dmg);
  if (splash > 0) {
    const tx = t.x;
    const ty = t.y;
    state.spatial.query(tx, ty, splash + SUB, scratch);
    const hits = scratch.slice();
    for (const o of hits) {
      if (o === t || o.dead || !isHostile(state, e.owner, o) || !canHit(e, o)) continue;
      // Splash stays in its layer: bombs hit the ground, flak bursts hit the air.
      if ((domainOf(o.type) === 'air') !== (domainOf(t.type) === 'air')) continue;
      const d = o.kind === 'unit' ? Math.max(0, dist(o.x, o.y, tx, ty) - o.r) : rectDist(o, tx, ty);
      if (d <= splash) damage(state, e, o, Math.floor(dmg / 2));
    }
  }
}

/** Attack t if in range, otherwise chase it (when allowed). */
function engage(state: GameState, e: Entity, t: Entity, allowMove: boolean): void {
  e.target = t.id;
  if (gap(e, t) <= unitRange(state, e)) {
    if (e.moving) stopMoving(e);
    if (e.cooldown === 0) fire(state, e, t);
  } else if (allowMove) {
    if (!e.moving || (state.tick + e.id) % 10 === 0) {
      const p = approachPoint(state, t, e.x, e.y, domainOf(e.type));
      requestPath(e, p.x, p.y);
      e.chasing = true;
    }
  } else {
    e.target = 0;
  }
}

// ---------------------------------------------------------------- per-unit behaviour

export function updateUnit(state: GameState, e: Entity): void {
  if (e.cooldown > 0) e.cooldown--;
  const o = e.order;
  if (!o) {
    idle(state, e);
    return;
  }
  switch (o.k) {
    case 'move':
      if (!e.moving) nextOrder(state, e);
      return;
    case 'attackMove':
      attackMove(state, e, o);
      return;
    case 'attack': {
      const t = state.entities.get(o.target);
      if (!validTarget(state, e, t)) {
        nextOrder(state, e);
        return;
      }
      engage(state, e, t, true);
      return;
    }
    case 'hold':
      hold(state, e);
      return;
    case 'gather':
      gather(state, e);
      return;
    case 'return':
      returnCargo(state, e);
      return;
    case 'build':
      build(state, e, o);
      return;
    case 'repair':
      repair(state, e, o);
      return;
  }
}

function idle(state: GameState, e: Entity): void {
  if (isWorker(e.type)) {
    if (e.moving && !e.order) stopMoving(e);
    return;
  }
  const def = UNITS[e.type as UnitType];
  let t = e.target ? state.entities.get(e.target) : undefined;
  if (t && !validTarget(state, e, t)) {
    t = undefined;
    e.target = 0;
  }
  if (!t && (state.tick + e.id) % 5 === 0) {
    t = acquire(state, e, def.sight * SUB) ?? undefined;
    if (t) {
      e.target = t.id;
      e.homeX = e.x;
      e.homeY = e.y;
    }
  }
  if (t) {
    if (dist(e.x, e.y, e.homeX, e.homeY) > LEASH && gap(e, t) > unitRange(state, e)) {
      e.target = 0;
      issueOrder(state, e, { k: 'move', x: e.homeX, y: e.homeY }, false);
      return;
    }
    engage(state, e, t, true);
  } else {
    if (e.moving) stopMoving(e);
    e.chasing = false;
    e.homeX = e.x;
    e.homeY = e.y;
  }
}

function attackMove(state: GameState, e: Entity, o: { x: number; y: number }): void {
  const def = UNITS[e.type as UnitType];
  let t = e.target ? state.entities.get(e.target) : undefined;
  if (t && !validTarget(state, e, t)) {
    t = undefined;
    e.target = 0;
  }
  // Periodically look for a better (higher priority) target than a building.
  if ((!t || targetPriority(t) > 0) && (state.tick + e.id) % 4 === 0) {
    const a = acquire(state, e, def.sight * SUB);
    if (a && (!t || targetPriority(a) < targetPriority(t))) t = a;
  }
  if (t) {
    engage(state, e, t, true);
    return;
  }
  if (e.chasing) {
    e.chasing = false;
    requestPath(e, o.x, o.y);
    return;
  }
  if (e.arrived) {
    nextOrder(state, e);
    return;
  }
  if (!e.moving) requestPath(e, o.x, o.y);
}

function hold(state: GameState, e: Entity): void {
  const range = unitRange(state, e);
  let t = e.target ? state.entities.get(e.target) : undefined;
  if (t && (!validTarget(state, e, t) || gap(e, t) > range)) {
    t = undefined;
    e.target = 0;
  }
  if (!t && (state.tick + e.id) % 4 === 0) t = acquire(state, e, range) ?? undefined;
  if (t) engage(state, e, t, false);
}

// ---------------------------------------------------------------- economy

function gather(state: GameState, e: Entity): void {
  if (!isWorker(e.type)) {
    nextOrder(state, e);
    return;
  }
  let res = state.entities.get(e.resId);
  if (e.phase === 0) {
    if (!res || res.dead || res.kind !== 'resource') {
      const near = res ?? e;
      const alt = findResourceNear(state, near.x, near.y, 10 * SUB, true);
      if (!alt) {
        nextOrder(state, e);
        return;
      }
      e.resId = alt.id;
      res = alt;
      stopMoving(e);
    }
    const g = rectDist(res, e.x, e.y) - e.r;
    if (g <= INTERACT) {
      if (!isMinerActive(state, res) || res.miner === e.id) {
        if (e.moving) stopMoving(e);
        res.miner = e.id;
        e.phase = 1;
        e.timer = MINE_TICKS;
        return;
      }
      // Deposit busy: try a free one close by, otherwise wait here.
      const alt = findResourceNear(state, res.x, res.y, 3 * SUB, true, res.id);
      if (alt && !isMinerActive(state, alt)) {
        e.resId = alt.id;
        const p = approachPoint(state, alt, e.x, e.y);
        requestPath(e, p.x, p.y);
      } else if (e.moving) {
        stopMoving(e);
      }
      return;
    }
    if (!e.moving) {
      const p = approachPoint(state, res, e.x, e.y);
      requestPath(e, p.x, p.y);
    }
    return;
  }
  if (e.phase === 1) {
    if (!res || res.dead) {
      e.phase = 0;
      return;
    }
    if (--e.timer > 0) return;
    const amt = Math.min(carryAmount(state, e), res.amount);
    res.amount -= amt;
    e.carrying = amt;
    res.miner = 0;
    if (res.amount <= 0) res.dead = true;
    e.phase = 2;
    return;
  }
  // phase 2: carry ore back
  if (deliver(state, e)) {
    e.phase = 0;
    const r = state.entities.get(e.resId);
    if (r && !r.dead) {
      const p = approachPoint(state, r, e.x, e.y);
      requestPath(e, p.x, p.y);
    }
  }
}

/** Walk to the nearest drop-off and unload. Returns true on the tick the cargo is delivered. */
function deliver(state: GameState, e: Entity): boolean {
  if (e.carrying === 0) return true;
  const core = nearestDropoff(state, e.owner, e.x, e.y);
  if (!core) {
    if (e.moving) stopMoving(e);
    return false;
  }
  if (rectDist(core, e.x, e.y) - e.r <= INTERACT) {
    const p = state.players[e.owner]!;
    p.ore += e.carrying;
    p.stats.oreMined += e.carrying;
    e.carrying = 0;
    stopMoving(e);
    return true;
  }
  if (!e.moving || (state.tick + e.id) % 40 === 0) {
    const p = approachPoint(state, core, e.x, e.y);
    if (!e.moving || p.x !== e.goalX || p.y !== e.goalY) requestPath(e, p.x, p.y);
  }
  return false;
}

function returnCargo(state: GameState, e: Entity): void {
  if (!isWorker(e.type)) {
    nextOrder(state, e);
    return;
  }
  if (deliver(state, e)) {
    const r = state.entities.get(e.resId);
    if (r && !r.dead && e.queue.length === 0) {
      e.order = { k: 'gather', target: r.id };
      e.phase = 0;
      const p = approachPoint(state, r, e.x, e.y);
      requestPath(e, p.x, p.y);
    } else {
      nextOrder(state, e);
    }
  }
}

function build(state: GameState, e: Entity, o: Extract<Order, { k: 'build' }>): void {
  const def = BUILDINGS[o.b];
  const g = rectDistRaw(o.tx * SUB, o.ty * SUB, (o.tx + def.w) * SUB, (o.ty + def.h) * SUB, e.x, e.y) - e.r;
  if (g <= SUB) {
    stopMoving(e);
    const chk = canPlace(state, e.owner, o.b, o.tx, o.ty);
    if (!chk.ok) {
      pushMessage(state, e.owner, `Cannot build ${def.name}: ${chk.reason}`);
      nextOrder(state, e);
      return;
    }
    const req = requirementFor(o.b, state.mode);
    if (req && !hasBuilt(state, e.owner, req)) {
      pushMessage(state, e.owner, `${def.name} requires a ${BUILDINGS[req].name}`);
      nextOrder(state, e);
      return;
    }
    const b = addBuilding(state, o.b, e.owner, o.tx, o.ty, false);
    o.paid = false;
    state.players[e.owner]!.stats.buildingsBuilt++;
    const mode = FACTIONS[def.faction].build;
    if (mode === 'consume') {
      // Horde: the Crawler becomes the building. No death effect, no loss in the stats.
      e.dead = true;
      e.order = null;
      pushUnitsOut(state, b);
      return;
    }
    pushUnitsOut(state, b);
    if (mode === 'stay') {
      // Directorate: the Rig stays and builds until the structure is done.
      e.order = { k: 'repair', target: b.id };
      e.phase = 0;
      return;
    }
    nextOrder(state, e);
    return;
  }
  if (!e.moving) {
    const p = approachRect(state, o.tx, o.ty, def.w, def.h, e.x, e.y);
    requestPath(e, p.x, p.y);
  }
}

/** Finish an unbuilt structure or repair a damaged one (Directorate Rigs). */
function repair(state: GameState, e: Entity, o: Extract<Order, { k: 'repair' }>): void {
  const b = state.entities.get(o.target);
  if (!b || b.dead || b.owner !== e.owner || b.kind !== 'building' || (b.built && b.hp >= b.maxHp)) {
    e.phase = 0;
    nextOrder(state, e);
    return;
  }
  if (rectDist(b, e.x, e.y) - e.r <= INTERACT + SUB / 2) {
    if (e.moving) stopMoving(e);
    e.phase = 1;
    if (!b.built) {
      // One Rig at a time advances construction.
      if (b.workTick === state.tick) return;
      b.workTick = state.tick;
      advanceConstruction(state, b);
    } else {
      repairStep(b);
    }
    return;
  }
  e.phase = 0;
  if (!e.moving) {
    const p = approachPoint(state, b, e.x, e.y);
    requestPath(e, p.x, p.y);
  }
}

export function hasBuilt(state: GameState, owner: number, type: string): boolean {
  for (const e of state.entities.values()) {
    if (!e.dead && e.owner === owner && e.type === type && e.built) return true;
  }
  return false;
}

/** Move units standing on a new footprint to the nearest free tile. */
export function pushUnitsOut(state: GameState, b: Entity): void {
  const x0 = b.tx * SUB, y0 = b.ty * SUB, x1 = (b.tx + b.w) * SUB, y1 = (b.ty + b.h) * SUB;
  for (const u of state.entities.values()) {
    if (u.dead || u.kind !== 'unit' || domainOf(u.type) !== 'ground') continue;
    if (u.x < x0 || u.x >= x1 || u.y < y0 || u.y >= y1) continue;
    const n = nearestPassable(state, tileAt(u.x), tileAt(u.y), 6);
    if (!n) continue;
    u.x = n.tx * SUB + SUB / 2;
    u.y = n.ty * SUB + SUB / 2;
    u.px = u.x;
    u.py = u.y;
    if (u.moving) u.needPath = true;
  }
}
