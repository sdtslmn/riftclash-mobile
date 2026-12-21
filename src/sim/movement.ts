import { PATH_BUDGET, SUB } from '../config';
import { domainOf, isWorker } from './defs';
import { dist, isqrt } from './math';
import { smoothPath, tileCenter } from './pathfinding';
import { unitSpeed } from './stats';
import type { Entity, GameState } from './types';
import { nearestPassable, passableAt, passableTile, tileAt } from './world';

const MAX_PUSH = 48;
const near: Entity[] = [];

function arrive(e: Entity): void {
  e.moving = false;
  e.arrived = true;
  e.needPath = false;
  e.path = [];
  e.pathIdx = 0;
}

function computePath(state: GameState, e: Entity): void {
  const { w } = state.map;
  const domain = domainOf(e.type);
  if (domain === 'air') {
    // Aircraft fly straight to the goal.
    e.needPath = false;
    e.pathIdx = 0;
    e.path = [];
    e.pathExact = true;
    return;
  }
  const sx = tileAt(e.x);
  const sy = tileAt(e.y);
  let gx = Math.min(w - 1, Math.max(0, tileAt(e.goalX)));
  let gy = Math.min(state.map.h - 1, Math.max(0, tileAt(e.goalY)));
  const goalOk = passableTile(state, gx, gy, domain);
  if (!goalOk) {
    // Ships sent inland stop at the nearest water.
    const n = nearestPassable(state, gx, gy, domain === 'water' ? 40 : 8, domain);
    if (!n) {
      arrive(e);
      return;
    }
    gx = n.tx;
    gy = n.ty;
  }
  e.needPath = false;
  e.pathIdx = 0;
  if (sx === gx && sy === gy) {
    e.path = [];
    e.pathExact = goalOk;
    if (!goalOk) {
      e.path = [gy * w + gx];
    }
    return;
  }
  const grid = domain === 'water' ? state.map.swim : state.map.walk;
  const raw = state.pf.find(grid, state.occ, sx, sy, gx, gy, w * state.map.h);
  if (!raw || raw.length === 0) {
    arrive(e);
    return;
  }
  e.pathExact = goalOk && raw[raw.length - 1] === gy * w + gx;
  e.path = smoothPath(grid, state.occ, w, state.map.h, raw, e.x, e.y);
}

function currentTarget(e: Entity, w: number): [number, number] | null {
  if (e.pathIdx < e.path.length) {
    if (e.pathIdx === e.path.length - 1 && e.pathExact) return [e.goalX, e.goalY];
    return tileCenter(e.path[e.pathIdx]!, w);
  }
  if (e.pathExact) return [e.goalX, e.goalY];
  return null;
}

/** Move to (nx,ny), sliding along walls. Units already inside blocked tiles may always move. */
function tryMove(state: GameState, e: Entity, nx: number, ny: number): boolean {
  const maxX = state.map.w * SUB - 1;
  const maxY = state.map.h * SUB - 1;
  nx = Math.min(maxX, Math.max(0, nx));
  ny = Math.min(maxY, Math.max(0, ny));
  const domain = domainOf(e.type);
  if (domain === 'air' || !passableAt(state, e.x, e.y, domain)) {
    e.x = nx;
    e.y = ny;
    return true;
  }
  if (passableAt(state, nx, ny, domain)) {
    e.x = nx;
    e.y = ny;
    return true;
  }
  if (nx !== e.x && passableAt(state, nx, e.y, domain)) {
    e.x = nx;
    return true;
  }
  if (ny !== e.y && passableAt(state, e.x, ny, domain)) {
    e.y = ny;
    return true;
  }
  return false;
}

function moveUnit(state: GameState, e: Entity): void {
  const w = state.map.w;
  const t = currentTarget(e, w);
  if (!t) {
    arrive(e);
    return;
  }
  let sp = unitSpeed(state, e);
  // Groups travel at the pace of their slowest member until they engage.
  if (e.groupSpeed > 0 && !e.chasing && e.target === 0) sp = Math.min(sp, e.groupSpeed);
  const dx = t[0] - e.x;
  const dy = t[1] - e.y;
  const d = isqrt(dx * dx + dy * dy);
  if (d <= sp) {
    if (tryMove(state, e, t[0], t[1]) && e.x === t[0] && e.y === t[1]) {
      if (e.pathIdx < e.path.length) e.pathIdx++;
      if (e.pathIdx >= e.path.length) {
        if (!e.pathExact || (e.x === e.goalX && e.y === e.goalY)) {
          arrive(e);
          return;
        }
      }
    }
  } else {
    tryMove(state, e, e.x + Math.trunc((dx * sp) / d), e.y + Math.trunc((dy * sp) / d));
  }

  // Progress tracking: give up or repath if we stop getting closer.
  const dg = dist(e.x, e.y, e.goalX, e.goalY);
  if (dg + 12 < e.bestDist) {
    e.bestDist = dg;
    e.stuck = 0;
  } else if (++e.stuck >= 15) {
    e.stuck = 0;
    if (dg <= 2 * SUB) arrive(e);
    else if (e.repaths < 3) {
      e.repaths++;
      e.needPath = true;
    } else arrive(e);
  }
}

/** Workers at work pass through other units, like a mineral line in classic RTS games. */
function isGhost(e: Entity): boolean {
  if (!e.order || !isWorker(e.type)) return false;
  return e.order.k === 'gather' || e.order.k === 'return';
}

function separation(state: GameState, units: Entity[]): void {
  const grid = state.spatial;
  grid.clear();
  for (const u of units) if (!u.dead) grid.insert(u);
  for (const a of units) {
    if (a.dead || isGhost(a)) continue;
    grid.query(a.x, a.y, a.r + 160, near);
    const da = domainOf(a.type);
    for (const b of near) {
      if (b.id <= a.id || b.dead || isGhost(b)) continue;
      // Aircraft only make room for other aircraft; ships and land units never meet.
      if (domainOf(b.type) !== da) continue;
      const min = a.r + b.r;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min) continue;
      let d = isqrt(d2);
      if (d === 0) {
        dx = (a.id + b.id) % 2 === 0 ? 1 : -1;
        dy = a.id % 3 === 0 ? 1 : 0;
        d = 1;
      }
      const overlap = min - d;
      // Moving units shove idle ones aside; equal share otherwise.
      const aMoving = a.moving && !a.needPath;
      const bMoving = b.moving && !b.needPath;
      const shareA = aMoving && !bMoving ? 1 : !aMoving && bMoving ? 3 : 2;
      a.pushX -= Math.trunc((dx * overlap * shareA) / (4 * d));
      a.pushY -= Math.trunc((dy * overlap * shareA) / (4 * d));
      b.pushX += Math.trunc((dx * overlap * (4 - shareA)) / (4 * d));
      b.pushY += Math.trunc((dy * overlap * (4 - shareA)) / (4 * d));
    }
  }
  for (const u of units) {
    if (u.pushX === 0 && u.pushY === 0) continue;
    const px = Math.max(-MAX_PUSH, Math.min(MAX_PUSH, u.pushX));
    const py = Math.max(-MAX_PUSH, Math.min(MAX_PUSH, u.pushY));
    u.pushX = 0;
    u.pushY = 0;
    if (!u.dead) tryMove(state, u, u.x + px, u.y + py);
  }
}

export function movementSystem(state: GameState, units: Entity[]): void {
  state.pathBudget = PATH_BUDGET;
  for (const e of units) {
    if (e.dead || !e.needPath) continue;
    if (state.pathBudget <= 0) break;
    state.pathBudget--;
    computePath(state, e);
  }
  for (const e of units) {
    if (!e.dead && e.moving && !e.needPath) moveUnit(state, e);
  }
  separation(state, units);
}
