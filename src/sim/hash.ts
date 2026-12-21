import type { GameState } from './types';

/** FNV-1a hash over the parts of the state that matter for determinism checks. */
export function hashState(state: GameState): number {
  let h = 0x811c9dc5;
  const mix = (v: number): void => {
    v |= 0;
    for (let i = 0; i < 4; i++) {
      h ^= (v >>> (i * 8)) & 0xff;
      h = Math.imul(h, 0x01000193);
    }
  };
  mix(state.tick);
  mix(state.rng);
  for (const p of state.players) {
    mix(p.alive ? 1 : 0);
    mix(p.faction.length);
    for (const v of Object.values(p.upgrades)) mix(v);
    mix(p.ore);
    mix(p.supplyUsed);
    mix(p.supplyCap);
  }
  for (const e of state.entities.values()) {
    mix(e.id);
    mix(e.owner);
    mix(e.x);
    mix(e.y);
    mix(e.hp);
    mix(e.shield);
    mix(e.progress);
    mix(e.carrying);
    mix(e.amount);
    mix(e.target);
    mix(e.prod.length);
    mix(e.prodTime);
    mix(e.repeat ? e.repeat.length + 1 : 0);
    mix(e.order ? e.order.k.length : 0);
  }
  return h >>> 0;
}
