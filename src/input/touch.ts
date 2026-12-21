import { SUB, TILE_PX } from '../config';
import type { Game } from '../game';
import { BUILDINGS, FACTIONS, isWorker } from '../sim/defs';
import { rectDistRaw } from '../sim/math';
import { canHit } from '../sim/orders';
import type { BuildingType, Entity } from '../sim/types';
import { canPlace, entityExploredBy, entityVisibleTo, isHostile } from '../sim/world';
import { buzz, settings } from '../settings';
import type { TargetCmd } from '../view';

/** How far (screen px) a finger may drift and still count as a tap. */
const TAP_SLOP = 12;
/** Hold this long without moving to start a box selection. */
export const LONG_PRESS_MS = 380;
const DOUBLE_TAP_MS = 320;
/** A tap this close (screen px) to a unit's edge still hits it. Fingers are not mouse pointers. */
const TOUCH_RADIUS = 22;

type Gesture = 'none' | 'pending' | 'pan' | 'box' | 'pinch' | 'ghost' | 'mousePan';

interface Pt {
  x: number;
  y: number;
}

/**
 * Touch-first input. One finger pans, a tap selects or commands, a long press then drag
 * draws a selection box, two fingers pinch to zoom. Mouse works the same way, with a
 * right click as a quick command and the wheel to zoom. Never changes simulation state
 * directly: everything goes through Game.issue.
 */
export class TouchInput {
  game: Game | null = null;
  private pts = new Map<number, Pt>();
  private gesture: Gesture = 'none';
  private start = { x: 0, y: 0, t: 0 };
  private last = { x: 0, y: 0, t: 0 };
  private vel = { x: 0, y: 0 };
  private pressTimer: ReturnType<typeof setTimeout> | null = null;
  private pinch = { d: 1, mx: 0, my: 0 };
  private ghostOff = { x: 0, y: 0 };
  private lastTap = { id: 0, t: 0 };
  private lastPlacementCheck = 0;
  onPause: () => void = () => {};
  onMarker: (wx: number, wy: number, color: number) => void = () => {};
  onMessage: (text: string) => void = () => {};

  constructor(private canvas: HTMLCanvasElement) {
    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    window.addEventListener('pointermove', (e) => this.onMove(e), { passive: true });
    window.addEventListener('pointerup', (e) => this.onUp(e));
    window.addEventListener('pointercancel', (e) => this.onCancel(e));
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('blur', () => this.reset());
  }

  attach(game: Game): void {
    this.game = game;
    this.reset();
    this.vel = { x: 0, y: 0 };
  }

  private reset(): void {
    this.pts.clear();
    this.gesture = 'none';
    this.clearTimer();
    if (this.game) {
      this.game.view.box = null;
      this.game.view.press = null;
    }
  }

  private clearTimer(): void {
    if (this.pressTimer) clearTimeout(this.pressTimer);
    this.pressTimer = null;
  }

  private local(e: PointerEvent | WheelEvent): Pt {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private toWorld(p: Pt): [number, number] {
    return this.game!.camera.screenToWorld(p.x, p.y);
  }

  private toSub(v: number): number {
    return Math.round((v / TILE_PX) * SUB);
  }

  /** Per-frame work: camera glide after a flick, building ghost validity. */
  update(dtMs: number, now: number): void {
    const g = this.game;
    if (!g || g.paused) return;
    const dt = Math.min(dtMs, 50) / 1000;
    if (this.gesture === 'none' && (Math.abs(this.vel.x) > 4 || Math.abs(this.vel.y) > 4)) {
      const bx = g.camera.x;
      const by = g.camera.y;
      g.camera.pan(this.vel.x * dt, this.vel.y * dt);
      const k = Math.exp(-dt * 5);
      this.vel.x *= k;
      this.vel.y *= k;
      // Stop at the map edge instead of sliding against it.
      if (g.camera.x === bx) this.vel.x = 0;
      if (g.camera.y === by) this.vel.y = 0;
    }
    const m = g.view.mode;
    if (m?.k === 'build') {
      const p = g.view.placement;
      if (!p || p.b !== m.b) this.beginPlacement(m.b);
      else if (now - this.lastPlacementCheck > 150) {
        this.lastPlacementCheck = now;
        p.ok = this.placementOk(p.b, p.tx, p.ty);
      }
    } else if (g.view.placement) g.view.placement = null;
  }

  // ------------------------------------------------------------------ pointer events

  private onDown(e: PointerEvent): void {
    const g = this.game;
    if (!g || g.paused || g.ended) return;
    e.preventDefault();
    const p = this.local(e);
    if (e.pointerType === 'mouse' && e.button === 2) {
      this.quickCommand(p);
      return;
    }
    if (e.pointerType === 'mouse' && e.button === 1) {
      this.gesture = 'mousePan';
      this.pts.set(e.pointerId, p);
      this.last = { x: p.x, y: p.y, t: e.timeStamp };
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.pts.set(e.pointerId, p);
    const now = e.timeStamp;
    if (this.pts.size === 1) {
      this.vel = { x: 0, y: 0 };
      this.start = { x: p.x, y: p.y, t: now };
      this.last = { ...this.start };
      if (this.onGhost(p)) {
        this.gesture = 'ghost';
        return;
      }
      this.gesture = 'pending';
      g.view.press = { x: p.x, y: p.y, t0: performance.now(), dur: LONG_PRESS_MS };
      this.clearTimer();
      this.pressTimer = setTimeout(() => this.armBox(), LONG_PRESS_MS);
    } else if (this.pts.size === 2) {
      this.clearTimer();
      g.view.press = null;
      g.view.box = null;
      this.gesture = 'pinch';
      this.pinchStart();
    }
  }

  private armBox(): void {
    const g = this.game;
    this.pressTimer = null;
    if (!g || this.gesture !== 'pending') return;
    this.gesture = 'box';
    g.view.press = null;
    g.view.box = { x0: this.start.x, y0: this.start.y, x1: this.start.x, y1: this.start.y };
    buzz(15);
  }

  private pinchStart(): void {
    const [a, b] = [...this.pts.values()];
    this.pinch = { d: Math.max(20, Math.hypot(a!.x - b!.x, a!.y - b!.y)), mx: (a!.x + b!.x) / 2, my: (a!.y + b!.y) / 2 };
  }

  private onMove(e: PointerEvent): void {
    const g = this.game;
    if (!g || !this.pts.has(e.pointerId)) return;
    const p = this.local(e);
    this.pts.set(e.pointerId, p);
    g.view.mouseX = p.x;
    g.view.mouseY = p.y;
    [g.view.worldX, g.view.worldY] = this.toWorld(p);
    switch (this.gesture) {
      case 'pending':
        if (Math.hypot(p.x - this.start.x, p.y - this.start.y) > TAP_SLOP) {
          this.clearTimer();
          g.view.press = null;
          this.gesture = 'pan';
          this.panTo(p, e.timeStamp);
        }
        break;
      case 'pan':
      case 'mousePan':
        this.panTo(p, e.timeStamp);
        break;
      case 'box':
        if (g.view.box) {
          g.view.box.x1 = p.x;
          g.view.box.y1 = p.y;
        }
        break;
      case 'ghost': {
        const [wx, wy] = this.toWorld(p);
        this.setPlacementAt(wx + this.ghostOff.x, wy + this.ghostOff.y);
        break;
      }
      case 'pinch': {
        if (this.pts.size < 2) break;
        const [a, b] = [...this.pts.values()];
        const d = Math.max(20, Math.hypot(a!.x - b!.x, a!.y - b!.y));
        const mx = (a!.x + b!.x) / 2;
        const my = (a!.y + b!.y) / 2;
        g.camera.pan(this.pinch.mx - mx, this.pinch.my - my);
        g.camera.zoomAt(mx, my, d / this.pinch.d);
        this.pinch = { d, mx, my };
        break;
      }
    }
  }

  private panTo(p: Pt, t: number): void {
    const g = this.game!;
    const dx = this.last.x - p.x;
    const dy = this.last.y - p.y;
    g.camera.pan(dx, dy);
    const dt = Math.max(1, t - this.last.t) / 1000;
    // Smoothed flick speed in screen px per second.
    this.vel.x = this.vel.x * 0.6 + (dx / dt) * 0.4;
    this.vel.y = this.vel.y * 0.6 + (dy / dt) * 0.4;
    this.last = { x: p.x, y: p.y, t };
  }

  private onUp(e: PointerEvent): void {
    const g = this.game;
    if (!g || !this.pts.has(e.pointerId)) return;
    this.pts.delete(e.pointerId);
    if (this.gesture === 'pinch') {
      if (this.pts.size === 1) {
        // Carry on panning with the finger that stayed, without a jump.
        const rest = [...this.pts.values()][0]!;
        this.gesture = 'pan';
        this.last = { x: rest.x, y: rest.y, t: e.timeStamp };
        this.vel = { x: 0, y: 0 };
      } else if (this.pts.size === 0) this.gesture = 'none';
      return;
    }
    if (this.pts.size > 0) return;
    this.clearTimer();
    g.view.press = null;
    const gesture = this.gesture;
    this.gesture = 'none';
    switch (gesture) {
      case 'pending':
        this.tap(this.start, e.timeStamp);
        break;
      case 'pan':
      case 'mousePan':
        // A flick keeps gliding; a drag that stopped before release does not.
        if (e.timeStamp - this.last.t > 80) this.vel = { x: 0, y: 0 };
        else {
          const cap = 4000;
          this.vel.x = Math.max(-cap, Math.min(cap, this.vel.x));
          this.vel.y = Math.max(-cap, Math.min(cap, this.vel.y));
        }
        break;
      case 'box': {
        const b = g.view.box;
        g.view.box = null;
        if (b && (Math.abs(b.x1 - b.x0) > 14 || Math.abs(b.y1 - b.y0) > 14)) this.boxSelect(b);
        else this.longPress(this.start);
        break;
      }
      default:
        break;
    }
  }

  private onCancel(e: PointerEvent): void {
    if (!this.pts.has(e.pointerId)) return;
    this.reset();
  }

  private onWheel(e: WheelEvent): void {
    const g = this.game;
    if (!g) return;
    e.preventDefault();
    const p = this.local(e);
    g.camera.zoomAt(p.x, p.y, e.deltaY < 0 ? 1.12 : 1 / 1.12);
  }

  private onKey(e: KeyboardEvent): void {
    const g = this.game;
    if (!g || (e.target as HTMLElement)?.tagName === 'INPUT') return;
    if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
      e.preventDefault();
      if (e.key === 'Escape' && g.view.mode) this.cancelMode();
      else this.onPause();
    }
  }

  // ------------------------------------------------------------------ picking

  /** The entity under a screen point, with a finger-sized margin around units. */
  entityAtScreen(p: Pt): Entity | null {
    const [wx, wy] = this.toWorld(p);
    return this.entityAt(wx, wy, TOUCH_RADIUS);
  }

  entityAt(wx: number, wy: number, slopPx = 6): Entity | null {
    const g = this.game;
    if (!g) return null;
    const sx = this.toSub(wx);
    const sy = this.toSub(wy);
    const slop = (slopPx / g.camera.zoom / TILE_PX) * SUB;
    const me = g.view.player;
    let best: Entity | null = null;
    let bestScore = Infinity;
    for (const e of g.state.entities.values()) {
      if (e.dead) continue;
      const visible = g.spectating || e.owner === me || (e.kind === 'resource' ? entityExploredBy(g.state, me, e) : entityVisibleTo(g.state, me, e));
      if (!visible) continue;
      let score: number;
      if (e.kind === 'unit') {
        const d = Math.hypot(e.x - sx, e.y - sy) - e.r;
        if (d > slop) continue;
        score = d - 100000; // units win over the buildings they stand next to
      } else {
        const d = rectDistRaw(e.tx * SUB, e.ty * SUB, (e.tx + e.w) * SUB, (e.ty + e.h) * SUB, sx, sy);
        if (d > slop * 0.35) continue;
        score = d;
      }
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  private ownSelected(): Entity[] {
    const g = this.game!;
    return g.view.selection
      .map((id) => g.state.entities.get(id))
      .filter((e): e is Entity => !!e && !e.dead && e.owner === g.view.player);
  }

  // ------------------------------------------------------------------ taps

  private tap(p: Pt, t: number): void {
    const g = this.game!;
    const [wx, wy] = this.toWorld(p);
    const mode = g.view.mode;
    if (mode?.k === 'build') {
      this.setPlacementAt(wx, wy);
      return;
    }
    if (mode?.k === 'target') {
      this.targetCommand(mode.cmd, wx, wy);
      g.view.mode = null;
      return;
    }
    if (mode?.k === 'repeat') g.view.mode = null;
    const me = g.view.player;
    const target = this.entityAtScreen(p);
    const sel = this.ownSelected();
    const units = sel.filter((e) => e.kind === 'unit');

    if (target && target.owner === me) {
      const dbl = this.lastTap.id === target.id && t - this.lastTap.t < DOUBLE_TAP_MS;
      this.lastTap = { id: target.id, t };
      if (dbl) {
        this.selectType(target);
        return;
      }
      // Workers tapped onto one of our unfinished or damaged structures go to work on it.
      if (units.length && !g.view.selection.includes(target.id) && this.tryRepair(units, target, wx, wy)) return;
      g.view.selection = [target.id];
      return;
    }
    this.lastTap = { id: 0, t };
    if (target && isHostile(g.state, me, target)) {
      const hitters = units.filter((u) => canHit(u, target));
      if (hitters.length) {
        g.issue({ t: 'attack', player: me, ids: hitters.map((u) => u.id), target: target.id, queue: false });
        this.onMarker(wx, wy, 0xff5050);
        buzz();
        return;
      }
      g.view.selection = [target.id];
      return;
    }
    if (target && target.kind === 'resource') {
      const workers = units.filter((u) => isWorker(u.type));
      if (workers.length) {
        g.issue({ t: 'gather', player: me, ids: workers.map((u) => u.id), target: target.id, queue: false });
        const rest = units.filter((u) => !isWorker(u.type)).map((u) => u.id);
        if (rest.length) g.issue({ t: 'move', player: me, ids: rest, x: this.toSub(wx), y: this.toSub(wy), queue: false });
        this.onMarker(wx, wy, 0x4fe3ff);
        buzz();
        return;
      }
      g.view.selection = [target.id];
      return;
    }
    if (target) {
      // An ally's unit or building: show it.
      g.view.selection = [target.id];
      return;
    }
    if (units.length) {
      this.groundCommand(units, wx, wy);
      return;
    }
    g.view.selection = [];
  }

  /** Long press without a drag: every unit of that type on screen, or clear the selection. */
  private longPress(p: Pt): void {
    const g = this.game!;
    if (g.view.mode) return;
    const t = this.entityAtScreen(p);
    if (t && t.owner === g.view.player) this.selectType(t);
    else g.view.selection = [];
    buzz(8);
  }

  private tryRepair(units: Entity[], target: Entity, wx: number, wy: number): boolean {
    const g = this.game!;
    const me = g.view.player;
    if (target.kind !== 'building') return false;
    const fac = FACTIONS[g.state.players[me]!.faction];
    const needs = !target.built || (fac.repair && target.hp < target.maxHp);
    if (!needs || !fac.repair) return false;
    const fixers = units.filter((u) => isWorker(u.type)).map((u) => u.id);
    if (!fixers.length) return false;
    g.issue({ t: 'repair', player: me, ids: fixers, target: target.id, queue: false });
    this.onMarker(wx, wy, 0xf0b429);
    buzz();
    return true;
  }

  private groundCommand(units: Entity[], wx: number, wy: number): void {
    const g = this.game!;
    const me = g.view.player;
    const x = this.toSub(wx);
    const y = this.toSub(wy);
    const workers = units.filter((u) => isWorker(u.type)).map((u) => u.id);
    const army = units.filter((u) => !isWorker(u.type)).map((u) => u.id);
    if (workers.length) g.issue({ t: 'move', player: me, ids: workers, x, y, queue: false });
    if (army.length) {
      if (settings.tap === 'attack') g.issue({ t: 'attackMove', player: me, ids: army, x, y, queue: false });
      else g.issue({ t: 'move', player: me, ids: army, x, y, queue: false });
    }
    this.onMarker(wx, wy, army.length && settings.tap === 'attack' ? 0xff8a50 : 0x4dff88);
    buzz();
  }

  /** Desktop right click: the classic smart command. */
  private quickCommand(p: Pt): void {
    const g = this.game!;
    if (g.view.mode) {
      this.cancelMode();
      return;
    }
    const units = this.ownSelected().filter((e) => e.kind === 'unit');
    if (!units.length) return;
    const saved = g.view.selection;
    this.tap(p, -1e9);
    g.view.selection = saved;
  }

  private selectType(t: Entity): void {
    const g = this.game!;
    const cam = g.camera;
    const same = [...g.state.entities.values()].filter((e) => {
      if (e.dead || e.owner !== g.view.player || e.type !== t.type) return false;
      const [sx, sy] = cam.worldToScreen((e.x / SUB) * TILE_PX, (e.y / SUB) * TILE_PX);
      return sx >= 0 && sy >= 0 && sx <= cam.viewW && sy <= cam.viewH;
    });
    g.view.selection = same.map((e) => e.id);
    buzz(8);
  }

  private boxSelect(b: { x0: number; y0: number; x1: number; y1: number }): void {
    const g = this.game!;
    const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1);
    const y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1);
    const inBox = (e: Entity): boolean => {
      const [sx, sy] = g.camera.worldToScreen((e.x / SUB) * TILE_PX, (e.y / SUB) * TILE_PX);
      const pad = e.kind === 'unit' ? (e.r / SUB) * TILE_PX * g.camera.zoom : 0;
      return sx + pad >= x0 && sx - pad <= x1 && sy + pad >= y0 && sy - pad <= y1;
    };
    const mine = [...g.state.entities.values()].filter((e) => !e.dead && e.owner === g.view.player && inBox(e));
    let pick = mine.filter((e) => e.kind === 'unit');
    // A box over army and workers takes the army: workers are rarely wanted in a fight.
    const army = pick.filter((e) => !isWorker(e.type));
    if (army.length) pick = army;
    if (!pick.length) pick = mine.filter((e) => e.kind === 'building');
    g.view.selection = pick.map((e) => e.id);
    if (pick.length) buzz(10);
  }

  // ------------------------------------------------------------------ commands

  /** Issue a targeted command at a world-pixel position (also used by the minimap). */
  targetCommand(cmd: TargetCmd, wx: number, wy: number, allowEntity = true): void {
    const g = this.game!;
    const p = g.view.player;
    const sel = this.ownSelected();
    const ids = sel.filter((e) => e.kind === 'unit').map((e) => e.id);
    const x = this.toSub(wx);
    const y = this.toSub(wy);
    const target = allowEntity ? this.entityAt(wx, wy, TOUCH_RADIUS) : null;
    buzz();
    if (cmd === 'rally') {
      const bids = sel.filter((e) => e.kind === 'building').map((e) => e.id);
      g.issue({ t: 'rally', player: p, ids: bids, x, y, target: target?.kind === 'resource' ? target.id : 0 });
      this.onMarker(wx, wy, 0x4dff88);
      return;
    }
    if (!ids.length) return;
    if (cmd === 'gather') {
      if (target?.kind === 'resource') g.issue({ t: 'gather', player: p, ids, target: target.id, queue: false });
      this.onMarker(wx, wy, 0x4fe3ff);
      return;
    }
    if (cmd === 'repair') {
      if (target && target.owner === p && target.kind === 'building') g.issue({ t: 'repair', player: p, ids, target: target.id, queue: false });
      else this.onMessage('Pick one of your structures to repair');
      this.onMarker(wx, wy, 0xf0b429);
      return;
    }
    if (cmd === 'attackMove') {
      if (target && isHostile(g.state, p, target)) g.issue({ t: 'attack', player: p, ids, target: target.id, queue: false });
      else g.issue({ t: 'attackMove', player: p, ids, x, y, queue: false });
      this.onMarker(wx, wy, 0xff5050);
      return;
    }
    g.issue({ t: 'move', player: p, ids, x, y, queue: false });
    this.onMarker(wx, wy, 0x4dff88);
  }

  cancelMode(): void {
    const g = this.game;
    if (!g) return;
    g.view.mode = null;
    g.view.placement = null;
  }

  // ------------------------------------------------------------------ building placement

  /** Start placing: the outline appears in the middle of the screen, ready to drag. */
  beginPlacement(b: BuildingType): void {
    const g = this.game!;
    const cam = g.camera;
    const sx = cam.leftInset + (cam.viewW - cam.leftInset - cam.rightInset) / 2;
    const sy = cam.topInset + (cam.viewH - cam.topInset - cam.bottomInset) / 2;
    const [wx, wy] = cam.screenToWorld(sx, sy);
    // Start on the nearest free spot to the middle of the screen, so the outline is green.
    const def = BUILDINGS[b];
    const cx = Math.round(wx / TILE_PX - def.w / 2);
    const cy = Math.round(wy / TILE_PX - def.h / 2);
    for (let r = 0; r <= 10; r++) {
      let best: [number, number] | null = null;
      let bestD = Infinity;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (!this.placementOk(b, cx + dx, cy + dy)) continue;
          const d = dx * dx + dy * dy;
          if (d < bestD) {
            bestD = d;
            best = [cx + dx, cy + dy];
          }
        }
      }
      if (best) {
        this.setPlacementAt((best[0] + def.w / 2) * TILE_PX, (best[1] + def.h / 2) * TILE_PX);
        return;
      }
    }
    this.setPlacementAt(wx, wy);
  }

  private setPlacementAt(wx: number, wy: number): void {
    const g = this.game!;
    const m = g.view.mode;
    if (!m || m.k !== 'build') return;
    const def = BUILDINGS[m.b];
    const tx = Math.max(0, Math.min(g.state.map.w - def.w, Math.round(wx / TILE_PX - def.w / 2)));
    const ty = Math.max(0, Math.min(g.state.map.h - def.h, Math.round(wy / TILE_PX - def.h / 2)));
    const cur = g.view.placement;
    if (cur && cur.b === m.b && cur.tx === tx && cur.ty === ty) return;
    g.view.placement = { b: m.b, tx, ty, ok: this.placementOk(m.b, tx, ty) };
  }

  /** Is a screen point on (or right next to) the placement outline? */
  private onGhost(p: Pt): boolean {
    const g = this.game!;
    const pl = g.view.placement;
    if (!pl || g.view.mode?.k !== 'build') return false;
    const def = BUILDINGS[pl.b];
    const [wx, wy] = this.toWorld(p);
    const margin = 18 / g.camera.zoom;
    const x0 = pl.tx * TILE_PX - margin, x1 = (pl.tx + def.w) * TILE_PX + margin;
    const y0 = pl.ty * TILE_PX - margin, y1 = (pl.ty + def.h) * TILE_PX + margin;
    if (wx < x0 || wx > x1 || wy < y0 || wy > y1) return false;
    this.ghostOff = { x: (pl.tx + def.w / 2) * TILE_PX - wx, y: (pl.ty + def.h / 2) * TILE_PX - wy };
    return true;
  }

  private placementOk(b: BuildingType, tx: number, ty: number): boolean {
    const g = this.game!;
    const def = BUILDINGS[b];
    if (!canPlace(g.state, g.view.player, b, tx, ty).ok) return false;
    const ex = g.state.fog[g.view.player]!.explored;
    for (let y = ty; y < ty + def.h; y++) {
      for (let x = tx; x < tx + def.w; x++) if (!ex[y * g.state.map.w + x]) return false;
    }
    return true;
  }

  /** Why the outline is red, for the message line. */
  placementProblem(): string {
    const g = this.game!;
    const pl = g.view.placement;
    if (!pl) return '';
    const r = canPlace(g.state, g.view.player, pl.b, pl.tx, pl.ty);
    if (!r.ok) return r.reason ?? "Can't build there";
    return 'Explore that area first';
  }

  /** Confirm the outline: the nearest selected worker goes to build it. */
  confirmPlacement(): boolean {
    const g = this.game!;
    const m = g.view.mode;
    const pl = g.view.placement;
    if (!m || m.k !== 'build' || !pl) return false;
    pl.ok = this.placementOk(pl.b, pl.tx, pl.ty);
    if (!pl.ok) {
      this.onMessage(this.placementProblem());
      return false;
    }
    const workers = this.ownSelected().filter((e) => isWorker(e.type));
    if (!workers.length) {
      this.cancelMode();
      return false;
    }
    const b = pl.b;
    const cx = (pl.tx + BUILDINGS[b].w / 2) * SUB;
    const cy = (pl.ty + BUILDINGS[b].h / 2) * SUB;
    const w = workers.reduce((a, c) => (Math.hypot(c.x - cx, c.y - cy) < Math.hypot(a.x - cx, a.y - cy) ? c : a));
    const res = w.order?.k === 'gather' ? w.order.target : 0;
    g.issue({ t: 'build', player: g.view.player, id: w.id, b, tx: pl.tx, ty: pl.ty, queue: false });
    // Send the builder back to mining afterwards.
    if (res) g.issue({ t: 'gather', player: g.view.player, ids: [w.id], target: res, queue: true });
    this.onMarker((pl.tx + BUILDINGS[b].w / 2) * TILE_PX, (pl.ty + BUILDINGS[b].h / 2) * TILE_PX, 0x4dff88);
    this.cancelMode();
    buzz(20);
    return true;
  }
}
