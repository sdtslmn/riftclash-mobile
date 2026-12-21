import { AIController, type Difficulty } from '../src/ai/ai';
import { step } from '../src/sim/step';
import type { Command, FactionId, GameMode, GameState, MapType } from '../src/sim/types';
import { createGame } from '../src/sim/world';

export function units(state: GameState, owner: number, type?: string) {
  return [...state.entities.values()].filter((e) => !e.dead && e.owner === owner && e.kind === 'unit' && (!type || e.type === type));
}

export function buildings(state: GameState, owner: number, type?: string) {
  return [...state.entities.values()].filter((e) => !e.dead && e.owner === owner && e.kind === 'building' && (!type || e.type === type));
}

export function run(state: GameState, ticks: number, cmds: (s: GameState) => Command[] = () => []): void {
  for (let i = 0; i < ticks && state.winner === -1; i++) step(state, cmds(state));
}

/** Two AIs playing each other. */
export function aiMatch(seed: number, d0: Difficulty, d1: Difficulty, factions?: FactionId[], map?: MapType) {
  return botMatch(seed, [d0, d1], [0, 1], factions, map);
}

/** Any number of AIs (2 to 4) on the given teams. */
export function botMatch(seed: number, diffs: Difficulty[], teams: number[], factions?: FactionId[], map?: MapType, mode?: GameMode) {
  const state = createGame({ seed, teams, factions, map, mode });
  const bots = diffs.map((d, p) => new AIController(p, d, seed));
  return {
    state,
    run(ticks: number) {
      run(state, ticks, (s) => bots.flatMap((b) => b.update(s)));
    },
  };
}
