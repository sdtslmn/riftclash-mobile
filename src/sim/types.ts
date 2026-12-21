import type { Pathfinder } from './pathfinding';
import type { SpatialGrid } from './spatial';

export type FactionId = 'directorate' | 'horde' | 'synod';
export type UnitType =
  | 'rig' | 'trooper' | 'warden' | 'lancer'
  | 'crawler' | 'raider' | 'slinger' | 'torcher'
  | 'lifter' | 'sentinel' | 'vindicator' | 'harbinger'
  // Naval War
  | 'cutter' | 'destroyer' | 'monitor'
  | 'skiff' | 'junkboat' | 'mortar'
  | 'skimmer' | 'tidewall' | 'leviathan'
  // Air War
  | 'interceptor' | 'gunship' | 'bomber'
  | 'buzzer' | 'copter' | 'blimp'
  | 'wisp' | 'seraph' | 'arbiter';
export type BuildingType =
  | 'core' | 'habitat' | 'garrison' | 'turret' | 'forge'
  | 'warren' | 'den' | 'pit' | 'spiker' | 'scrapyard'
  | 'sanctum' | 'conduit' | 'gate' | 'bastion' | 'archive'
  | 'shipyard' | 'wharf' | 'tidegate'
  | 'airfield' | 'roost' | 'skygate';
/** Classic is the land war; Naval War is fought with ships between islands; Air War with planes. */
export type GameMode = 'classic' | 'naval' | 'air';
/** Where a unit moves: on land, on water or in the air. */
export type Domain = 'ground' | 'water' | 'air';
export type UpgradeId =
  | 'weapons' | 'armor' | 'structures' | 'barrels' | 'servos' | 'cluster' | 'haul'
  | 'h_weapons' | 'h_armor' | 'overdrive' | 'slings' | 'napalm' | 'patchwork' | 'h_haul'
  | 's_weapons' | 's_armor' | 's_shields' | 'phase' | 'lens' | 'recharge' | 's_haul';
export type MapType = 'frontier' | 'plains' | 'rivers' | 'canyons' | 'crater' | 'islands';
/** A production queue item: a unit to train or an upgrade to research. */
export type QueueItem = UnitType | UpgradeId;
export type EntityType = UnitType | BuildingType | 'ore';
export type Kind = 'unit' | 'building' | 'resource';

export const NEUTRAL = -1;

// Terrain tile types
export const T_GROUND = 0;
export const T_GROUND2 = 1;
export const T_SAND = 2;
export const T_WATER = 3;
export const T_ROCK = 4;

export type Order =
  | { k: 'move'; x: number; y: number }
  | { k: 'attackMove'; x: number; y: number }
  | { k: 'attack'; target: number }
  | { k: 'gather'; target: number }
  | { k: 'return' }
  | { k: 'build'; b: BuildingType; tx: number; ty: number; paid: boolean }
  /** Directorate Rigs: finish construction of, or repair, an own building. */
  | { k: 'repair'; target: number }
  | { k: 'hold' };

export interface Entity {
  id: number;
  type: EntityType;
  kind: Kind;
  owner: number;
  /** Center position in sub-units. */
  x: number;
  y: number;
  /** Position at the start of the current tick (used for render interpolation). */
  px: number;
  py: number;
  /** Radius in sub-units (units). For buildings: half the longer side, used for spatial queries. */
  r: number;
  hp: number;
  maxHp: number;
  /** Synod energy shields: absorb damage first and recharge out of combat. */
  shield: number;
  maxShield: number;
  dead: boolean;

  // ---- units ----
  order: Order | null;
  queue: Order[];
  path: number[];
  pathIdx: number;
  pathExact: boolean;
  goalX: number;
  goalY: number;
  needPath: boolean;
  moving: boolean;
  arrived: boolean;
  chasing: boolean;
  bestDist: number;
  stuck: number;
  repaths: number;
  target: number;
  cooldown: number;
  homeX: number;
  homeY: number;
  phase: number;
  timer: number;
  carrying: number;
  resId: number;
  pushX: number;
  pushY: number;
  /** Speed cap while travelling with a group (0 = none), so mixed armies arrive together. */
  groupSpeed: number;

  // ---- buildings and resources (tile footprint) ----
  tx: number;
  ty: number;
  w: number;
  h: number;
  built: boolean;
  progress: number;
  hpAcc: number;
  /** Last tick a Rig advanced this building's construction (one builder at a time). */
  workTick: number;
  prod: QueueItem[];
  prodTime: number;
  /** Unit this building keeps training whenever its queue is empty (mobile auto-repeat). */
  repeat: UnitType | null;
  hasRally: boolean;
  rallyX: number;
  rallyY: number;
  rallyId: number;

  // ---- resources ----
  amount: number;
  maxAmount: number;
  miner: number;

  lastHit: number;
}

export interface PlayerStats {
  oreMined: number;
  oreSpent: number;
  unitsTrained: number;
  unitsLost: number;
  buildingsBuilt: number;
  buildingsLost: number;
  kills: number;
}

export interface PlayerState {
  id: number;
  /** Players on the same team are allies: shared vision, no friendly fire. */
  team: number;
  faction: FactionId;
  /** False once the player has no structures left. */
  alive: boolean;
  ore: number;
  supplyUsed: number;
  supplyCap: number;
  /** Center of the starting core, sub-units. */
  startX: number;
  startY: number;
  lastAlertTick: number;
  stats: PlayerStats;
  /** Researched level of each upgrade. */
  upgrades: Record<UpgradeId, number>;
}

export interface MapData {
  w: number;
  h: number;
  tiles: Uint8Array;
  /** 1 where terrain is walkable. Buildings are tracked separately in GameState.occ. */
  walk: Uint8Array;
  /** 1 where ships can sail (open water). */
  swim: Uint8Array;
}

export interface FogLayer {
  visible: Uint8Array;
  explored: Uint8Array;
}

export type GameEvent =
  | { k: 'shot'; src: number; weapon: 'bullet' | 'melee' | 'shell' | 'beam' | 'flame'; x1: number; y1: number; x2: number; y2: number; owner: number }
  | { k: 'death'; x: number; y: number; owner: number; kind: Kind; size: number }
  | { k: 'msg'; player: number; text: string }
  | { k: 'alert'; player: number; x: number; y: number }
  | { k: 'done'; player: number; id: number; type: EntityType | UpgradeId }
  | { k: 'eliminated'; player: number };

export interface GameState {
  tick: number;
  seed: number;
  mode: GameMode;
  mapType: MapType;
  rng: number;
  map: MapData;
  entities: Map<number, Entity>;
  nextId: number;
  players: PlayerState[];
  fog: FogLayer[];
  /** Entity id occupying each tile (buildings and resources), 0 if free. */
  occ: Int32Array;
  /** Top-left tiles of free expansion spots (for AI and the player). */
  expansions: { tx: number; ty: number }[];
  events: GameEvent[];
  /** -1 while playing, -2 for a draw, otherwise the winning team. */
  winner: number;
  pathBudget: number;
  /** Damage dealt this tick, applied after every unit has acted (simultaneous resolution). */
  hits: { src: number; srcOwner: number; target: number; amount: number }[];
  pf: Pathfinder;
  spatial: SpatialGrid;
}

export type Command =
  | { t: 'move'; player: number; ids: number[]; x: number; y: number; queue?: boolean }
  | { t: 'attackMove'; player: number; ids: number[]; x: number; y: number; queue?: boolean }
  | { t: 'attack'; player: number; ids: number[]; target: number; queue?: boolean }
  | { t: 'gather'; player: number; ids: number[]; target: number; queue?: boolean }
  | { t: 'return'; player: number; ids: number[]; queue?: boolean }
  | { t: 'stop'; player: number; ids: number[] }
  | { t: 'hold'; player: number; ids: number[] }
  | { t: 'build'; player: number; id: number; b: BuildingType; tx: number; ty: number; queue?: boolean }
  | { t: 'repair'; player: number; ids: number[]; target: number; queue?: boolean }
  | { t: 'train'; player: number; id: number; u: UnitType }
  | { t: 'repeat'; player: number; ids: number[]; u: UnitType | null }
  | { t: 'research'; player: number; id: number; up: UpgradeId }
  | { t: 'cancelTrain'; player: number; id: number; index: number }
  | { t: 'cancelBuilding'; player: number; id: number }
  | { t: 'rally'; player: number; ids: number[]; x: number; y: number; target: number };
