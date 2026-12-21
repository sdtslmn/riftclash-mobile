import { settings, type Quality } from '../settings';
import { Application, CanvasSource, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { SUB, TILE_PX } from '../config';
import { BUILDINGS, isWorker } from '../sim/defs';
import type { BuildingType, Entity, EntityType, GameEvent, GameState } from '../sim/types';
import { entityExploredBy, entityVisibleTo } from '../sim/world';
import type { ViewState } from '../view';
import type { Camera } from './camera';
import { initIcons } from './icons';
import { PLAYER_COLORS, drawBuilding, drawOre, drawTurretBarrel, shade } from './shapes';
import { buildUnitSprite, type UnitSprite } from './sprites';
import { TERRAIN_RES, bakeTerrain } from './terrain';

const S = TILE_PX / SUB;
/** Fog texture pixels per tile. */
const FOG_RES = 4;
const px = (v: number): number => v * S;

interface View {
  root: Container;
  /** Building or ore drawing (unused for units, which use `sprite`). */
  body: Graphics;
  extra: Graphics | null;
  sprite: UnitSprite | null;
  type: EntityType;
  owner: number;
  built: boolean;
  facing: number;
  /** Walk cycle phase, last drawn position, last shot time and how far into the walk pose we are. */
  walk: number;
  lastX: number;
  lastY: number;
  fireT: number;
  legBlend: number;
  /** Enemy building remembered from the last time it was seen. */
  ghost: { tx: number; ty: number; w: number; h: number } | null;
}

interface Fx {
  k: 'bullet' | 'melee' | 'shell' | 'beam' | 'flame' | 'death' | 'bigdeath' | 'marker';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  t0: number;
  dur: number;
  color: number;
  size: number;
}

export class Renderer {
  app!: Application;
  private world = new Container();
  private terrain: Sprite | null = null;
  private grid = new Graphics();
  private ground = new Graphics();
  private decals = new Graphics();
  private scorches: { x: number; y: number; r: number; t0: number }[] = [];
  private entityLayer = new Container();
  /** Aircraft fly above structures and ground units. */
  private airLayer = new Container();
  private bars = new Graphics();
  private fx = new Graphics();
  private fogSprite: Sprite | null = null;
  private fogCanvas: HTMLCanvasElement | null = null;
  private fogSmall: HTMLCanvasElement | null = null;
  private fogImg: ImageData | null = null;
  private fogTex: Texture | null = null;
  private overlay = new Graphics();
  private screen = new Graphics();
  private views = new Map<number, View>();
  private effects: Fx[] = [];
  private lastFogTick = -1;
  private player = 0;
  private colors: number[] = PLAYER_COLORS;
  /** Show everything (used when an eliminated player keeps watching). */
  revealAll = false;

  async init(parent: HTMLElement): Promise<void> {
    this.app = new Application();
    await this.app.init({
      resizeTo: parent,
      background: 0x07090c,
      antialias: true,
      autoDensity: true,
      resolution: Renderer.resolutionFor(settings.quality),
      preference: 'webgl',
    });
    parent.appendChild(this.app.canvas);
    initIcons(this.app.renderer);
    this.app.stage.eventMode = 'none';
    this.app.stage.interactiveChildren = false;
    this.world.addChild(this.grid, this.decals, this.ground, this.entityLayer, this.airLayer, this.bars, this.fx);
    this.app.stage.addChild(this.world, this.screen);
  }

  /** Render resolution for a graphics setting. Phones with 3x screens do not need all of it. */
  static resolutionFor(q: Quality): number {
    const dpr = window.devicePixelRatio || 1;
    return Math.min(dpr, q === 'high' ? 2.5 : q === 'balanced' ? 1.5 : 1);
  }

  /** Apply a graphics setting: render resolution and frame cap. */
  setQuality(q: Quality): void {
    const r = this.app.renderer;
    r.resolution = Renderer.resolutionFor(q);
    r.resize(r.screen.width, r.screen.height);
    this.app.ticker.maxFPS = q === 'battery' ? 30 : 60;
  }

  get canvas(): HTMLCanvasElement {
    return this.app.canvas;
  }

  /** Prepare for a new match. */
  setup(state: GameState, player: number, colors: number[] = PLAYER_COLORS): void {
    this.player = player;
    this.colors = colors;
    this.revealAll = false;
    for (const v of this.views.values()) v.root.destroy({ children: true });
    this.views.clear();
    this.effects = [];
    this.scorches = [];
    this.lastFogTick = -1;

    if (this.terrain) {
      this.terrain.texture.destroy(true);
      this.terrain.destroy();
    }
    const tc = bakeTerrain(state.map, state.seed);
    const ttex = new Texture({ source: new CanvasSource({ resource: tc, scaleMode: 'linear' }) });
    this.terrain = new Sprite(ttex);
    this.terrain.scale.set(TILE_PX / TERRAIN_RES);
    this.world.addChildAt(this.terrain, 0);

    this.grid.clear();
    const W = state.map.w * TILE_PX;
    const H = state.map.h * TILE_PX;
    for (let x = 0; x <= state.map.w; x++) this.grid.moveTo(x * TILE_PX, 0).lineTo(x * TILE_PX, H);
    for (let y = 0; y <= state.map.h; y++) this.grid.moveTo(0, y * TILE_PX).lineTo(W, y * TILE_PX);
    this.grid.stroke({ width: 1, color: 0xffffff, alpha: 0.07 });
    this.grid.visible = false;

    if (this.fogSprite) {
      this.fogSprite.texture.destroy(true);
      this.fogSprite.destroy();
    }
    this.fogSmall = document.createElement('canvas');
    this.fogSmall.width = state.map.w;
    this.fogSmall.height = state.map.h;
    this.fogCanvas = document.createElement('canvas');
    this.fogCanvas.width = state.map.w * FOG_RES;
    this.fogCanvas.height = state.map.h * FOG_RES;
    this.fogImg = new ImageData(state.map.w, state.map.h);
    this.fogTex = new Texture({ source: new CanvasSource({ resource: this.fogCanvas, scaleMode: 'linear', transparent: true }) });
    this.fogSprite = new Sprite(this.fogTex);
    this.fogSprite.scale.set(TILE_PX / FOG_RES);
    this.world.addChild(this.fogSprite, this.overlay);
  }

  /** Turn simulation events into visual effects. */
  onEvents(state: GameState, events: readonly GameEvent[], now: number): void {
    const vis = state.fog[this.player]!.visible;
    const w = state.map.w;
    const seen = (x: number, y: number): boolean => this.revealAll || vis[Math.floor(y / SUB) * w + Math.floor(x / SUB)] === 1;
    for (const ev of events) {
      if (ev.k === 'shot') {
        if (!seen(ev.x1, ev.y1) && !seen(ev.x2, ev.y2)) continue;
        const shooter = this.views.get(ev.src);
        if (shooter) shooter.fireT = now;
        const dur = ev.weapon === 'shell' ? 380 : ev.weapon === 'melee' ? 160 : ev.weapon === 'beam' ? 140 : ev.weapon === 'flame' ? 260 : 90;
        // Synod beams glow cyan; other factions' turrets fire a warmer beam.
        const synod = ev.owner >= 0 && state.players[ev.owner]?.faction === 'synod';
        this.effects.push({
          k: ev.weapon, x1: px(ev.x1), y1: px(ev.y1), x2: px(ev.x2), y2: px(ev.y2), t0: now, dur,
          color: ev.weapon === 'beam' ? (synod ? 0x7fe8ff : 0xffd27a) : ev.weapon === 'shell' ? 0xffa040 : ev.weapon === 'flame' ? 0xff7a1a : 0xffe28a, size: 0,
        });
      } else if (ev.k === 'death') {
        if (!seen(ev.x, ev.y)) continue;
        const big = ev.kind === 'building';
        this.scorches.push({ x: px(ev.x), y: px(ev.y), r: big ? px(ev.size) * 0.45 : px(ev.size) * 1.1 + 4, t0: now });
        if (this.scorches.length > 120) this.scorches.shift();
        this.effects.push({
          k: big ? 'bigdeath' : 'death', x1: px(ev.x), y1: px(ev.y), x2: 0, y2: 0, t0: now,
          dur: big ? 900 : 520, color: this.colorOf(ev.owner), size: px(ev.size),
        });
      }
    }
  }

  addMarker(wx: number, wy: number, color: number, now: number): void {
    this.effects.push({ k: 'marker', x1: wx, y1: wy, x2: 0, y2: 0, t0: now, dur: 450, color, size: 14 });
  }

  render(state: GameState, alpha: number, cam: Camera, view: ViewState, now: number): void {
    this.world.scale.set(cam.zoom);
    this.world.position.set(-cam.x * cam.zoom, -cam.y * cam.zoom);
    this.grid.visible = view.showGrid;

    if (state.tick !== this.lastFogTick) {
      this.updateFog(state);
      this.lastFogTick = state.tick;
    }
    if (this.fogSprite) this.fogSprite.visible = !this.revealAll;

    const selected = new Set(view.selection);
    const vx0 = cam.x - 80;
    const vy0 = cam.y - 80;
    const vx1 = cam.x + cam.viewW / cam.zoom + 80;
    const vy1 = cam.y + cam.viewH / cam.zoom + 80;

    this.ground.clear();
    this.bars.clear();
    const live = new Set<number>();

    for (const e of state.entities.values()) {
      if (e.dead) continue;
      live.add(e.id);
      const visible = this.revealAll || e.owner === this.player ||
        (e.kind === 'resource' ? entityExploredBy(state, this.player, e) : entityVisibleTo(state, this.player, e));
      let v = this.views.get(e.id);
      if (!visible) {
        // Enemy buildings stay on screen as remembered ghosts once seen.
        if (v && v.ghost && e.kind === 'building') {
          v.root.visible = true;
          v.root.alpha = 0.5;
        } else if (v) v.root.visible = false;
        continue;
      }
      if (!v) v = this.createView(e);
      v.root.alpha = 1;
      if (e.kind === 'building' && e.owner !== this.player) v.ghost = { tx: e.tx, ty: e.ty, w: e.w, h: e.h };
      this.updateView(state, e, v, alpha, now);
      const x = v.root.position.x;
      const y = v.root.position.y;
      const onScreen = x > vx0 && x < vx1 && y > vy0 && y < vy1;
      v.root.visible = onScreen;
      if (!onScreen) continue;

      const isSel = selected.has(e.id);
      if (isSel || e.id === view.hover) this.drawSelection(state, e, x, y, isSel ? 1 : 0.45);
      const recentlyHit = state.tick - e.lastHit < 100;
      // Shield shimmer while a Synod shield is soaking hits.
      if (e.maxShield > 0 && e.shield > 0 && state.tick - e.lastHit < 6) {
        const rr = e.kind === 'unit' ? px(e.r) + 5 : (Math.max(e.w, e.h) * TILE_PX) / 2 + 4;
        this.ground.circle(x, y, rr).stroke({ width: 2, color: 0x7fe8ff, alpha: 0.6 * (1 - (state.tick - e.lastHit) / 6) });
      }
      if (e.kind !== 'resource' && (isSel || e.id === view.hover || recentlyHit || (e.kind === 'building' && !e.built))) {
        this.drawBars(e, x, y);
      }
    }

    // Remove views of entities that no longer exist, unless they are remembered ghosts still under fog.
    const vis = state.fog[this.player]!.visible;
    for (const [id, v] of this.views) {
      if (live.has(id)) continue;
      if (v.ghost && !this.revealAll) {
        let anyVisible = false;
        for (let y = v.ghost.ty; y < v.ghost.ty + v.ghost.h && !anyVisible; y++) {
          for (let x = v.ghost.tx; x < v.ghost.tx + v.ghost.w; x++) if (vis[y * state.map.w + x]) anyVisible = true;
        }
        if (!anyVisible) {
          v.root.visible = true;
          v.root.alpha = 0.5;
          continue;
        }
      }
      v.root.destroy({ children: true });
      this.views.delete(id);
    }

    this.drawEffects(now);
    this.drawOverlay(state, view);
    this.drawScreen(view, now);
  }

  private createView(e: Entity): View {
    const color = this.colorOf(e.owner);
    const body = new Graphics();
    let root = new Container();
    let extra: Graphics | null = null;
    let sprite: UnitSprite | null = null;
    if (e.kind === 'unit') {
      sprite = buildUnitSprite(e.type, color, px(e.r) + 1);
      root = sprite.root;
    } else {
      root.addChild(body);
    }
    if (e.kind === 'unit') {
      // drawn by the sprite
    } else if (e.kind === 'building') {
      drawBuilding(body, e.type, color, e.w * TILE_PX, e.h * TILE_PX, e.built);
      if (BUILDINGS[e.type as BuildingType].damage > 0) {
        extra = new Graphics();
        drawTurretBarrel(extra, color, 22, e.type);
        root.addChild(extra);
      }
    } else {
      drawOre(body, TILE_PX);
    }
    const v: View = {
      root, body, extra, sprite, type: e.type, owner: e.owner, built: e.built, facing: 0,
      walk: 0, lastX: px(e.x), lastY: px(e.y), fireT: -1e9, legBlend: 0, ghost: null,
    };
    (sprite?.air ? this.airLayer : this.entityLayer).addChild(root);
    this.views.set(e.id, v);
    return v;
  }

  private updateView(state: GameState, e: Entity, v: View, alpha: number, now: number): void {
    const x = px(e.px + (e.x - e.px) * alpha);
    const y = px(e.py + (e.y - e.py) * alpha);
    v.root.position.set(x, y);
    const color = this.colorOf(e.owner);
    if (e.kind === 'unit' && v.sprite) {
      const sp = v.sprite;
      // Turn smoothly toward the target, or toward the direction of travel.
      const t = e.target ? state.entities.get(e.target) : undefined;
      let want = v.facing;
      if (t && !t.dead && !e.moving) want = Math.atan2(t.y - e.y, t.x - e.x);
      else if (e.x !== e.px || e.y !== e.py) want = Math.atan2(e.y - e.py, e.x - e.px);
      let d = want - v.facing;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      v.facing += d * 0.35;
      sp.body.rotation = v.facing;
      // Walk cycle: boots step, tracks roll.
      const moved = Math.hypot(x - v.lastX, y - v.lastY);
      v.lastX = x;
      v.lastY = y;
      if (moved > 0.02 && moved < 40) {
        v.walk += moved / Math.max(4, px(e.r) * 0.9);
        v.legBlend = Math.min(1, v.legBlend + 0.25);
      } else v.legBlend = Math.max(0, v.legBlend - 0.15);
      if (sp.legs) {
        const o = Math.sin(v.walk) * sp.stride * v.legBlend;
        sp.legs[0].x = o;
        sp.legs[1].x = -o;
      }
      if (sp.treads) {
        const f = Math.floor(v.walk * 2) % 2;
        sp.treads[0].visible = f === 0;
        sp.treads[1].visible = f === 1;
      }
      if (sp.cargo) sp.cargo.visible = e.carrying > 0;
      if (sp.weapon) {
        const k = Math.max(0, 1 - (now - v.fireT) / (sp.swing ? 260 : 140));
        if (sp.swing) sp.weapon.rotation = -1.1 * Math.sin(k * Math.PI);
        else sp.weapon.x = -sp.recoil * k;
        // Workers dig while mining and while building or repairing.
        if ((e.order?.k === 'gather' || e.order?.k === 'repair') && e.phase === 1 && isWorker(e.type)) sp.weapon.x = Math.sin(now / 45) * sp.recoil;
      }
      if (sp.flash) sp.flash.visible = now - v.fireT < 70;
      if (sp.wake) sp.wake.alpha = v.legBlend;
      if (sp.rotor) sp.rotor.rotation = now / 28;
      // Aircraft bob a little as they hover.
      if (sp.air) sp.body.y = Math.sin(now / 420 + e.id) * 1.6;
      // Brief flash when hit.
      sp.body.alpha = state.tick - e.lastHit <= 1 && now % 120 < 60 ? 0.55 : 1;
    } else if (e.kind === 'building') {
      if (v.built !== e.built) {
        v.built = e.built;
        drawBuilding(v.body, e.type, color, e.w * TILE_PX, e.h * TILE_PX, e.built);
      }
      v.body.alpha = e.built ? 1 : 0.55 + 0.45 * (e.progress / BUILDINGS[e.type as BuildingType].time);
      if (v.extra) {
        v.extra.visible = e.built;
        const t = e.target ? state.entities.get(e.target) : undefined;
        if (t && !t.dead) v.facing = Math.atan2(t.y - e.y, t.x - e.x);
        v.extra.rotation = v.facing;
      }
    } else {
      const f = 0.55 + 0.45 * Math.sqrt(e.amount / Math.max(1, e.maxAmount));
      v.body.scale.set(f);
    }
  }

  private colorOf(owner: number): number {
    return owner >= 0 ? (this.colors[owner] ?? 0xffffff) : 0xffffff;
  }

  private drawSelection(state: GameState, e: Entity, x: number, y: number, a: number): void {
    const myTeam = state.players[this.player]?.team;
    const color = e.owner === this.player ? 0x4dff88 : e.owner < 0 ? 0xffe066
      : state.players[e.owner]?.team === myTeam ? 0x7fd4ff : 0xff5050;
    if (e.kind === 'unit') {
      this.ground.ellipse(x, y + 2, px(e.r) + 4, px(e.r) * 0.8 + 3).stroke({ width: 1.6, color, alpha: a });
    } else {
      const w = e.w * TILE_PX;
      const h = e.h * TILE_PX;
      this.ground.roundRect(x - w / 2 - 1, y - h / 2 - 1, w + 2, h + 2, 6).stroke({ width: 1.6, color, alpha: a });
    }
  }

  private drawBars(e: Entity, x: number, y: number): void {
    const w = e.kind === 'unit' ? Math.max(20, px(e.r) * 2.4) : e.w * TILE_PX * 0.8;
    const top = e.kind === 'unit' ? y - px(e.r) - 9 : y - (e.h * TILE_PX) / 2 - 8;
    const f = Math.max(0, e.hp / e.maxHp);
    const col = f > 0.6 ? 0x4dd96b : f > 0.3 ? 0xf0c040 : 0xf05040;
    this.bars.rect(x - w / 2 - 1, top - 1, w + 2, 6).fill({ color: 0x000000, alpha: 0.75 });
    this.bars.rect(x - w / 2, top, w * f, 4).fill(col);
    if (e.maxShield > 0) {
      const sf = Math.max(0, e.shield / e.maxShield);
      this.bars.rect(x - w / 2 - 1, top - 5, w + 2, 5).fill({ color: 0x000000, alpha: 0.75 });
      this.bars.rect(x - w / 2, top - 4, w * sf, 3).fill(0x7fe8ff);
    }
    if (e.kind === 'building' && !e.built && e.owner === this.player) {
      const p = e.progress / BUILDINGS[e.type as BuildingType].time;
      this.bars.rect(x - w / 2 - 1, top + 6, w + 2, 5).fill({ color: 0x000000, alpha: 0.75 });
      this.bars.rect(x - w / 2, top + 7, w * p, 3).fill(0x5ab4ff);
    }
  }

  private updateFog(state: GameState): void {
    if (!this.fogImg || !this.fogCanvas || !this.fogTex) return;
    const f = state.fog[this.player]!;
    const d = this.fogImg.data;
    for (let i = 0; i < f.visible.length; i++) {
      d[i * 4 + 3] = f.visible[i] ? 0 : f.explored[i] ? 140 : 250;
    }
    this.fogSmall!.getContext('2d')!.putImageData(this.fogImg, 0, 0);
    const ctx = this.fogCanvas.getContext('2d')!;
    ctx.clearRect(0, 0, this.fogCanvas.width, this.fogCanvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.filter = `blur(${FOG_RES * 0.6}px)`;
    ctx.drawImage(this.fogSmall!, 0, 0, this.fogCanvas.width, this.fogCanvas.height);
    ctx.filter = 'none';
    this.fogTex.source.update();
  }

  private drawEffects(now: number): void {
    const dg = this.decals;
    dg.clear();
    this.scorches = this.scorches.filter((sc) => now - sc.t0 < 12000);
    for (const sc of this.scorches) {
      const a = 0.35 * Math.min(1, (12000 - (now - sc.t0)) / 3000);
      dg.ellipse(sc.x, sc.y + 1, sc.r, sc.r * 0.75).fill({ color: 0x14100c, alpha: a });
      dg.ellipse(sc.x - sc.r * 0.3, sc.y - sc.r * 0.2, sc.r * 0.35, sc.r * 0.25).fill({ color: 0x14100c, alpha: a * 0.8 });
    }
    const g = this.fx;
    g.clear();
    this.effects = this.effects.filter((f) => now - f.t0 < f.dur);
    for (const f of this.effects) {
      const t = Math.max(0, (now - f.t0) / f.dur);
      switch (f.k) {
        case 'bullet':
          g.moveTo(f.x1, f.y1).lineTo(f.x2, f.y2).stroke({ width: 1.5, color: f.color, alpha: 1 - t });
          g.circle(f.x2, f.y2, 2.5).fill({ color: 0xffffff, alpha: 1 - t });
          break;
        case 'beam':
          g.moveTo(f.x1, f.y1).lineTo(f.x2, f.y2).stroke({ width: 3, color: f.color, alpha: (1 - t) * 0.9 });
          g.moveTo(f.x1, f.y1).lineTo(f.x2, f.y2).stroke({ width: 1, color: 0xffffff, alpha: 1 - t });
          break;
        case 'melee':
          g.circle(f.x2 + (f.x1 - f.x2) * 0.3, f.y2 + (f.y1 - f.y2) * 0.3, 3 + 6 * t).stroke({ width: 2, color: 0xffd080, alpha: 1 - t });
          break;
        case 'flame': {
          // A tongue of fire from the nozzle to the target, then a burst of embers.
          for (let i = 0; i < 5; i++) {
            const k = (i + 1) / 5;
            const wob = Math.sin(now / 40 + i * 1.7) * 4 * k;
            g.circle(f.x1 + (f.x2 - f.x1) * k - wob * 0.3, f.y1 + (f.y2 - f.y1) * k + wob, 3 + 6 * k).fill({ color: i < 2 ? 0xffe08a : f.color, alpha: (1 - t) * 0.7 });
          }
          g.circle(f.x2, f.y2, 8 + 14 * t).fill({ color: 0xff5a1a, alpha: 0.35 * (1 - t) });
          break;
        }
        case 'shell': {
          const travel = Math.min(1, t / 0.55);
          if (t < 0.55) {
            const arc = Math.sin(travel * Math.PI) * 30;
            g.circle(f.x1 + (f.x2 - f.x1) * travel, f.y1 + (f.y2 - f.y1) * travel - arc, 3.5).fill(f.color);
          } else {
            const k = (t - 0.55) / 0.45;
            g.circle(f.x2, f.y2, 8 + 22 * k).fill({ color: 0xffb050, alpha: 0.5 * (1 - k) });
            g.circle(f.x2, f.y2, 6 + 18 * k).stroke({ width: 2, color: 0xffe0a0, alpha: 1 - k });
          }
          break;
        }
        case 'death':
          g.circle(f.x1, f.y1, f.size + 14 * t).stroke({ width: 2, color: f.color, alpha: 1 - t });
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2 + f.x1;
            g.circle(f.x1 + Math.cos(a) * 20 * t, f.y1 + Math.sin(a) * 20 * t, 2).fill({ color: shade(f.color, 0.8), alpha: 1 - t });
          }
          break;
        case 'bigdeath':
          g.circle(f.x1, f.y1, f.size * 0.4 + f.size * 0.8 * t).fill({ color: 0xffa040, alpha: 0.45 * (1 - t) });
          g.circle(f.x1, f.y1, f.size * 0.3 + f.size * t).stroke({ width: 3, color: 0xffe0b0, alpha: 1 - t });
          break;
        case 'marker':
          g.circle(f.x1, f.y1, f.size * (1 - t * 0.7)).stroke({ width: 2, color: f.color, alpha: 1 - t });
          break;
      }
    }
  }

  private drawOverlay(state: GameState, view: ViewState): void {
    const g = this.overlay;
    g.clear();
    // Rally points of selected own buildings
    for (const id of view.selection) {
      const e = state.entities.get(id);
      if (!e || e.dead || e.kind !== 'building' || e.owner !== this.player || !e.hasRally) continue;
      const x0 = px(e.x), y0 = px(e.y), x1 = px(e.rallyX), y1 = px(e.rallyY);
      const len = Math.hypot(x1 - x0, y1 - y0);
      for (let d = 0; d < len; d += 12) {
        const a = d / len;
        const b = Math.min(1, (d + 6) / len);
        g.moveTo(x0 + (x1 - x0) * a, y0 + (y1 - y0) * a).lineTo(x0 + (x1 - x0) * b, y0 + (y1 - y0) * b);
      }
      g.stroke({ width: 1.5, color: 0x4dff88, alpha: 0.7 });
      g.moveTo(x1, y1).lineTo(x1, y1 - 16).stroke({ width: 2, color: 0xdddddd });
      g.poly([x1, y1 - 16, x1 + 10, y1 - 12, x1, y1 - 8], true).fill(0x4dff88);
    }
    // Building placement ghost
    const p = view.placement;
    if (p) {
      const def = BUILDINGS[p.b];
      const col = p.ok ? 0x4dff88 : 0xff4040;
      for (let y = 0; y < def.h; y++) {
        for (let x = 0; x < def.w; x++) {
          g.rect((p.tx + x) * TILE_PX + 1, (p.ty + y) * TILE_PX + 1, TILE_PX - 2, TILE_PX - 2).fill({ color: col, alpha: 0.28 });
        }
      }
      g.rect(p.tx * TILE_PX, p.ty * TILE_PX, def.w * TILE_PX, def.h * TILE_PX).stroke({ width: 2, color: col, alpha: 0.9 });
      if (def.range > 0) {
        g.circle((p.tx + def.w / 2) * TILE_PX, (p.ty + def.h / 2) * TILE_PX, px(def.range) + def.w * TILE_PX / 2)
          .stroke({ width: 1, color: col, alpha: 0.5 });
      }
      // Synod: show the power fields of finished Conduits (and of the one being placed).
      if (def.needsPower || def.power > 0) {
        for (const e of state.entities.values()) {
          if (e.dead || e.owner !== this.player || !e.built || e.kind !== 'building') continue;
          const r = BUILDINGS[e.type as BuildingType].power;
          if (r > 0) g.circle(px(e.x), px(e.y), px(r)).fill({ color: 0x7fe8ff, alpha: 0.07 }).stroke({ width: 1.5, color: 0x7fe8ff, alpha: 0.5 });
        }
        if (def.power > 0) g.circle((p.tx + def.w / 2) * TILE_PX, (p.ty + def.h / 2) * TILE_PX, px(def.power)).stroke({ width: 1.5, color: 0x7fe8ff, alpha: 0.35 });
      }
    }
  }

  private drawScreen(view: ViewState, now: number): void {
    const g = this.screen;
    g.clear();
    const pr = view.press;
    if (pr) {
      // Holding a finger down: a ring fills up, then box selection starts.
      const t = (now - pr.t0) / pr.dur;
      if (t > 0.25) {
        const k = Math.min(1, (t - 0.25) / 0.75);
        g.circle(pr.x, pr.y, 30).stroke({ width: 3, color: 0xffffff, alpha: 0.15 });
        g.arc(pr.x, pr.y, 30, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2).stroke({ width: 3, color: 0x4dff88, alpha: 0.9 });
      }
    }
    const b = view.box;
    if (!b) return;
    const x = Math.min(b.x0, b.x1);
    const y = Math.min(b.y0, b.y1);
    const w = Math.abs(b.x1 - b.x0);
    const h = Math.abs(b.y1 - b.y0);
    if (w < 3 && h < 3) return;
    g.rect(x, y, w, h).fill({ color: 0x4dff88, alpha: 0.08 }).stroke({ width: 1, color: 0x4dff88, alpha: 0.9 });
  }
}
