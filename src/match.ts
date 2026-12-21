import { AIController, type Difficulty } from './ai/ai';
import { hashState } from './sim/hash';
import { step } from './sim/step';
import type { Command, FactionId, GameMode, GameState, MapType } from './sim/types';
import { createGame } from './sim/world';

export interface PlayerSlot {
  kind: 'human' | 'bot';
  name: string;
  team: number;
  difficulty: Difficulty;
  faction: FactionId;
  /** Colour index (the lobby slot the player came from). */
  color: number;
  /** PeerJS id of a human player in an online match. */
  peerId?: string;
}

export interface MatchConfig {
  seed: number;
  speed: number;
  mode: GameMode;
  map: MapType;
  players: PlayerSlot[];
  online: boolean;
  /** Input delay in ticks. 0 for single player. */
  delay: number;
}

/** Ticks between state hashes exchanged to detect desyncs. */
export const HASH_EVERY = 100;

/**
 * Deterministic lockstep command buffer. A tick may run only once every human
 * player's command batch for it has arrived (an empty batch counts). Local
 * commands are scheduled `delay` ticks ahead to hide network latency.
 */
export class Lockstep {
  private buf = new Map<number, Map<number, Command[]>>();
  private humans: number[];
  private droppedAt = new Map<number, number>();
  private scheduledUpTo = -1;

  constructor(readonly local: number, humans: number[], readonly delay: number) {
    this.humans = [...humans].sort((a, b) => a - b);
    for (let t = 0; t < delay; t++) for (const h of this.humans) this.put(t, h, []);
  }

  private put(t: number, p: number, cmds: Command[]): void {
    let m = this.buf.get(t);
    if (!m) this.buf.set(t, (m = new Map()));
    if (!m.has(p)) m.set(p, cmds.map((c) => ({ ...c, player: p }) as Command));
  }

  /** Schedule local commands while about to run tick t. Returns the target tick, or -1 if t was already scheduled. */
  schedule(t: number, cmds: Command[]): number {
    const target = t + this.delay;
    if (target <= this.scheduledUpTo) return -1;
    this.scheduledUpTo = target;
    this.put(target, this.local, cmds);
    return target;
  }

  receive(t: number, p: number, cmds: Command[]): void {
    if (p === this.local || !this.humans.includes(p) || !this.required(t, p)) return;
    this.put(t, p, cmds);
  }

  private required(t: number, p: number): boolean {
    const d = this.droppedAt.get(p);
    return d === undefined || t < d;
  }

  missing(t: number): number[] {
    const m = this.buf.get(t);
    return this.humans.filter((h) => this.required(t, h) && !m?.has(h));
  }

  ready(t: number): boolean {
    return this.missing(t).length === 0;
  }

  take(t: number): Command[] {
    const m = this.buf.get(t);
    this.buf.delete(t);
    const out: Command[] = [];
    if (m) for (const h of this.humans) out.push(...(m.get(h) ?? []));
    return out;
  }

  /** A player left: their input is no longer required from fromTick on. */
  drop(p: number, fromTick: number): void {
    if (this.droppedAt.has(p)) return;
    this.droppedAt.set(p, fromTick);
    for (const [t, m] of this.buf) if (t >= fromTick) m.delete(p);
  }

  isDropped(p: number): boolean {
    return this.droppedAt.has(p);
  }
}

/** Headless match: simulation, lockstep input and bots. Used by the game and by tests. */
export class Match {
  readonly state: GameState;
  readonly lockstep: Lockstep;
  private bots = new Map<number, AIController>();
  private takeovers: { player: number; tick: number }[] = [];
  private scheduledFor = -1;
  private pending: Command[] = [];
  /** Called with local commands to send to other peers. */
  send: (tick: number, cmds: Command[]) => void = () => {};
  /** Called every HASH_EVERY ticks with the state hash. */
  onHash: (tick: number, hash: number) => void = () => {};

  constructor(readonly config: MatchConfig, readonly local: number) {
    this.state = createGame({
      seed: config.seed, map: config.map, mode: config.mode,
      teams: config.players.map((p) => p.team), factions: config.players.map((p) => p.faction),
    });
    const humans: number[] = [];
    config.players.forEach((p, i) => {
      if (p.kind === 'bot') this.bots.set(i, new AIController(i, p.difficulty, config.seed));
      else humans.push(i);
    });
    this.lockstep = new Lockstep(local, humans, config.delay);
  }

  issue(cmd: Command): void {
    this.pending.push({ ...cmd, player: this.local } as Command);
  }

  /** Run the next tick if every player's input for it is here. Returns false while waiting. */
  tryTick(): boolean {
    const s = this.state;
    if (s.winner !== -1) return false;
    const t = s.tick;
    if (this.scheduledFor !== t) {
      const target = this.lockstep.schedule(t, this.pending);
      if (target >= 0 && this.config.delay > 0) this.send(target, this.pending);
      this.pending = [];
      this.scheduledFor = t;
    }
    if (!this.lockstep.ready(t)) return false;
    for (const to of this.takeovers) {
      if (to.tick === t && !this.bots.has(to.player)) this.bots.set(to.player, new AIController(to.player, 'normal', this.config.seed));
    }
    const cmds = this.lockstep.take(t);
    const botIds = [...this.bots.keys()].sort((a, b) => a - b);
    for (const p of botIds) cmds.push(...this.bots.get(p)!.update(s));
    step(s, cmds);
    if (s.tick % HASH_EVERY === 0) this.onHash(s.tick, hashState(s));
    return true;
  }

  receive(tick: number, player: number, cmds: Command[]): void {
    this.lockstep.receive(tick, player, cmds);
  }

  /** A human left. From fromTick a bot takes over their side. */
  drop(player: number, fromTick: number): void {
    if (this.lockstep.isDropped(player)) return;
    this.lockstep.drop(player, fromTick);
    this.takeovers.push({ player, tick: fromTick });
  }

  isBot(player: number): boolean {
    return this.bots.has(player);
  }

  /** Humans whose input for the current tick has not arrived. */
  waitingFor(): number[] {
    return this.lockstep.missing(this.state.tick);
  }
}
