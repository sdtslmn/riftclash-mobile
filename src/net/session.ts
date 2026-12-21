import { Peer, type DataConnection, type PeerJSOption } from 'peerjs';
import type { Difficulty } from '../ai/ai';
import { VERSION } from '../config';
import type { MatchConfig } from '../match';
import { FACTION_IDS } from '../sim/defs';
import { MAP_IDS } from '../sim/map';
import { Rng } from '../sim/rng';
import type { Command, FactionId, GameMode, MapType } from '../sim/types';

export type FactionPick = FactionId | 'random';
export type MapPick = MapType | 'random';

export interface LobbySlot {
  kind: 'human' | 'bot' | 'open' | 'closed';
  name: string;
  team: number;
  difficulty: Difficulty;
  faction: FactionPick;
  peerId: string;
}

export interface LobbyState {
  seed: number;
  speed: number;
  mode: GameMode;
  map: MapPick;
  slots: LobbySlot[];
}

export function emptySlot(kind: LobbySlot['kind'], team: number, name = ''): LobbySlot {
  return { kind, name, team, difficulty: 'normal', faction: 'random', peerId: '' };
}

export type NetMsg =
  | { type: 'hello'; name: string; version: string }
  | { type: 'reject'; reason: string }
  | { type: 'lobby'; lobby: LobbyState }
  | { type: 'start'; config: MatchConfig }
  | { type: 'cmds'; tick: number; player: number; cmds: Command[] }
  | { type: 'hash'; tick: number; player: number; hash: number }
  | { type: 'drop'; player: number; fromTick: number }
  | { type: 'chat'; name: string; color: number; text: string }
  /** A guest picks their own faction in the lobby. */
  | { type: 'faction'; faction: FactionPick }
  | { type: 'desync'; tick: number }
  | { type: 'kick' }
  | { type: 'ping' };

// Mobile rooms use their own prefix: the mobile rules differ from the web game, so the two never share a room.
const PREFIX = 'riftclash-mobile-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const ONLINE_DELAY = 4;
/** Silence after which a peer counts as gone (ms). In a match everyone sends input 20 times a second. */
const TIMEOUT_GAME = 5000;
const TIMEOUT_LOBBY = 12000;
const PING_EVERY = 2000;

export function newRoomCode(): string {
  let s = '';
  for (let i = 0; i < 5; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

export function normalizeCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
}

/**
 * PeerJS connection options. By default the free public PeerJS cloud server is used
 * for signaling only; game traffic goes peer to peer. `?peer=host:port` points at
 * your own PeerJS server instead (used for local testing).
 */
export function peerOptions(): Partial<PeerJSOption> {
  const opt: Partial<PeerJSOption> = { debug: 0 };
  try {
    const p = new URLSearchParams(location.search).get('peer');
    if (p) {
      const [hostPort, ...rest] = p.split('/');
      const [host, port] = hostPort!.split(':');
      const local = host === 'localhost' || host === '127.0.0.1';
      opt.host = host;
      opt.port = port ? Number(port) : local ? 9000 : 443;
      opt.path = '/' + rest.join('/');
      opt.secure = !local;
    }
  } catch {
    /* no location in tests */
  }
  return opt;
}

export function webrtcSupported(): boolean {
  return typeof RTCPeerConnection !== 'undefined';
}

function friendlyError(err: unknown): string {
  const type = (err as { type?: string })?.type ?? '';
  switch (type) {
    case 'peer-unavailable':
      return 'No game with that code. Check the code and try again.';
    case 'browser-incompatible':
      return 'This browser cannot do peer-to-peer connections.';
    case 'network':
    case 'server-error':
    case 'socket-error':
    case 'socket-closed':
      return 'Could not reach the matchmaking server. Online play needs the GitHub Pages or local version of the game.';
    case 'unavailable-id':
      return 'That room code is taken.';
    default:
      return `Connection problem${type ? ` (${type})` : ''}.`;
  }
}

/** Build the match config from a lobby. Team numbers are compacted to 0..n-1. */
export function configFromLobby(l: LobbyState, online: boolean): MatchConfig {
  const used = l.slots.map((s, i) => ({ s, i })).filter(({ s }) => s.kind === 'human' || s.kind === 'bot');
  const teamMap = new Map<number, number>();
  for (const { s } of used) if (!teamMap.has(s.team)) teamMap.set(s.team, teamMap.size);
  const cap = (d: string): string => d[0]!.toUpperCase() + d.slice(1);
  // Random picks are settled here, once, so every peer gets the same answer in the start message.
  const rng = new Rng((l.seed * 2654435761) ^ (Date.now() & 0xffff));
  const mode = l.mode ?? 'classic';
  const map = mode === 'naval' ? 'islands' : l.map === 'random' || !l.map || l.map === 'islands' ? MAP_IDS[rng.int(MAP_IDS.length)]! : l.map;
  return {
    seed: l.seed,
    speed: l.speed,
    mode,
    map,
    online,
    delay: online ? ONLINE_DELAY : 0,
    players: used.map(({ s, i }) => ({
      kind: s.kind as 'human' | 'bot',
      name: s.kind === 'bot' ? `Bot (${cap(s.difficulty)})` : s.name || `Player ${i + 1}`,
      team: teamMap.get(s.team)!,
      difficulty: s.difficulty,
      faction: s.faction === 'random' || !s.faction ? FACTION_IDS[rng.int(FACTION_IDS.length)]! : s.faction,
      color: i,
      ...(s.peerId ? { peerId: s.peerId } : {}),
    })),
  };
}

/** Reason the lobby cannot start yet, or null if it can. */
export function lobbyProblem(l: LobbyState): string | null {
  const used = l.slots.filter((s) => s.kind === 'human' || s.kind === 'bot');
  if (used.length < 2) return 'Add at least one more player or bot.';
  if (new Set(used.map((s) => s.team)).size < 2) return 'Everyone is on the same team. Put someone on another team.';
  return null;
}

/** In-game network interface used by the Game. */
export interface MatchLink {
  sendCmds(tick: number, cmds: Command[]): void;
  sendHash(tick: number, hash: number): void;
  sendChat(text: string): void;
  leave(): void;
  onCmds: (tick: number, player: number, cmds: Command[]) => void;
  onDrop: (player: number, fromTick: number) => void;
  onChat: (name: string, color: number, text: string) => void;
  onNotice: (text: string, kind: 'info' | 'alert') => void;
  onClosed: (reason: string) => void;
}

abstract class BaseSession implements MatchLink {
  peer: Peer | null = null;
  id = '';
  local = -1;
  protected config: MatchConfig | null = null;
  protected leaving = false;
  onCmds: MatchLink['onCmds'] = () => {};
  onDrop: MatchLink['onDrop'] = () => {};
  onChat: MatchLink['onChat'] = () => {};
  onNotice: MatchLink['onNotice'] = () => {};
  onClosed: MatchLink['onClosed'] = () => {};
  onLobby: (l: LobbyState) => void = () => {};

  abstract sendCmds(tick: number, cmds: Command[]): void;
  abstract sendHash(tick: number, hash: number): void;
  abstract sendChat(text: string): void;

  protected timer: ReturnType<typeof setInterval> | null = null;

  leave(): void {
    this.leaving = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    try {
      this.peer?.destroy();
    } catch {
      /* already gone */
    }
  }

  protected playerName(p: number): string {
    return this.config?.players[p]?.name ?? `Player ${p + 1}`;
  }
}

export class HostSession extends BaseSession {
  readonly role = 'host';
  code = '';
  lobby: LobbyState;
  private conns = new Map<string, DataConnection>();
  private started = false;
  private playerOf = new Map<string, number>();
  private lastTick = new Map<number, number>();
  private dropped = new Set<number>();
  private myHashes = new Map<number, number>();
  private theirHashes = new Map<number, number[]>();
  private desynced = false;
  private lastSeen = new Map<string, number>();

  constructor(private hostName: string) {
    super();
    this.timer = setInterval(() => this.heartbeat(), 1000);
    this.lobby = {
      seed: Math.floor(Math.random() * 1_000_000),
      speed: 1,
      mode: 'classic',
      map: 'random',
      slots: [emptySlot('human', 0, hostName), emptySlot('open', 1), emptySlot('closed', 2), emptySlot('closed', 3)],
    };
  }

  /** Open a room. Retries with a new code if one is taken. */
  async open(): Promise<string> {
    for (let attempt = 0; attempt < 4; attempt++) {
      this.code = newRoomCode();
      try {
        await this.tryOpen(PREFIX + this.code);
        this.lobby.slots[0]!.peerId = this.id;
        return this.code;
      } catch (err) {
        if ((err as { type?: string })?.type !== 'unavailable-id') throw new Error(friendlyError(err));
      }
    }
    throw new Error('Could not create a room. Try again.');
  }

  private tryOpen(id: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const peer = new Peer(id, peerOptions());
      let opened = false;
      peer.on('open', (pid) => {
        opened = true;
        this.peer = peer;
        this.id = pid;
        resolve();
      });
      peer.on('error', (err) => {
        if (!opened) {
          peer.destroy();
          reject(err);
        } else if (err.type !== 'peer-unavailable') this.onNotice(friendlyError(err), 'alert');
      });
      peer.on('connection', (conn) => this.accept(conn));
    });
  }

  private heartbeat(): void {
    const now = Date.now();
    const limit = this.started ? TIMEOUT_GAME : TIMEOUT_LOBBY;
    for (const [id, conn] of [...this.conns]) {
      if (now - (this.lastSeen.get(id) ?? now) > limit) {
        this.onConnClose(conn);
        try {
          conn.close();
        } catch {
          /* already closed */
        }
      } else this.send(conn, { type: 'ping' });
    }
  }

  private accept(conn: DataConnection): void {
    this.lastSeen.set(conn.peer, Date.now());
    conn.on('data', (d) => {
      this.lastSeen.set(conn.peer, Date.now());
      this.onData(conn, d as NetMsg);
    });
    conn.on('close', () => this.onConnClose(conn));
    conn.on('error', () => this.onConnClose(conn));
  }

  private send(conn: DataConnection, msg: NetMsg): void {
    try {
      if (conn.open) conn.send(msg);
    } catch {
      /* closed */
    }
  }

  private broadcast(msg: NetMsg, except?: string): void {
    for (const [id, c] of this.conns) if (id !== except) this.send(c, msg);
  }

  setLobby(l: LobbyState): void {
    // A kicked or removed human loses their connection.
    for (const [peerId, conn] of this.conns) {
      if (!l.slots.some((s) => s.kind === 'human' && s.peerId === peerId)) {
        this.send(conn, { type: 'kick' });
        this.conns.delete(peerId);
        setTimeout(() => conn.close(), 300);
      }
    }
    this.lobby = l;
    this.broadcast({ type: 'lobby', lobby: l });
    this.onLobby(l);
  }

  private onData(conn: DataConnection, msg: NetMsg): void {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'hello': {
        const reject = (reason: string): void => {
          this.send(conn, { type: 'reject', reason });
          setTimeout(() => conn.close(), 500);
        };
        if (msg.version !== VERSION) return reject(`Version mismatch: host has ${VERSION}, you have ${msg.version}. Reload the page.`);
        if (this.started) return reject('That game has already started.');
        const slot = this.lobby.slots.find((s) => s.kind === 'open');
        if (!slot) return reject('That room is full.');
        slot.kind = 'human';
        slot.faction = 'random';
        slot.name = String(msg.name || 'Player').slice(0, 20);
        slot.peerId = conn.peer;
        this.conns.set(conn.peer, conn);
        this.setLobby({ ...this.lobby });
        this.onChat('', -1, `${slot.name} joined`);
        return;
      }
      case 'cmds': {
        const p = this.playerOf.get(conn.peer);
        if (!this.started || p === undefined || this.dropped.has(p)) return;
        this.lastTick.set(p, Math.max(this.lastTick.get(p) ?? -1, msg.tick));
        this.onCmds(msg.tick, p, msg.cmds);
        this.broadcast({ type: 'cmds', tick: msg.tick, player: p, cmds: msg.cmds }, conn.peer);
        return;
      }
      case 'hash': {
        const p = this.playerOf.get(conn.peer);
        if (p === undefined) return;
        const list = this.theirHashes.get(msg.tick) ?? [];
        list.push(msg.hash);
        this.theirHashes.set(msg.tick, list);
        this.compare(msg.tick);
        return;
      }
      case 'faction': {
        if (this.started) return;
        const slot = this.lobby.slots.find((s) => s.peerId === conn.peer);
        const pick = msg.faction;
        if (!slot || !(pick === 'random' || FACTION_IDS.includes(pick))) return;
        slot.faction = pick;
        this.setLobby({ ...this.lobby });
        return;
      }
      case 'chat': {
        const slotIdx = this.lobby.slots.findIndex((s) => s.peerId === conn.peer);
        const name = this.lobby.slots[slotIdx]?.name ?? 'Player';
        const text = String(msg.text).slice(0, 200);
        this.broadcast({ type: 'chat', name, color: slotIdx, text });
        this.onChat(name, slotIdx, text);
        return;
      }
      default:
        return;
    }
  }

  private onConnClose(conn: DataConnection): void {
    if (!this.conns.has(conn.peer)) return;
    this.conns.delete(conn.peer);
    if (!this.started) {
      const slot = this.lobby.slots.find((s) => s.peerId === conn.peer);
      if (slot) {
        this.onChat('', -1, `${slot.name} left`);
        slot.kind = 'open';
        slot.name = '';
        slot.peerId = '';
        this.setLobby({ ...this.lobby });
      }
      return;
    }
    const p = this.playerOf.get(conn.peer);
    if (p === undefined || this.dropped.has(p)) return;
    this.dropped.add(p);
    const fromTick = (this.lastTick.get(p) ?? this.config!.delay - 1) + 1;
    this.broadcast({ type: 'drop', player: p, fromTick });
    this.onDrop(p, fromTick);
    this.onNotice(`${this.playerName(p)} left the game. A bot takes over.`, 'alert');
  }

  private compare(tick: number): void {
    const mine = this.myHashes.get(tick);
    const theirs = this.theirHashes.get(tick);
    if (mine === undefined || !theirs) return;
    if (!this.desynced && theirs.some((h) => h !== mine)) {
      this.desynced = true;
      this.broadcast({ type: 'desync', tick });
      this.onNotice('Players have gone out of sync. The match may differ between screens.', 'alert');
    }
    // Keep memory bounded.
    for (const t of this.myHashes.keys()) if (t < tick - 2000) this.myHashes.delete(t);
    for (const t of this.theirHashes.keys()) if (t < tick - 2000) this.theirHashes.delete(t);
  }

  /** Start the match for everyone. Returns the config and the host's player index. */
  start(): { config: MatchConfig; local: number } {
    const config = configFromLobby(this.lobby, true);
    this.config = config;
    this.started = true;
    config.players.forEach((pl, i) => {
      if (pl.peerId && pl.peerId !== this.id) this.playerOf.set(pl.peerId, i);
    });
    this.local = config.players.findIndex((pl) => pl.peerId === this.id);
    this.broadcast({ type: 'start', config });
    return { config, local: this.local };
  }

  sendCmds(tick: number, cmds: Command[]): void {
    this.broadcast({ type: 'cmds', tick, player: this.local, cmds });
  }

  sendHash(tick: number, hash: number): void {
    this.myHashes.set(tick, hash);
    this.compare(tick);
  }

  sendChat(text: string): void {
    const t = text.slice(0, 200);
    const color = this.lobby.slots.findIndex((s) => s.peerId === this.id);
    this.broadcast({ type: 'chat', name: this.hostName, color, text: t });
    this.onChat(this.hostName, color, t);
  }
}

export class ClientSession extends BaseSession {
  readonly role = 'client';
  lobby: LobbyState | null = null;
  private conn: DataConnection | null = null;
  private lastSeen = Date.now();
  private started = false;
  onStart: (config: MatchConfig, local: number) => void = () => {};

  private heartbeat(): void {
    if (this.leaving) return;
    const limit = this.started ? TIMEOUT_GAME + 2000 : TIMEOUT_LOBBY;
    if (Date.now() - this.lastSeen > limit) {
      this.leaving = true;
      this.onClosed('Lost connection to the host.');
      this.leave();
      return;
    }
    // Keep pinging during matches too: a stalled peer sends no input but is still here.
    this.send({ type: 'ping' });
  }

  /** Join a room. Resolves once the first lobby state arrives. */
  join(code: string, name: string): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (reason: string): void => {
        if (settled) return;
        settled = true;
        this.leave();
        reject(new Error(reason));
      };
      const timer = setTimeout(() => fail('Timed out reaching that game. Check the code, or try again.'), 15000);
      const peer = new Peer(peerOptions());
      this.peer = peer;
      peer.on('error', (err) => {
        if (!settled) {
          clearTimeout(timer);
          fail(friendlyError(err));
        } else this.onNotice(friendlyError(err), 'alert');
      });
      peer.on('open', (id) => {
        this.id = id;
        const conn = peer.connect(PREFIX + normalizeCode(code), { reliable: true, serialization: 'json' });
        this.conn = conn;
        conn.on('open', () => this.send({ type: 'hello', name, version: VERSION }));
        conn.on('data', (d) => {
          this.lastSeen = Date.now();
          const msg = d as NetMsg;
          if (msg?.type === 'reject') {
            clearTimeout(timer);
            fail(msg.reason);
            return;
          }
          if (msg?.type === 'lobby' && !settled) {
            settled = true;
            clearTimeout(timer);
            this.lobby = msg.lobby;
            this.timer = setInterval(() => this.heartbeat(), PING_EVERY);
            resolve();
          }
          this.onData(msg);
        });
        conn.on('close', () => {
          if (!settled) {
            clearTimeout(timer);
            fail('The host closed the connection.');
          } else if (!this.leaving) this.onClosed('Lost connection to the host.');
        });
      });
    });
  }

  private send(msg: NetMsg): void {
    try {
      if (this.conn?.open) this.conn.send(msg);
    } catch {
      /* closed */
    }
  }

  private onData(msg: NetMsg): void {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'lobby':
        this.lobby = msg.lobby;
        this.onLobby(msg.lobby);
        return;
      case 'start':
        this.started = true;
        this.config = msg.config;
        this.local = msg.config.players.findIndex((p) => p.peerId === this.id);
        this.onStart(msg.config, this.local);
        return;
      case 'cmds':
        this.onCmds(msg.tick, msg.player, msg.cmds);
        return;
      case 'drop':
        this.onDrop(msg.player, msg.fromTick);
        this.onNotice(`${this.playerName(msg.player)} left the game. A bot takes over.`, 'alert');
        return;
      case 'chat':
        this.onChat(msg.name, msg.color, msg.text);
        return;
      case 'desync':
        this.onNotice('Players have gone out of sync. The match may differ between screens.', 'alert');
        return;
      case 'kick':
        this.leaving = true;
        this.onClosed('The host removed you from the room.');
        this.leave();
        return;
      default:
        return;
    }
  }

  sendCmds(tick: number, cmds: Command[]): void {
    this.send({ type: 'cmds', tick, player: this.local, cmds });
  }

  sendHash(tick: number, hash: number): void {
    this.send({ type: 'hash', tick, player: this.local, hash });
  }

  sendChat(text: string): void {
    this.send({ type: 'chat', name: '', color: 0, text: text.slice(0, 200) });
  }

  pickFaction(faction: FactionPick): void {
    this.send({ type: 'faction', faction });
  }
}
