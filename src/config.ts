/** Simulation ticks per second. The simulation always runs at this fixed rate. */
export const TICK_RATE = 20;
export const TICK_MS = 1000 / TICK_RATE;

/** Sub-units per tile. All simulation positions are integers in sub-units. */
export const SUB = 256;

/** Rendered pixels per tile at zoom 1. */
export const TILE_PX = 32;

export const MAX_SUPPLY = 100;
export const START_ORE = 50;
export const START_WORKERS = 6;

/** Pathfinding requests the simulation will resolve per tick. Extra requests wait a tick. */
export const PATH_BUDGET = 40;

export const VERSION = '0.1.0';
