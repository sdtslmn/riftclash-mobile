// Round-robin of Hard bots across faction pairings. Usage: npx tsx scripts/balance.ts [seeds] [minutes]
import { AIController } from '../src/ai/ai';
import { FACTION_IDS, UNITS } from '../src/sim/defs';
import { MAP_IDS } from '../src/sim/map';
import { step } from '../src/sim/step';
import type { FactionId, GameMode, MapType } from '../src/sim/types';
import { createGame } from '../src/sim/world';

const seeds = Number(process.argv[2] ?? 4);
const minutes = Number(process.argv[3] ?? 25);
const only = process.argv[4];
const mode = (process.env.MODE ?? 'classic') as GameMode;
const wins: Record<string, number> = {};
const games: Record<string, number> = {};
const times: number[] = [];
let draws = 0;

function play(seed: number, f: [FactionId, FactionId], map: MapType) {
  const state = createGame({ seed, factions: f, map, mode });
  const bots = [0, 1].map((p) => new AIController(p, 'hard', seed));
  const limit = minutes * 60 * 20;
  while (state.winner === -1 && state.tick < limit) step(state, bots.flatMap((b) => b.update(state)));
  const army = (p: number) => [...state.entities.values()].filter((e) => !e.dead && e.owner === p && e.kind === 'unit' && !UNITS[e.type as keyof typeof UNITS].worker).length;
  return { winner: state.winner, tick: state.tick, stats: state.players.map((p) => p.stats), army: [army(0), army(1)] };
}

const t0 = Date.now();
for (const a of FACTION_IDS) for (const b of FACTION_IDS) {
  if (a >= b) continue;
  if (only && !(a === only || b === only)) continue;
  for (let s = 0; s < seeds; s++) {
    const map = MAP_IDS[s % MAP_IDS.length]!;
    for (const order of [[a, b], [b, a]] as [FactionId, FactionId][]) {
      const seed = Number(process.env.SEED0 ?? 1000) + s * 17;
      const r = play(seed, order, map);
      const key = `${a} vs ${b}`;
      games[key] = (games[key] ?? 0) + 1;
      if (r.winner >= 0) {
        wins[`${key}:${order[r.winner]}`] = (wins[`${key}:${order[r.winner]}`] ?? 0) + 1;
        times.push(r.tick / 1200);
      } else draws++;
      console.log(`${order[0]} vs ${order[1]} seed ${seed} ${map}: ${r.winner >= 0 ? order[r.winner] : 'none'} at ${(r.tick / 1200).toFixed(1)}m mined ${r.stats.map((x) => x.oreMined)} lost ${r.stats.map((x) => x.unitsLost)} army ${r.army}`);
    }
  }
}
console.log('\n---- summary');
for (const k of Object.keys(games)) {
  const [a, b] = k.split(' vs ');
  console.log(`${k}: ${a} ${wins[`${k}:${a}`] ?? 0}, ${b} ${wins[`${k}:${b}`] ?? 0} of ${games[k]}`);
}
console.log(`unfinished: ${draws}, avg length ${(times.reduce((x, y) => x + y, 0) / Math.max(1, times.length)).toFixed(1)} min, ran ${((Date.now() - t0) / 1000).toFixed(0)}s`);
