import { describe, expect, it } from 'vitest';
import { Lockstep, Match, type MatchConfig } from '../src/match';
import { Rng } from '../src/sim/rng';
import type { Command } from '../src/sim/types';

describe('Lockstep buffer', () => {
  it('runs single player with no delay', () => {
    const l = new Lockstep(0, [0], 0);
    expect(l.schedule(0, [])).toBe(0);
    expect(l.ready(0)).toBe(true);
  });

  it('waits for every human and prefills the delay window', () => {
    const l = new Lockstep(0, [0, 1], 3);
    expect(l.ready(0) && l.ready(2)).toBe(true);
    l.schedule(0, []);
    expect(l.ready(3)).toBe(false);
    expect(l.missing(3)).toEqual([1]);
    l.receive(3, 1, []);
    expect(l.ready(3)).toBe(true);
  });

  it('stamps the sender on received commands', () => {
    const l = new Lockstep(0, [0, 1], 1);
    l.schedule(0, []);
    l.receive(1, 1, [{ t: 'stop', player: 0, ids: [5] }]);
    expect(l.take(1)).toEqual([{ t: 'stop', player: 1, ids: [5] }]);
  });

  it('stops requiring input from a dropped player', () => {
    const l = new Lockstep(0, [0, 1], 1);
    l.schedule(0, []);
    l.drop(1, 1);
    expect(l.ready(1)).toBe(true);
  });
});

interface Msg {
  at: number;
  to: number;
  tick: number;
  player: number;
  cmds: Command[];
  drop?: boolean;
}

/** Star network: peer 0 is the host and relays everything. Random latency, FIFO per link. */
function simulate(opts: { seed: number; dropPlayer?: number; dropAt?: number; ticks: number }) {
  const config: MatchConfig = {
    seed: 99,
    map: 'frontier',
    mode: 'classic',
    speed: 1,
    online: true,
    delay: 4,
    players: [
      { kind: 'human', name: 'host', team: 0, difficulty: 'normal', faction: 'directorate', color: 0 },
      { kind: 'human', name: 'a', team: 1, difficulty: 'normal', faction: 'directorate', color: 1 },
      { kind: 'human', name: 'b', team: 2, difficulty: 'normal', faction: 'directorate', color: 2 },
      { kind: 'bot', name: 'bot', team: 3, difficulty: 'normal', faction: 'directorate', color: 3 },
    ],
  };
  const rng = new Rng(opts.seed);
  const peers = [0, 1, 2].map((p) => new Match(config, p));
  const hashes = peers.map(() => new Map<number, number>());
  peers.forEach((m, i) => (m.onHash = (t, h) => hashes[i]!.set(t, h)));
  const queue: Msg[] = [];
  const lastAt = new Map<string, number>();
  const lastFromClient = new Map<number, number>();
  const alive = [true, true, true];
  let now = 0;
  const post = (from: number, to: number, m: Omit<Msg, 'at' | 'to'>): void => {
    if (!alive[to]) return;
    const key = `${from}>${to}`;
    const at = Math.max(lastAt.get(key) ?? 0, now + 1 + rng.int(6));
    lastAt.set(key, at);
    queue.push({ ...m, at, to });
  };
  peers.forEach((m, i) => {
    m.send = (tick, cmds) => {
      if (i === 0) [1, 2].forEach((to) => post(0, to, { tick, player: 0, cmds }));
      else post(i, 0, { tick, player: i, cmds });
    };
  });
  let stalls = 0;
  while (peers.some((m, i) => alive[i] && m.state.tick < opts.ticks)) {
    now++;
    if (now > opts.ticks * 20) throw new Error('simulation stuck');
    // Deliver due messages.
    const due = queue.filter((q) => q.at <= now).sort((a, b) => a.at - b.at);
    for (const msg of due) queue.splice(queue.indexOf(msg), 1);
    for (const msg of due) {
      const m = peers[msg.to]!;
      if (msg.drop) {
        m.drop(msg.player, msg.tick);
        continue;
      }
      m.receive(msg.tick, msg.player, msg.cmds);
      if (msg.to === 0) {
        lastFromClient.set(msg.player, Math.max(lastFromClient.get(msg.player) ?? 0, msg.tick));
        [1, 2].filter((p) => p !== msg.player).forEach((to) => post(0, to, msg));
      }
    }
    // Disconnect: the host announces a bot takeover from the first tick it has no input for.
    if (opts.dropPlayer !== undefined && alive[opts.dropPlayer] && peers[opts.dropPlayer]!.state.tick >= opts.dropAt!) {
      alive[opts.dropPlayer] = false;
      for (let k = queue.length - 1; k >= 0; k--) if (queue[k]!.to === opts.dropPlayer) queue.splice(k, 1);
      // Messages from the dropped peer that are still in flight are lost too.
      for (let k = queue.length - 1; k >= 0; k--) if (queue[k]!.to === 0 && queue[k]!.player === opts.dropPlayer) queue.splice(k, 1);
      const from = (lastFromClient.get(opts.dropPlayer) ?? 3) + 1;
      expect(peers[0]!.state.tick).toBeLessThanOrEqual(from);
      peers[0]!.drop(opts.dropPlayer, from);
      [1, 2].filter((p) => alive[p]).forEach((to) => post(0, to, { tick: from, player: opts.dropPlayer!, cmds: [], drop: true }));
    }
    // Each peer runs 0 to 2 ticks this step and sometimes issues orders.
    peers.forEach((m, i) => {
      if (!alive[i]) return;
      if (rng.int(8) === 0) {
        const mine = [...m.state.entities.values()].filter((e) => e.owner === i && e.kind === 'unit');
        if (mine.length) {
          m.issue({ t: 'move', player: i, ids: mine.slice(0, 3).map((e) => e.id), x: 20 * 256 + rng.int(60 * 256), y: 20 * 256 + rng.int(60 * 256) });
        }
      }
      const n = rng.int(3);
      for (let k = 0; k < n && m.state.tick < opts.ticks; k++) if (!m.tryTick()) stalls++;
    });
  }
  return { peers, hashes, stalls, alive };
}

describe('Match over a simulated network', () => {
  it('keeps three human peers and a bot in perfect sync', () => {
    const r = simulate({ seed: 5, ticks: 1500 });
    expect(r.hashes[0]!.size).toBeGreaterThan(10);
    for (const [t, h] of r.hashes[0]!) {
      expect(r.hashes[1]!.get(t)).toBe(h);
      expect(r.hashes[2]!.get(t)).toBe(h);
    }
    expect(r.stalls).toBeGreaterThan(0);
  });

  it('stays in sync after a player disconnects and a bot takes over', () => {
    const r = simulate({ seed: 6, ticks: 1600, dropPlayer: 2, dropAt: 500 });
    expect(r.peers[0]!.isBot(2)).toBe(true);
    expect(r.peers[1]!.isBot(2)).toBe(true);
    for (const [t, h] of r.hashes[0]!) expect(r.hashes[1]!.get(t)).toBe(h);
    expect(r.peers[0]!.state.tick).toBe(1600);
  });
});
