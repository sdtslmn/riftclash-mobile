import { SUB, TILE_PX } from '../config';
import type { Game } from '../game';
import { terrainMiniColors } from '../render/terrain';
import { entityExploredBy, entityVisibleTo } from '../sim/world';

/** 2D-canvas minimap with fog, units, camera frame and alert pings. */
export class Minimap {
  private ctx: CanvasRenderingContext2D;
  private base: HTMLCanvasElement | null = null;
  private fogLayer: HTMLCanvasElement | null = null;
  private fogImg: ImageData | null = null;
  private game: Game | null = null;
  private last = 0;
  private pings: { x: number; y: number; t: number }[] = [];
  private dragging = -1;
  onCenter: (wx: number, wy: number) => void = () => {};
  onCommand: (wx: number, wy: number, shift: boolean) => void = () => {};
  onTarget: (wx: number, wy: number, shift: boolean) => boolean = () => false;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.game) return;
      const [wx, wy] = this.toWorld(e);
      if (e.pointerType === 'mouse' && e.button === 2) {
        this.onCommand(wx, wy, false);
        return;
      }
      // While choosing a target, a tap on the minimap is the target.
      if (this.onTarget(wx, wy, false)) return;
      this.dragging = e.pointerId;
      canvas.setPointerCapture(e.pointerId);
      this.onCenter(wx, wy);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (this.dragging !== e.pointerId || !this.game) return;
      const [wx, wy] = this.toWorld(e);
      this.onCenter(wx, wy);
    });
    const end = (e: PointerEvent): void => {
      if (this.dragging === e.pointerId) this.dragging = -1;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
  }

  private toWorld(e: PointerEvent): [number, number] {
    const g = this.game!;
    const r = this.canvas.getBoundingClientRect();
    const fx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const fy = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    return [fx * g.state.map.w * TILE_PX, fy * g.state.map.h * TILE_PX];
  }

  bind(game: Game): void {
    this.game = game;
    this.pings = [];
    const { map } = game.state;
    const base = document.createElement('canvas');
    base.width = map.w;
    base.height = map.h;
    base.getContext('2d')!.putImageData(terrainMiniColors(map), 0, 0);
    this.base = base;
    this.fogLayer = document.createElement('canvas');
    this.fogLayer.width = map.w;
    this.fogLayer.height = map.h;
    this.fogImg = new ImageData(map.w, map.h);
  }

  ping(x: number, y: number): void {
    this.pings.push({ x, y, t: performance.now() });
  }

  draw(now: number): void {
    const g = this.game;
    if (!g || !this.base) return;
    if (now - this.last < 66) return;
    this.last = now;
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const { map } = g.state;
    const sx = W / map.w;
    const sy = H / map.h;
    const p = g.view.player;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.base, 0, 0, W, H);

    // Fog
    const fog = g.state.fog[p]!;
    if (!g.spectating) {
      const fd = this.fogImg!.data;
      for (let i = 0; i < fog.visible.length; i++) fd[i * 4 + 3] = fog.visible[i] ? 0 : fog.explored[i] ? 128 : 235;
      this.fogLayer!.getContext('2d')!.putImageData(this.fogImg!, 0, 0);
      ctx.drawImage(this.fogLayer!, 0, 0, W, H);
    }

    for (const e of g.state.entities.values()) {
      if (e.dead) continue;
      if (e.kind === 'resource') {
        if (!g.spectating && !entityExploredBy(g.state, p, e)) continue;
        ctx.fillStyle = '#4fe3ff';
        ctx.fillRect(e.tx * sx, e.ty * sy, Math.max(2, sx), Math.max(2, sy));
        continue;
      }
      if (!g.spectating && e.owner !== p && !entityVisibleTo(g.state, p, e)) continue;
      ctx.fillStyle = g.css[e.owner] ?? '#fff';
      if (e.kind === 'building') {
        ctx.fillRect(e.tx * sx, e.ty * sy, e.w * sx, e.h * sy);
        ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.strokeRect(e.tx * sx + 0.5, e.ty * sy + 0.5, e.w * sx - 1, e.h * sy - 1);
      } else {
        const x = (e.x / SUB) * sx;
        const y = (e.y / SUB) * sy;
        const d = Math.max(3, W / 60);
        ctx.fillRect(x - d / 2, y - d / 2, d, d);
      }
    }

    // Alert pings
    this.pings = this.pings.filter((pg) => now - pg.t < 3000);
    for (const pg of this.pings) {
      const t = ((now - pg.t) % 1000) / 1000;
      ctx.strokeStyle = `rgba(255,70,60,${1 - t})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc((pg.x / SUB) * sx, (pg.y / SUB) * sy, 6 + t * 22, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Camera frame
    const cam = g.camera;
    const k = sx / TILE_PX;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.strokeRect(cam.x * k + 0.5, cam.y * k + 0.5, (cam.viewW / cam.zoom) * k, (cam.viewH / cam.zoom) * k);
  }
}
