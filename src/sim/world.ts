import { MAX_SUPPLY, START_ORE, START_WORKERS, SUB } from '../config';
import { BUILDINGS, FACTIONS, UNITS, UPGRADE_IDS, domainOf, isBuildingType, isUnitType } from './defs';
import { generateMap } from './map';
import { dist2, rectDist } from './math';
import { Pathfinder } from './pathfinding';
import { rngNext } from './rng';
import { SpatialGrid } from './spatial';
import type { BuildingType, Domain, Entity, EntityType, FactionId, GameMode, GameState, Kind, MapType, PlayerState, UnitType, UpgradeId } from './types';
import { NEUTRAL } from './types';
import { updateFog } from './fog';

export function kindOf(type: EntityType): Kind {
  if (type === 'ore') return 'resource';
  return isUnitType(type) ? 'unit' : 'building';
}

function blankEntity(id: number, type: EntityType, owner: number, x: number, y: number): Entity {
  return {
    id, type, kind: kindOf(type), owner, x, y, px: x, py: y, r: 0, hp: 1, maxHp: 1, shield: 0, maxShield: 0, dead: false,
    order: null, queue: [], path: [], pathIdx: 0, pathExact: false, goalX: x, goalY: y,
    needPath: false, moving: false, arrived: false, chasing: false, bestDist: 0, stuck: 0, repaths: 0,
    target: 0, cooldown: 0, homeX: x, homeY: y, phase: 0, timer: 0, carrying: 0, resId: 0, pushX: 0, pushY: 0, groupSpeed: 0,
    tx: 0, ty: 0, w: 0, h: 0, built: true, progress: 0, hpAcc: 0, workTick: -1, prod: [], prodTime: 0, repeat: null,
    hasRally: false, rallyX: 0, rallyY: 0, rallyId: 0, amount: 0, maxAmount: 0, miner: 0, lastHit: -9999,
  };
}

export function addUnit(state: GameState, type: UnitType, owner: number, x: number, y: number): Entity {
  const def = UNITS[type];
  const e = blankEntity(state.nextId++, type, owner, x, y);
  e.r = def.radius;
  e.hp = e.maxHp = def.hp;
  e.shield = e.maxShield = def.shield;
  state.entities.set(e.id, e);
  return e;
}

function setOcc(state: GameState, e: Entity, value: number): void {
  const w = state.map.w;
  for (let y = e.ty; y < e.ty + e.h; y++) {
    for (let x = e.tx; x < e.tx + e.w; x++) state.occ[y * w + x] = value;
  }
}

export function addBuilding(state: GameState, type: BuildingType, owner: number, tx: number, ty: number, built: boolean): Entity {
  const def = BUILDINGS[type];
  const e = blankEntity(state.nextId++, type, owner, (tx + def.w / 2) * SUB, (ty + def.h / 2) * SUB);
  e.tx = tx;
  e.ty = ty;
  e.w = def.w;
  e.h = def.h;
  e.r = (Math.max(def.w, def.h) * SUB) / 2;
  e.maxHp = def.hp;
  e.maxShield = def.shield;
  e.shield = built ? def.shield : 0;
  e.built = built;
  e.hp = built ? def.hp : Math.max(1, Math.floor(def.hp / 10));
  e.progress = built ? def.time : 0;
  state.entities.set(e.id, e);
  setOcc(state, e, e.id);
  return e;
}

export function addResource(state: GameState, tx: number, ty: number, amount: number): Entity {
  const e = blankEntity(state.nextId++, 'ore', NEUTRAL, tx * SUB + SUB / 2, ty * SUB + SUB / 2);
  e.tx = tx;
  e.ty = ty;
  e.w = 1;
  e.h = 1;
  e.r = SUB / 2;
  e.amount = e.maxAmount = amount;
  e.hp = e.maxHp = 1;
  state.entities.set(e.id, e);
  setOcc(state, e, e.id);
  return e;
}

export function removeEntity(state: GameState, e: Entity): void {
  if (e.kind !== 'unit') setOcc(state, e, 0);
  state.entities.delete(e.id);
}

export function tileAt(v: number): number {
  return Math.floor(v / SUB);
}

/** Can a unit of this domain stand on the tile? Ships need open water; planes go anywhere on the map. */
export function passableTile(state: GameState, tx: number, ty: number, domain: Domain = 'ground'): boolean {
  const { w, h } = state.map;
  if (tx < 0 || ty < 0 || tx >= w || ty >= h) return false;
  const i = ty * w + tx;
  if (domain === 'water') return state.map.swim[i] === 1;
  if (domain === 'air') return true;
  return state.map.walk[i] === 1 && state.occ[i] === 0;
}

export function passableAt(state: GameState, x: number, y: number, domain: Domain = 'ground'): boolean {
  return passableTile(state, tileAt(x), tileAt(y), domain);
}

/** Nearest passable tile to (tx,ty) within maxR rings, or null. */
export function nearestPassable(state: GameState, tx: number, ty: number, maxR: number, domain: Domain = 'ground'): { tx: number; ty: number } | null {
  for (let r = 0; r <= maxR; r++) {
    let best: { tx: number; ty: number } | null = null;
    let bestD = Infinity;
    for (let y = ty - r; y <= ty + r; y++) {
      for (let x = tx - r; x <= tx + r; x++) {
        if (Math.max(Math.abs(x - tx), Math.abs(y - ty)) !== r) continue;
        if (!passableTile(state, x, y, domain)) continue;
        const d = (x - tx) * (x - tx) + (y - ty) * (y - ty);
        if (d < bestD) {
          bestD = d;
          best = { tx: x, ty: y };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/** Passable tile center next to a rect footprint, closest to (fx,fy). Ships look further out for water; planes fly to the middle. */
export function approachRect(
  state: GameState, tx: number, ty: number, w: number, h: number, fx: number, fy: number, domain: Domain = 'ground',
): { x: number; y: number } {
  if (domain === 'air') return { x: (tx + w / 2) * SUB, y: (ty + h / 2) * SUB };
  const rings = domain === 'water' ? 14 : 3;
  for (let ring = 1; ring <= rings; ring++) {
    let best: { x: number; y: number } | null = null;
    let bestD = Infinity;
    for (let y = ty - ring; y < ty + h + ring; y++) {
      for (let x = tx - ring; x < tx + w + ring; x++) {
        const inside = x >= tx - ring + 1 && x < tx + w + ring - 1 && y >= ty - ring + 1 && y < ty + h + ring - 1;
        if (inside) continue;
        if (!passableTile(state, x, y, domain)) continue;
        const cx = x * SUB + SUB / 2;
        const cy = y * SUB + SUB / 2;
        // Diagonal corner tiles are a last resort: they sit just outside interaction range.
        const corner = (x < tx || x >= tx + w) && (y < ty || y >= ty + h);
        const d = dist2(cx, cy, fx, fy) + (corner ? 64 * SUB * SUB : 0);
        if (d < bestD) {
          bestD = d;
          best = { x: cx, y: cy };
        }
      }
    }
    if (best) return best;
  }
  return { x: (tx + w / 2) * SUB, y: (ty + h / 2) * SUB };
}

export function approachPoint(state: GameState, target: Entity, fx: number, fy: number, domain: Domain = 'ground'): { x: number; y: number } {
  if (target.kind === 'unit') return { x: target.x, y: target.y };
  return approachRect(state, target.tx, target.ty, target.w, target.h, fx, fy, domain);
}

/** A spawn point next to a building, closest to (towardX, towardY). Docks launch ships onto the water. */
export function spawnPoint(state: GameState, b: Entity, towardX: number, towardY: number, domain: Domain = 'ground'): { x: number; y: number } {
  return approachRect(state, b.tx, b.ty, b.w, b.h, towardX, towardY, domain === 'water' ? 'water' : 'ground');
}

/** Number of open-water tiles touching a footprint (docks need some). */
export function shoreTiles(state: GameState, tx: number, ty: number, w: number, h: number): number {
  let n = 0;
  for (let y = ty - 1; y <= ty + h; y++) {
    for (let x = tx - 1; x <= tx + w; x++) {
      if (x >= tx && x < tx + w && y >= ty && y < ty + h) continue;
      if (passableTile(state, x, y, 'water')) n++;
    }
  }
  return n;
}

export function teamOf(state: GameState, player: number): number {
  return player >= 0 ? (state.players[player]?.team ?? -1) : -1;
}

/** True when entity t is an enemy of the given player (neutral resources never are). */
export function isHostile(state: GameState, player: number, t: Entity): boolean {
  if (t.owner < 0 || t.kind === 'resource' || t.owner === player) return false;
  return teamOf(state, t.owner) !== teamOf(state, player);
}

export function isAlly(state: GameState, player: number, t: Entity): boolean {
  return t.owner >= 0 && t.owner !== player && teamOf(state, t.owner) === teamOf(state, player);
}

export function entityVisibleTo(state: GameState, player: number, e: Entity): boolean {
  if (e.owner === player) return true;
  const vis = state.fog[player]!.visible;
  const w = state.map.w;
  if (e.kind === 'unit') {
    const tx = tileAt(e.x);
    const ty = tileAt(e.y);
    return vis[ty * w + tx] === 1;
  }
  for (let y = e.ty; y < e.ty + e.h; y++) {
    for (let x = e.tx; x < e.tx + e.w; x++) if (vis[y * w + x] === 1) return true;
  }
  return false;
}

export function entityExploredBy(state: GameState, player: number, e: Entity): boolean {
  const ex = state.fog[player]!.explored;
  const w = state.map.w;
  for (let y = e.ty; y < e.ty + Math.max(1, e.h); y++) {
    for (let x = e.tx; x < e.tx + Math.max(1, e.w); x++) if (ex[y * w + x] === 1) return true;
  }
  return false;
}

export interface PlaceCheck {
  ok: boolean;
  reason: string;
}

/**
 * Whether a building fits at (tx,ty). Own units on the footprint are allowed
 * (they get pushed out when it is placed); enemy units block placement.
 */
export function canPlace(state: GameState, player: number, type: BuildingType, tx: number, ty: number): PlaceCheck {
  const def = BUILDINGS[type];
  const { w, h } = state.map;
  if (tx < 0 || ty < 0 || tx + def.w > w || ty + def.h > h) return { ok: false, reason: 'Out of bounds' };
  for (let y = ty; y < ty + def.h; y++) {
    for (let x = tx; x < tx + def.w; x++) {
      const i = y * w + x;
      if (state.map.walk[i] !== 1) return { ok: false, reason: 'Invalid terrain' };
      if (state.occ[i] !== 0) return { ok: false, reason: 'Location blocked' };
    }
  }
  const x0 = tx * SUB, y0 = ty * SUB, x1 = (tx + def.w) * SUB, y1 = (ty + def.h) * SUB;
  for (const e of state.entities.values()) {
    if (e.dead) continue;
    if (e.kind === 'unit' && e.owner !== player && domainOf(e.type) === 'ground'
      && e.x > x0 - e.r && e.x < x1 + e.r && e.y > y0 - e.r && e.y < y1 + e.r) {
      return { ok: false, reason: 'Enemy units in the way' };
    }
    if (def.main && e.kind === 'resource') {
      const cheb = Math.max(tx - (e.tx + 1), e.tx - (tx + def.w), ty - (e.ty + 1), e.ty - (ty + def.h), -1) + 1;
      if (cheb < 3) return { ok: false, reason: 'Too close to ore' };
    }
  }
  if (def.needsPower && !powered(state, player, x0 + (x1 - x0) / 2, y0 + (y1 - y0) / 2)) {
    return { ok: false, reason: 'Needs a Conduit power field' };
  }
  if (def.shore && shoreTiles(state, tx, ty, def.w, def.h) < 3) return { ok: false, reason: 'Must be built on the coast' };
  return { ok: true, reason: '' };
}

/** True when (x,y) lies inside the power field of one of the player's finished Conduits. */
export function powered(state: GameState, player: number, x: number, y: number): boolean {
  for (const e of state.entities.values()) {
    if (e.dead || e.owner !== player || e.kind !== 'building' || !e.built) continue;
    const r = BUILDINGS[e.type as BuildingType].power;
    if (r > 0 && dist2(e.x, e.y, x, y) <= r * r) return true;
  }
  return false;
}

export function nearestDropoff(state: GameState, owner: number, x: number, y: number): Entity | null {
  let best: Entity | null = null;
  let bestD = Infinity;
  for (const e of state.entities.values()) {
    if (e.dead || e.owner !== owner || e.kind !== 'building' || !e.built) continue;
    if (!BUILDINGS[e.type as BuildingType].dropoff) continue;
    const d = rectDist(e, x, y);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

/** Nearest resource within radius (sub-units). Prefers deposits nobody is mining when preferFree. */
export function findResourceNear(state: GameState, x: number, y: number, radius: number, preferFree: boolean, excludeId = 0): Entity | null {
  let best: Entity | null = null;
  let bestScore = Infinity;
  const r2 = radius * radius;
  for (const e of state.entities.values()) {
    if (e.dead || e.kind !== 'resource' || e.id === excludeId) continue;
    const d = dist2(e.x, e.y, x, y);
    if (d > r2) continue;
    const busy = preferFree && e.miner !== 0 && isMinerActive(state, e) ? 1 : 0;
    const score = busy * 1e12 + d;
    if (score < bestScore) {
      bestScore = score;
      best = e;
    }
  }
  return best;
}

export function isMinerActive(state: GameState, res: Entity): boolean {
  if (res.miner === 0) return false;
  const m = state.entities.get(res.miner);
  return !!m && !m.dead && m.order?.k === 'gather' && m.phase === 1 && m.resId === res.id;
}

export function computeSupply(state: GameState, player: number): { used: number; cap: number } {
  let used = 0;
  let cap = 0;
  for (const e of state.entities.values()) {
    if (e.dead || e.owner !== player) continue;
    if (e.kind === 'unit') used += UNITS[e.type as UnitType].supply;
    else if (e.kind === 'building') {
      for (const u of e.prod) if (isUnitType(u)) used += UNITS[u].supply;
      if (e.built && isBuildingType(e.type)) cap += BUILDINGS[e.type].supply;
    }
  }
  return { used, cap: Math.min(MAX_SUPPLY, cap) };
}

/** One tick of construction: progress and hit points grow together. */
export function advanceConstruction(state: GameState, e: Entity): void {
  const def = BUILDINGS[e.type as BuildingType];
  e.progress++;
  e.hpAcc += e.maxHp * 9;
  const denom = def.time * 10;
  while (e.hpAcc >= denom) {
    e.hpAcc -= denom;
    if (e.hp < e.maxHp) e.hp++;
  }
  if (e.progress >= def.time) {
    e.built = true;
    e.progress = def.time;
    e.hpAcc = 0;
    e.shield = e.maxShield;
    state.events.push({ k: 'done', player: e.owner, id: e.id, type: e.type });
    pushMessage(state, e.owner, `${def.name} complete`);
  }
}

/** One tick of repair by a Rig: half the speed of construction. */
export function repairStep(e: Entity): void {
  const def = BUILDINGS[e.type as BuildingType];
  e.hpAcc += e.maxHp;
  const denom = def.time * 2;
  while (e.hpAcc >= denom) {
    e.hpAcc -= denom;
    if (e.hp < e.maxHp) e.hp++;
  }
  if (e.hp >= e.maxHp) e.hpAcc = 0;
}

export function pushMessage(state: GameState, player: number, text: string): void {
  state.events.push({ k: 'msg', player, text });
}

function newPlayer(id: number, team: number, faction: FactionId): PlayerState {
  const upgrades = {} as Record<UpgradeId, number>;
  for (const u of UPGRADE_IDS) upgrades[u] = 0;
  return {
    id, team, faction, alive: true, ore: START_ORE, supplyUsed: 0, supplyCap: 0, startX: 0, startY: 0, lastAlertTick: -9999,
    stats: { oreMined: 0, oreSpent: 0, unitsTrained: 0, unitsLost: 0, buildingsBuilt: 0, buildingsLost: 0, kills: 0 },
    upgrades,
  };
}

export interface GameOptions {
  seed: number;
  /** Team of each player. Length is the player count (2 to 4). Defaults to a 1v1. */
  teams?: number[];
  /** Faction of each player. Defaults to Directorate. */
  factions?: FactionId[];
  map?: MapType;
  mode?: GameMode;
}

/** Corner indices: 0 top-left, 1 top-right, 2 bottom-left, 3 bottom-right. */
function assignCorners(teams: number[], h: { rng: number }): number[] {
  const n = teams.length;
  const shuffle = (a: number[]): number[] => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = rngNext(h) % (i + 1);
      [a[i], a[j]] = [a[j]!, a[i]!];
    }
    return a;
  };
  if (n === 2) {
    const pair = (rngNext(h) & 1) === 0 ? [0, 3] : [1, 2];
    return shuffle(pair);
  }
  // Two teams of two: teammates share a side of the map.
  const ids = [...new Set(teams)];
  if (n === 4 && ids.length === 2 && teams.filter((t) => t === ids[0]).length === 2) {
    const sides = (rngNext(h) & 1) === 0 ? [[0, 1], [2, 3]] : [[0, 2], [1, 3]];
    const order = shuffle([0, 1]);
    const out: number[] = new Array(n);
    ids.forEach((team, k) => {
      const corners = shuffle([...sides[order[k]!]!]);
      let c = 0;
      teams.forEach((t, p) => {
        if (t === team) out[p] = corners[c++]!;
      });
    });
    return out;
  }
  return shuffle([0, 1, 2, 3]).slice(0, n);
}

export function createGame(opts: GameOptions): GameState {
  const teams = opts.teams && opts.teams.length >= 2 ? opts.teams.slice(0, 4) : [0, 1];
  const mode = opts.mode ?? 'classic';
  const mapType: MapType = mode === 'naval' ? 'islands' : opts.map === 'islands' ? 'frontier' : (opts.map ?? 'frontier');
  const factionOfPlayer = (p: number): FactionId => opts.factions?.[p] ?? 'directorate';
  const gen = generateMap(opts.seed, teams.length, mapType);
  const { w, h } = gen.map;
  const state: GameState = {
    tick: 0,
    seed: opts.seed,
    mode,
    mapType,
    rng: opts.seed | 0,
    map: gen.map,
    entities: new Map(),
    nextId: 1,
    players: teams.map((t, i) => newPlayer(i, t, factionOfPlayer(i))),
    fog: teams.map(() => ({ visible: new Uint8Array(w * h), explored: new Uint8Array(w * h) })),
    occ: new Int32Array(w * h),
    expansions: [...gen.expansions],
    events: [],
    winner: -1,
    pathBudget: 0,
    hits: [],
    pf: new Pathfinder(w, h),
    spatial: new SpatialGrid(w, h),
  };

  for (const o of gen.ore) addResource(state, o.tx, o.ty, o.amount);

  // Decide which corner each player starts in. Empty corners become expansions.
  const corners = assignCorners(teams, state);
  gen.starts.forEach((s, c) => {
    if (!corners.includes(c)) state.expansions.push(s);
  });
  for (let p = 0; p < teams.length; p++) {
    const start = gen.starts[corners[p]!]!;
    const fac = FACTIONS[factionOfPlayer(p)];
    const core = addBuilding(state, fac.main, p, start.tx, start.ty, true);
    state.players[p]!.startX = core.x;
    state.players[p]!.startY = core.y;
    // Workers spawn on the side facing the ore.
    let ox = 0;
    let oy = 0;
    let n = 0;
    for (const e of state.entities.values()) {
      if (e.kind === 'resource' && dist2(e.x, e.y, core.x, core.y) < (10 * SUB) ** 2) {
        ox += e.x;
        oy += e.y;
        n++;
      }
    }
    const tx = n ? Math.trunc(ox / n) : core.x;
    const ty = n ? Math.trunc(oy / n) : core.y + 4 * SUB;
    const patches = [...state.entities.values()]
      .filter((e) => e.kind === 'resource' && dist2(e.x, e.y, core.x, core.y) < (10 * SUB) ** 2)
      .sort((a, b) => dist2(a.x, a.y, core.x, core.y) - dist2(b.x, b.y, core.x, core.y) || a.id - b.id);
    for (let i = 0; i < START_WORKERS; i++) {
      const p0 = spawnPoint(state, core, tx, ty);
      const u = addUnit(state, fac.worker, p, p0.x + ((i % 3) - 1) * 70, p0.y + (Math.floor(i / 3) - 0.5) * 140);
      u.homeX = u.x;
      u.homeY = u.y;
      // Starting workers go straight to work, one per deposit.
      const res = patches[i % Math.max(1, patches.length)];
      if (res) {
        u.order = { k: 'gather', target: res.id };
        u.resId = res.id;
      }
    }
  }
  for (let p = 0; p < teams.length; p++) {
    const s = computeSupply(state, p);
    state.players[p]!.supplyUsed = s.used;
    state.players[p]!.supplyCap = s.cap;
  }
  updateFog(state);
  return state;
}
