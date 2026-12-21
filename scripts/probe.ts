// One bot match, printed minute by minute. Usage: MODE=naval npx tsx scripts/probe.ts horde,synod [seed] [map]
import { AIController } from '../src/ai/ai';
import { step } from '../src/sim/step';
import type { FactionId, GameMode, MapType } from '../src/sim/types';
import { createGame } from '../src/sim/world';
const f = (process.argv[2] ?? 'directorate,horde').split(',') as FactionId[];
const seed = Number(process.argv[3] ?? 1000);
const map = (process.argv[4] ?? 'plains') as MapType;
const mode = (process.env.MODE ?? 'classic') as GameMode;
const state = createGame({ seed, factions: f, map, mode });
const bots = f.map((_, p) => new AIController(p, 'hard', seed));
const t0 = Date.now();
while (state.winner === -1 && state.tick < 20 * 60 * 30) {
  step(state, bots.flatMap((b) => b.update(state)));
  if (state.tick % 2400 === 0) {
    const line = f.map((_, p) => {
      const c: Record<string, number> = {};
      for (const e of state.entities.values()) if (!e.dead && e.owner === p && e.kind !== 'resource') { const k = e.type + (e.kind === 'building' && !e.built ? '*' : ''); c[k] = (c[k] ?? 0) + 1; }
      const pl = state.players[p]!;
      return `${f[p]} ore=${pl.ore} mined=${pl.stats.oreMined} sup=${pl.supplyUsed}/${pl.supplyCap} lost=${pl.stats.unitsLost}/${pl.stats.buildingsLost} ${JSON.stringify(c)}`;
    });
    console.log(`${state.tick / 1200}m`, line.join('\n    '));
  }
}
console.log('winner', state.winner, (state.tick / 1200).toFixed(1), 'min', ((Date.now() - t0) / 1000).toFixed(1), 's');
