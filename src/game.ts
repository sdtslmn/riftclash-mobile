import { SUB, TICK_MS, TILE_PX } from './config';
import { advance } from './loop';
import { Match, type MatchConfig } from './match';
import type { MatchLink } from './net/session';
import { Camera } from './render/camera';
import type { Renderer } from './render/renderer';
import { PLAYER_COLORS, PLAYER_CSS } from './render/shapes';
import type { GameEvent, GameState } from './sim/types';
import { entityVisibleTo } from './sim/world';
import { newViewState, type ViewState } from './view';

export interface GameListener {
  onEvents(game: Game, events: readonly GameEvent[]): void;
  /** The match is decided. */
  onEnd(game: Game): void;
  /** The local player has no structures left but the match goes on. */
  onEliminated(game: Game): void;
  onNotice(text: string, kind: 'info' | 'alert'): void;
  onChat(name: string, color: number, text: string): void;
  /** Lost the connection to the host. */
  onClosed(reason: string): void;
}

/** One match on screen: the shared Match core plus camera, view state and rendering. */
export class Game {
  readonly match: Match;
  readonly state: GameState;
  readonly view: ViewState;
  readonly camera: Camera;
  readonly config: MatchConfig;
  readonly local: number;
  /** Player colours as numbers (renderer) and CSS strings (HUD). */
  readonly colors: number[];
  readonly css: string[];
  paused = false;
  ended = false;
  spectating = false;
  /** Humans whose input we are waiting for, and since when (ms). */
  waiting: number[] = [];
  waitingSince = 0;
  private acc = 0;
  private eliminatedShown = false;
  /** State hashes by tick, for desync checks and automated tests. */
  readonly hashes = new Map<number, number>();
  simMs = 0;
  fps = 60;
  lastAlert: { x: number; y: number } | null = null;
  /** performance.now() of the last alert, for the HUD's alert button. */
  lastAlertAt = 0;

  constructor(config: MatchConfig, local: number, private renderer: Renderer, private listener: GameListener, readonly link: MatchLink | null = null) {
    this.config = config;
    this.local = local;
    this.match = new Match(config, local);
    this.state = this.match.state;
    this.colors = config.players.map((p) => PLAYER_COLORS[p.color % PLAYER_COLORS.length]!);
    this.css = config.players.map((p) => PLAYER_CSS[p.color % PLAYER_CSS.length]!);
    this.view = newViewState(local);
    this.camera = new Camera(this.state.map.w * TILE_PX, this.state.map.h * TILE_PX);
    renderer.setup(this.state, local, this.colors);
    this.match.onHash = (t, h) => {
      this.hashes.set(t, h);
      if (this.hashes.size > 200) this.hashes.delete(this.hashes.keys().next().value!);
      link?.sendHash(t, h);
    };
    if (link) {
      this.match.send = (t, cmds) => link.sendCmds(t, cmds);
      link.onCmds = (t, p, cmds) => this.match.receive(t, p, cmds);
      link.onDrop = (p, from) => this.match.drop(p, from);
      link.onChat = (n, c, t) => listener.onChat(n, c, t);
      link.onNotice = (t, k) => listener.onNotice(t, k);
      link.onClosed = (r) => {
        this.ended = true;
        listener.onClosed(r);
      };
    }
    const me = this.state.players[local]!;
    this.camera.viewW = renderer.canvas.clientWidth || window.innerWidth;
    this.camera.viewH = renderer.canvas.clientHeight || window.innerHeight;
    this.camera.centerOn((me.startX / SUB) * TILE_PX, (me.startY / SUB) * TILE_PX + 2 * TILE_PX);
  }

  get online(): boolean {
    return this.config.online;
  }

  get alive(): boolean {
    return this.state.players[this.local]?.alive ?? false;
  }

  nameOf(p: number): string {
    return this.config.players[p]?.name ?? `Player ${p + 1}`;
  }

  issue(cmd: Parameters<Match['issue']>[0]): void {
    if (!this.paused && !this.ended && this.alive) this.match.issue(cmd);
  }

  /** Run n ticks immediately (single player debug and automated testing). */
  fastForward(n: number): void {
    if (this.online) return;
    for (let i = 0; i < n && !this.ended; i++) if (!this.tick(performance.now())) break;
  }

  private tick(now: number): boolean {
    const t0 = performance.now();
    if (!this.match.tryTick()) return false;
    this.simMs = this.simMs * 0.9 + (performance.now() - t0) * 0.1;
    const events = this.state.events;
    for (const ev of events) {
      if (ev.k === 'alert' && ev.player === this.local) {
        this.lastAlert = { x: ev.x, y: ev.y };
        this.lastAlertAt = performance.now();
      }
    }
    this.renderer.onEvents(this.state, events, now);
    this.listener.onEvents(this, events);
    if (this.state.winner !== -1) {
      this.ended = true;
      this.listener.onEnd(this);
    } else if (!this.alive && !this.eliminatedShown) {
      this.eliminatedShown = true;
      this.listener.onEliminated(this);
    }
    return true;
  }

  /**
   * Advance by real time and draw. `maxTicks` caps catch-up per call; `draw` is false
   * when the tab is hidden and an online match keeps running on a timer.
   */
  frame(dtMs: number, now: number, maxTicks = 8, draw = true): void {
    if (draw) this.fps = this.fps * 0.95 + (1000 / Math.max(1, dtMs)) * 0.05;
    if (!this.paused && !this.ended) {
      const r = advance(this.acc, dtMs * this.config.speed, TICK_MS, maxTicks);
      this.acc = r.acc;
      let ran = 0;
      let stalled = false;
      for (; ran < r.ticks && !this.ended; ran++) {
        if (!this.tick(now)) {
          stalled = true;
          break;
        }
      }
      if (stalled) {
        // Keep the unplayed time (bounded) so we catch up once input arrives.
        this.acc = Math.min(this.acc + (r.ticks - ran) * TICK_MS, TICK_MS * Math.max(12, maxTicks));
        if (!this.waiting.length) this.waitingSince = now;
        this.waiting = this.match.waitingFor();
      } else if (r.ticks > 0) {
        this.waiting = [];
      }
    }
    if (!draw) return;
    this.pruneSelection();
    const alpha = this.paused || this.ended || this.waiting.length ? 1 : Math.min(1, this.acc / TICK_MS);
    this.renderer.render(this.state, alpha, this.camera, this.view, now);
  }

  leave(): void {
    this.ended = true;
    this.link?.leave();
  }

  private pruneSelection(): void {
    const v = this.view;
    if (!v.selection.length) return;
    const keep = v.selection.filter((id) => {
      const e = this.state.entities.get(id);
      return !!e && !e.dead && (e.owner === v.player || this.spectating || entityVisibleTo(this.state, v.player, e));
    });
    if (keep.length !== v.selection.length) v.selection = keep;
  }
}
