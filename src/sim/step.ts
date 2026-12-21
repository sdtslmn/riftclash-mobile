import { updateBuilding, updateVitals } from './buildings';
import { BUILDINGS, FACTIONS } from './defs';
import { applyCommand } from './commands';
import { updateFog } from './fog';
import { movementSystem } from './movement';
import { clearOrders, resolveHits, updateUnit } from './orders';
import type { BuildingType, Command, Entity, GameState } from './types';
import { computeSupply, removeEntity } from './world';

/** Advance the simulation by exactly one tick. Deterministic for a given state and command list. */
export function step(state: GameState, commands: readonly Command[]): void {
  if (state.winner !== -1) return;
  state.events.length = 0;

  const all: Entity[] = [];
  for (const e of state.entities.values()) {
    e.px = e.x;
    e.py = e.y;
    all.push(e);
  }

  for (const c of commands) applyCommand(state, c);

  const grid = state.spatial;
  grid.clear();
  for (const e of state.entities.values()) if (!e.dead && e.kind !== 'resource') grid.insert(e);

  for (const e of all) if (!e.dead && e.kind === 'building') updateBuilding(state, e);

  const units: Entity[] = [];
  for (const e of state.entities.values()) if (e.kind === 'unit' && !e.dead) units.push(e);
  for (const e of units) if (!e.dead) updateUnit(state, e);
  resolveHits(state);
  updateVitals(state);

  movementSystem(state, units);

  // Remove the dead. Workers that die with unplaced build orders get a refund.
  const dead: Entity[] = [];
  for (const e of state.entities.values()) if (e.dead) dead.push(e);
  for (const e of dead) {
    if (e.kind === 'unit') clearOrders(state, e);
    removeEntity(state, e);
  }

  for (let p = 0; p < state.players.length; p++) {
    const s = computeSupply(state, p);
    state.players[p]!.supplyUsed = s.used;
    state.players[p]!.supplyCap = s.cap;
  }

  updateFog(state);
  checkVictory(state);
  state.tick++;
}

/** A player with no structures is eliminated (their remaining units go with them). Last team standing wins. */
/**
 * A player is out when they have no structures left, or when they have no units
 * and nothing that could ever make one again (no finished structure that trains
 * units, and no unfinished one that will finish on its own).
 */
function checkVictory(state: GameState): void {
  const hasBuilding = state.players.map(() => false);
  const canGoOn = state.players.map(() => false);
  for (const e of state.entities.values()) {
    if (e.dead || e.owner < 0) continue;
    if (e.kind === 'unit') canGoOn[e.owner] = true;
    else if (e.kind === 'building') {
      hasBuilding[e.owner] = true;
      const def = BUILDINGS[e.type as BuildingType];
      if (def.trains.length > 0 && (e.built || FACTIONS[def.faction].build !== 'stay')) canGoOn[e.owner] = true;
    }
  }
  for (const p of state.players) {
    if (!p.alive || (hasBuilding[p.id] && canGoOn[p.id])) continue;
    p.alive = false;
    state.events.push({ k: 'eliminated', player: p.id });
    const doomed = [...state.entities.values()].filter((e) => e.owner === p.id && !e.dead);
    for (const e of doomed) {
      e.dead = true;
      state.events.push({ k: 'death', x: e.x, y: e.y, owner: e.owner, kind: e.kind, size: e.r });
      if (e.kind === 'unit') clearOrders(state, e);
      removeEntity(state, e);
    }
  }
  const teams = new Set(state.players.filter((p) => p.alive).map((p) => p.team));
  if (teams.size === 0) state.winner = -2;
  else if (teams.size === 1) state.winner = [...teams][0]!;
}
