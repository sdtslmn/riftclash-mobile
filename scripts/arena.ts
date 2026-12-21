// Equal-cost army fights. Usage: npx tsx scripts/arena.ts [budget]
import { SUB } from '../src/config';
import { FACTION_IDS, UNITS } from '../src/sim/defs';
import { FACTION_PLANS } from '../src/ai/ai';
import { step } from '../src/sim/step';
import type { FactionId, GameMode, UnitType } from '../src/sim/types';
import { addBuilding, addUnit, createGame } from '../src/sim/world';

const budget = Number(process.argv[2] ?? 1500);
const upg = Number(process.argv[3] ?? 0);
const defend = process.env.DEFEND === '1';
const mode = (process.env.MODE ?? 'classic') as GameMode;

const pure = process.argv.slice(4) as UnitType[];
function army(f: FactionId, cost: number): UnitType[] {
  const forced = pure.find((t) => UNITS[t].faction === f);
  const mix = forced ? { [forced]: 1 } : FACTION_PLANS[f].mix[mode];
  const out: UnitType[] = [];
  const count: Record<string, number> = {};
  let left = cost;
  for (;;) {
    let best: UnitType | null = null;
    let br = Infinity;
    for (const [t, m] of Object.entries(mix) as [UnitType, number][]) {
      const r = (count[t] ?? 0) / m;
      if (r < br && UNITS[t].cost <= left) { br = r; best = t; }
    }
    if (!best) break;
    out.push(best);
    count[best] = (count[best] ?? 0) + 1;
    left -= UNITS[best].cost;
  }
  return out;
}

function fight(a: FactionId, b: FactionId, seed: number): { win: number; leftA: number; leftB: number } {
  const s = createGame({ seed, factions: [a, b], map: 'plains', mode });
  for (const e of [...s.entities.values()]) if (e.kind !== 'resource') { e.dead = true; }
  for (const id of [...s.entities.keys()]) { const e = s.entities.get(id)!; if (e.dead && e.kind !== 'resource') s.entities.delete(id); }
  for (const p of s.players) for (const k of Object.keys(p.upgrades) as (keyof typeof p.upgrades)[]) p.upgrades[k] = 0;
  if (upg) for (const p of s.players) for (const k of Object.keys(p.upgrades) as (keyof typeof p.upgrades)[]) p.upgrades[k] = Math.min(upg, 1);
  const cy = (s.map.h / 2) * SUB;
  const sides = [a, b].map((f, p) => army(f, budget).map((t, i) => {
    const row = i % 6, col = Math.floor(i / 6);
    const jx = ((seed * 7919 + i * 104729 + p * 31) % 97) - 48;
    const jy = ((seed * 4253 + i * 7727 + p * 17) % 89) - 44;
    const x = (p === 0 ? 30 - col : 66 + col) * SUB + jx * 2;
    return addUnit(s, t, p, x, cy + (row - 2.5) * 200 + jy * 2);
  }));
  // Keep the units from wandering onto rocks: flatten the field. A far-off building keeps each side in the game.
  s.map.walk.fill(1);
  s.map.swim.fill(1);
  addBuilding(s, 'habitat', 0, 1, 1, true);
  addBuilding(s, 'habitat', 1, 1, s.map.h - 3, true);
  s.players.forEach((p) => { p.alive = true; });
  const value = (p: number) => sides[p]!.filter((u) => !u.dead).reduce((v, u) => v + UNITS[u.type as UnitType].cost * (u.hp + u.shield) / (u.maxHp + u.maxShield), 0);
  for (let t = 0; t < 20 * 90; t++) {
    const cmds = t === 0 ? [
      { t: 'attackMove' as const, player: 0, ids: sides[0]!.map((u) => u.id), x: 80 * SUB, y: cy },
      ...(defend ? [] : [{ t: 'attackMove' as const, player: 1, ids: sides[1]!.map((u) => u.id), x: 16 * SUB, y: cy }]),
    ] : [];
    // step without victory: players have no buildings, so drive the systems by hand
    s.winner = -1;
    s.players.forEach((p) => { p.alive = true; });
    step(s, cmds);
    if (sides[0]!.every((u) => u.dead) || sides[1]!.every((u) => u.dead)) break;
  }
  const va = value(0), vb = value(1);
  return { win: va > vb ? 0 : vb > va ? 1 : -1, leftA: Math.round(va), leftB: Math.round(vb) };
}

for (const a of FACTION_IDS) for (const b of FACTION_IDS) {
  if (a >= b) continue;
  let wa = 0, wb = 0, la = 0, lb = 0;
  const seeds = [1, 2, 3, 4, 5, 6];
  for (const seed of seeds) {
    const r1 = fight(a, b, seed);
    const r2 = fight(b, a, seed);
    if (r1.win === 0) wa++; else if (r1.win === 1) wb++;
    if (r2.win === 1) wa++; else if (r2.win === 0) wb++;
    la += r1.leftA + r2.leftB; lb += r1.leftB + r2.leftA;
  }
  const n = seeds.length * 2;
  const margin = Math.round(((la - lb) / n / budget) * 100);
  console.log(`${a} vs ${b} @${budget}: ${a} ${wa}, ${b} ${wb} of ${n}; margin ${margin > 0 ? '+' : ''}${margin}% for ${a}`);
}
