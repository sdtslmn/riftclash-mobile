import { SUB, TICK_RATE } from '../config';
import type { BuildingType, Domain, EntityType, FactionId, GameMode, QueueItem, UnitType, UpgradeId } from './types';

const tiles = (t: number): number => Math.round(t * SUB);
const secs = (s: number): number => Math.round(s * TICK_RATE);
/** Tiles per second to sub-units per tick. */
const speed = (tps: number): number => Math.round((tps * SUB) / TICK_RATE);

export type Weapon = 'bullet' | 'melee' | 'shell' | 'beam' | 'flame';

export interface UnitDef {
  name: string;
  faction: FactionId;
  /** Workers mine ore and make buildings. */
  worker: boolean;
  cost: number;
  supply: number;
  /** Build time in ticks. */
  time: number;
  hp: number;
  /** Maximum shield points (Synod only). */
  shield: number;
  armor: number;
  /** Sub-units per tick. */
  speed: number;
  /** Sub-units. */
  radius: number;
  /** Tiles. */
  sight: number;
  damage: number;
  /** Sub-units, measured edge to edge. */
  range: number;
  /** Ticks between attacks. */
  cooldown: number;
  /** Splash radius in sub-units (half damage to other enemies near the target). */
  splash: number;
  /** Extra damage per weapons upgrade level. */
  dmgPerLevel: number;
  weapon: Weapon;
  /** Land, water (ships) or air (planes). */
  domain: Domain;
  /** Can shoot at aircraft. */
  hitsAir: boolean;
  /** Can hit targets on land and water. Fighters only fight in the air if false. */
  hitsSurface: boolean;
  desc: string;
}

export interface BuildingDef {
  name: string;
  faction: FactionId;
  cost: number;
  time: number;
  hp: number;
  shield: number;
  armor: number;
  w: number;
  h: number;
  sight: number;
  supply: number;
  trains: UnitType[];
  researches: UpgradeId[];
  /** Town hall: ore drop-off, must keep its distance from ore. */
  main: boolean;
  dropoff: boolean;
  requires: BuildingType | null;
  /** Radius in sub-units of the power field this building projects (Synod Conduit). */
  power: number;
  /** Must be placed inside a power field. */
  needsPower: boolean;
  /** Docks: must be built on the coast, touching open water. */
  shore: boolean;
  damage: number;
  range: number;
  cooldown: number;
  weapon: Weapon;
  desc: string;
}

type Opt = 'shield' | 'splash' | 'dmgPerLevel' | 'worker' | 'domain' | 'hitsAir' | 'hitsSurface';
type UnitInput = Omit<UnitDef, Opt> & Partial<Pick<UnitDef, Opt>>;
type BuildingInput = Pick<BuildingDef, 'name' | 'faction' | 'cost' | 'time' | 'hp' | 'w' | 'h' | 'sight' | 'desc'> & Partial<BuildingDef>;

// Melee fighters cannot reach aircraft; everything with a gun can.
const unit = (u: UnitInput): UnitDef => ({
  shield: 0, splash: 0, dmgPerLevel: 0, worker: false, domain: 'ground', hitsAir: u.weapon !== 'melee', hitsSurface: true, ...u,
});
const ship = (u: Omit<UnitInput, 'domain'>): UnitDef => unit({ ...u, domain: 'water', hitsAir: false });
const plane = (u: Omit<UnitInput, 'domain'>): UnitDef => unit({ ...u, domain: 'air' });
const building = (b: BuildingInput): BuildingDef => ({
  shield: 0, armor: 1, supply: 0, trains: [], researches: [], main: false, dropoff: false, requires: null,
  power: 0, needsPower: false, shore: false, damage: 0, range: 0, cooldown: 0, weapon: 'beam', ...b,
});

export const UNITS: Record<UnitType, UnitDef> = {
  // ---- Directorate: disciplined infantry and artillery
  rig: unit({
    name: 'Rig', faction: 'directorate', worker: true, cost: 50, supply: 1, time: secs(12), hp: 45, armor: 1,
    speed: speed(2.8), radius: tiles(0.32), sight: 7,
    damage: 5, range: tiles(0.25), cooldown: secs(1.5), weapon: 'melee',
    desc: 'Construction dozer. Mines ore, builds and repairs. Stays on site while it builds.',
  }),
  trooper: unit({
    name: 'Trooper', faction: 'directorate', cost: 50, supply: 1, time: secs(16), hp: 50, armor: 0,
    speed: speed(2.6), radius: tiles(0.35), sight: 8,
    damage: 6, range: tiles(5), cooldown: secs(0.75), dmgPerLevel: 1, weapon: 'bullet',
    desc: 'Ranged infantry. Cheap and versatile.',
  }),
  warden: unit({
    name: 'Warden', faction: 'directorate', cost: 100, supply: 2, time: secs(22), hp: 150, armor: 1,
    speed: speed(2.5), radius: tiles(0.48), sight: 7,
    damage: 14, range: tiles(0.3), cooldown: secs(1.1), dmgPerLevel: 2, weapon: 'melee',
    desc: 'Armored melee unit. Soaks damage up front.',
  }),
  lancer: unit({
    name: 'Lancer', faction: 'directorate', cost: 125, supply: 3, time: secs(30), hp: 80, armor: 0,
    speed: speed(2.0), radius: tiles(0.45), sight: 10,
    damage: 24, range: tiles(8), cooldown: secs(2.5), splash: tiles(0.85), dmgPerLevel: 3, weapon: 'shell',
    desc: 'Long-range artillery with splash damage. Fragile.',
  }),

  // ---- Horde: cheap, fast and many, patches itself up
  crawler: unit({
    name: 'Crawler', faction: 'horde', worker: true, cost: 40, supply: 1, time: secs(10), hp: 40, armor: 0,
    speed: speed(3.0), radius: tiles(0.32), sight: 7,
    damage: 4, range: tiles(0.25), cooldown: secs(1.5), weapon: 'melee',
    desc: 'Salvage loader. Mines ore. Turns itself into the building it makes.',
  }),
  raider: unit({
    name: 'Raider', faction: 'horde', cost: 30, supply: 1, time: secs(12), hp: 42, armor: 0,
    speed: speed(3.5), radius: tiles(0.3), sight: 7,
    damage: 6, range: tiles(0.25), cooldown: secs(0.6), dmgPerLevel: 1, weapon: 'melee',
    desc: 'Fast, cheap melee fighter. Strong in numbers.',
  }),
  slinger: unit({
    name: 'Slinger', faction: 'horde', cost: 45, supply: 1, time: secs(16), hp: 45, armor: 0,
    speed: speed(3.1), radius: tiles(0.32), sight: 8,
    damage: 8, range: tiles(4.5), cooldown: secs(0.9), dmgPerLevel: 1, weapon: 'bullet',
    desc: 'Quick ranged skirmisher with a scrap launcher.',
  }),
  torcher: unit({
    name: 'Torcher', faction: 'horde', cost: 100, supply: 2, time: secs(22), hp: 125, armor: 1,
    speed: speed(2.9), radius: tiles(0.45), sight: 7,
    damage: 10, range: tiles(2), cooldown: secs(0.8), splash: tiles(1.0), dmgPerLevel: 1, weapon: 'flame',
    desc: 'Armored flamethrower. Burns groups at close range.',
  }),

  // ---- Synod: few, expensive, shielded
  lifter: unit({
    name: 'Lifter', faction: 'synod', worker: true, cost: 50, supply: 1, time: secs(12), hp: 25, shield: 20, armor: 0,
    speed: speed(2.9), radius: tiles(0.32), sight: 7,
    damage: 5, range: tiles(0.25), cooldown: secs(1.5), weapon: 'melee',
    desc: 'Hover loader. Mines ore. Starts a warp-in and is free to leave at once.',
  }),
  sentinel: unit({
    name: 'Sentinel', faction: 'synod', cost: 100, supply: 2, time: secs(25), hp: 60, shield: 55, armor: 0,
    speed: speed(2.4), radius: tiles(0.42), sight: 9,
    damage: 13, range: tiles(6), cooldown: secs(0.95), dmgPerLevel: 1, weapon: 'beam',
    desc: 'Shielded walker with a long-range beam rifle.',
  }),
  vindicator: unit({
    name: 'Vindicator', faction: 'synod', cost: 100, supply: 2, time: secs(25), hp: 90, shield: 60, armor: 1,
    speed: speed(2.8), radius: tiles(0.46), sight: 7,
    damage: 16, range: tiles(0.3), cooldown: secs(1.2), dmgPerLevel: 2, weapon: 'melee',
    desc: 'Shielded melee knight with twin energy blades.',
  }),
  harbinger: unit({
    name: 'Harbinger', faction: 'synod', cost: 175, supply: 4, time: secs(35), hp: 100, shield: 80, armor: 1,
    speed: speed(2.0), radius: tiles(0.55), sight: 10,
    damage: 30, range: tiles(7.5), cooldown: secs(2.2), splash: tiles(0.75), dmgPerLevel: 3, weapon: 'beam',
    desc: 'Heavy beam platform. Hits hard from long range.',
  }),

  // ================================================================ Naval War
  cutter: ship({
    name: 'Cutter', faction: 'directorate', cost: 60, supply: 1, time: secs(16), hp: 70, armor: 0,
    speed: speed(3.2), radius: tiles(0.45), sight: 9,
    damage: 7, range: tiles(5.5), cooldown: secs(0.8), dmgPerLevel: 1, weapon: 'bullet',
    desc: 'Fast patrol boat with a deck gun.',
  }),
  destroyer: ship({
    name: 'Destroyer', faction: 'directorate', cost: 125, supply: 2, time: secs(26), hp: 230, armor: 1,
    speed: speed(2.6), radius: tiles(0.6), sight: 9,
    damage: 16, range: tiles(5), cooldown: secs(1.2), dmgPerLevel: 2, weapon: 'bullet',
    desc: 'Armored warship. Holds the line at sea.',
  }),
  monitor: ship({
    name: 'Monitor', faction: 'directorate', cost: 150, supply: 3, time: secs(32), hp: 120, armor: 0,
    speed: speed(2.0), radius: tiles(0.6), sight: 10,
    damage: 28, range: tiles(11), cooldown: secs(2.6), splash: tiles(0.9), dmgPerLevel: 3, weapon: 'shell',
    desc: 'Floating artillery. Shells the coast from long range.',
  }),
  skiff: ship({
    name: 'Ram Skiff', faction: 'horde', cost: 35, supply: 1, time: secs(12), hp: 55, armor: 0,
    speed: speed(4.0), radius: tiles(0.38), sight: 8,
    damage: 7, range: tiles(0.3), cooldown: secs(0.7), dmgPerLevel: 1, weapon: 'melee',
    desc: 'Cheap, fast raft with an iron ram.',
  }),
  junkboat: ship({
    name: 'Junk Gunboat', faction: 'horde', cost: 50, supply: 1, time: secs(16), hp: 66, armor: 0,
    speed: speed(3.4), radius: tiles(0.42), sight: 8,
    damage: 9, range: tiles(5), cooldown: secs(0.9), dmgPerLevel: 1, weapon: 'bullet',
    desc: 'Patched-up gunboat with a scrap cannon.',
  }),
  mortar: ship({
    name: 'Mortar Barge', faction: 'horde', cost: 110, supply: 2, time: secs(24), hp: 125, armor: 1,
    speed: speed(2.6), radius: tiles(0.55), sight: 10,
    damage: 23, range: tiles(11), cooldown: secs(2.2), splash: tiles(1.0), dmgPerLevel: 2, weapon: 'shell',
    desc: 'Barge with a junk mortar. Pounds the coast.',
  }),
  skimmer: ship({
    name: 'Skimmer', faction: 'synod', cost: 90, supply: 2, time: secs(25), hp: 60, shield: 55, armor: 0,
    speed: speed(3.0), radius: tiles(0.45), sight: 9,
    damage: 13, range: tiles(6), cooldown: secs(0.95), dmgPerLevel: 1, weapon: 'beam',
    desc: 'Shielded hydrofoil with a beam turret.',
  }),
  tidewall: ship({
    name: 'Tidewall', faction: 'synod', cost: 110, supply: 2, time: secs(26), hp: 110, shield: 70, armor: 1,
    speed: speed(2.6), radius: tiles(0.55), sight: 8,
    damage: 17, range: tiles(3), cooldown: secs(1.2), dmgPerLevel: 2, weapon: 'beam',
    desc: 'Heavily shielded escort with twin short-range beams.',
  }),
  leviathan: ship({
    name: 'Leviathan', faction: 'synod', cost: 175, supply: 4, time: secs(36), hp: 110, shield: 90, armor: 1,
    speed: speed(2.0), radius: tiles(0.65), sight: 10,
    damage: 32, range: tiles(11), cooldown: secs(2.3), splash: tiles(0.75), dmgPerLevel: 3, weapon: 'beam',
    desc: 'Great beam ship. Strikes the coast from long range.',
  }),

  // ================================================================ Air War
  interceptor: plane({
    name: 'Interceptor', faction: 'directorate', cost: 65, supply: 1, time: secs(18), hp: 65, armor: 0,
    speed: speed(4.2), radius: tiles(0.4), sight: 9,
    damage: 7, range: tiles(5), cooldown: secs(0.7), dmgPerLevel: 1, weapon: 'bullet',
    desc: 'Fast jet fighter. Hits air and ground.',
  }),
  gunship: plane({
    name: 'Gunship', faction: 'directorate', cost: 125, supply: 2, time: secs(26), hp: 190, armor: 1,
    speed: speed(3.0), radius: tiles(0.55), sight: 8,
    damage: 14, range: tiles(4.5), cooldown: secs(1.0), dmgPerLevel: 2, weapon: 'bullet',
    desc: 'Armored helicopter with a chin gun.',
  }),
  bomber: plane({
    name: 'Bomber', faction: 'directorate', cost: 150, supply: 3, time: secs(32), hp: 160, armor: 1,
    speed: speed(2.4), radius: tiles(0.6), sight: 9,
    damage: 32, range: tiles(1.5), cooldown: secs(2.5), splash: tiles(1.2), dmgPerLevel: 3, weapon: 'shell', hitsAir: false,
    desc: 'Heavy bomber. Flattens structures. Cannot hit aircraft.',
  }),
  buzzer: plane({
    name: 'Buzzer', faction: 'horde', cost: 40, supply: 1, time: secs(12), hp: 40, armor: 0,
    speed: speed(4.6), radius: tiles(0.36), sight: 8,
    damage: 5, range: tiles(3), cooldown: secs(0.55), dmgPerLevel: 1, weapon: 'bullet',
    desc: 'Cheap, fast autogyro with a machine gun.',
  }),
  copter: plane({
    name: 'Junk Copter', faction: 'horde', cost: 55, supply: 1, time: secs(16), hp: 65, armor: 0,
    speed: speed(3.6), radius: tiles(0.42), sight: 8,
    damage: 9, range: tiles(5), cooldown: secs(0.9), dmgPerLevel: 1, weapon: 'bullet',
    desc: 'Scrap helicopter with a rocket rack.',
  }),
  blimp: plane({
    name: 'Fire Blimp', faction: 'horde', cost: 110, supply: 2, time: secs(24), hp: 220, armor: 1,
    speed: speed(2.4), radius: tiles(0.65), sight: 8,
    damage: 16, range: tiles(1.5), cooldown: secs(1.0), splash: tiles(1.2), dmgPerLevel: 1, weapon: 'flame', hitsAir: false,
    desc: 'Slow armored airship that drops firebombs. Cannot hit aircraft.',
  }),
  wisp: plane({
    name: 'Wisp', faction: 'synod', cost: 80, supply: 2, time: secs(20), hp: 50, shield: 55, armor: 0,
    speed: speed(4.0), radius: tiles(0.4), sight: 9,
    damage: 12, range: tiles(5.5), cooldown: secs(0.9), dmgPerLevel: 1, weapon: 'beam',
    desc: 'Shielded beam drone. Quick and accurate.',
  }),
  seraph: plane({
    name: 'Seraph', faction: 'synod', cost: 110, supply: 2, time: secs(22), hp: 90, shield: 70, armor: 1,
    speed: speed(3.2), radius: tiles(0.5), sight: 8,
    damage: 16, range: tiles(4), cooldown: secs(1.1), dmgPerLevel: 2, weapon: 'beam',
    desc: 'Winged guardian with twin beams. Tough up close.',
  }),
  arbiter: plane({
    name: 'Sky Arbiter', faction: 'synod', cost: 175, supply: 4, time: secs(30), hp: 110, shield: 90, armor: 1,
    speed: speed(2.0), radius: tiles(0.65), sight: 10,
    damage: 30, range: tiles(6), cooldown: secs(2.2), splash: tiles(0.75), dmgPerLevel: 3, weapon: 'beam', hitsAir: false,
    desc: 'Floating beam fortress. Burns the ground below. Cannot hit aircraft.',
  }),
};

export const BUILDINGS: Record<BuildingType, BuildingDef> = {
  // ---- Directorate
  core: building({
    name: 'Command Core', faction: 'directorate', cost: 400, time: secs(60), hp: 1500, w: 4, h: 3, sight: 10,
    supply: 10, trains: ['rig'], researches: ['haul'], main: true, dropoff: true,
    desc: 'Trains Rigs. Ore drop-off point. Provides 10 supply.',
  }),
  habitat: building({
    name: 'Habitat', faction: 'directorate', cost: 100, time: secs(20), hp: 400, w: 2, h: 2, sight: 5,
    supply: 8, desc: 'Provides 8 supply.',
  }),
  garrison: building({
    name: 'Garrison', faction: 'directorate', cost: 150, time: secs(40), hp: 1000, w: 3, h: 3, sight: 7,
    trains: ['trooper', 'warden', 'lancer'], desc: 'Trains Troopers, Wardens and Lancers.',
  }),
  turret: building({
    name: 'Turret', faction: 'directorate', cost: 100, time: secs(25), hp: 300, w: 2, h: 2, sight: 9,
    requires: 'garrison', damage: 12, range: tiles(7), cooldown: secs(0.8), weapon: 'beam',
    desc: 'Static defense. Requires a Garrison.',
  }),
  forge: building({
    name: 'Forge', faction: 'directorate', cost: 125, time: secs(35), hp: 750, w: 3, h: 2, sight: 6,
    researches: ['weapons', 'armor', 'structures', 'barrels', 'servos', 'cluster'], requires: 'garrison',
    desc: 'Researches weapon, armor and unit upgrades. Requires a Garrison.',
  }),

  // ---- Horde
  warren: building({
    name: 'Warren', faction: 'horde', cost: 300, time: secs(50), hp: 1300, w: 4, h: 3, sight: 10,
    supply: 8, trains: ['crawler', 'raider'], researches: ['h_haul'], main: true, dropoff: true,
    desc: 'Trains Crawlers and Raiders. Ore drop-off point. Provides 8 supply.',
  }),
  den: building({
    name: 'Den', faction: 'horde', cost: 60, time: secs(18), hp: 350, armor: 0, w: 2, h: 2, sight: 5,
    supply: 8, desc: 'Provides 8 supply.',
  }),
  pit: building({
    name: 'Fight Pit', faction: 'horde', cost: 115, time: secs(35), hp: 850, w: 3, h: 3, sight: 7,
    trains: ['raider', 'slinger', 'torcher'], desc: 'Trains Raiders, Slingers and Torchers.',
  }),
  spiker: building({
    name: 'Spike Nest', faction: 'horde', cost: 75, time: secs(22), hp: 350, w: 2, h: 2, sight: 9,
    requires: 'pit', damage: 16, range: tiles(6), cooldown: secs(1.1), weapon: 'shell',
    desc: 'Cheap static defense that hurls spikes. Requires a Fight Pit.',
  }),
  scrapyard: building({
    name: 'Scrapyard', faction: 'horde', cost: 100, time: secs(30), hp: 600, w: 3, h: 2, sight: 6,
    researches: ['h_weapons', 'h_armor', 'overdrive', 'slings', 'napalm', 'patchwork'], requires: 'pit',
    desc: 'Researches Horde upgrades. Requires a Fight Pit.',
  }),

  // ---- Synod
  sanctum: building({
    name: 'Sanctum', faction: 'synod', cost: 400, time: secs(60), hp: 1000, shield: 500, w: 4, h: 3, sight: 10,
    supply: 10, trains: ['lifter'], researches: ['s_haul'], main: true, dropoff: true,
    desc: 'Trains Lifters. Ore drop-off point. Provides 10 supply.',
  }),
  conduit: building({
    name: 'Conduit', faction: 'synod', cost: 100, time: secs(18), hp: 200, shield: 200, armor: 0, w: 2, h: 2, sight: 6,
    supply: 8, power: tiles(6.5), desc: 'Provides 8 supply and powers nearby Synod structures.',
  }),
  gate: building({
    name: 'Gate', faction: 'synod', cost: 150, time: secs(40), hp: 500, shield: 500, w: 3, h: 3, sight: 7,
    needsPower: true, trains: ['sentinel', 'vindicator', 'harbinger'],
    desc: 'Trains Sentinels, Vindicators and Harbingers. Needs power.',
  }),
  bastion: building({
    name: 'Bastion', faction: 'synod', cost: 125, time: secs(30), hp: 200, shield: 200, w: 2, h: 2, sight: 9,
    needsPower: true, requires: 'gate', damage: 14, range: tiles(7), cooldown: secs(1.0), weapon: 'beam',
    desc: 'Shielded beam tower. Requires a Gate. Needs power.',
  }),
  archive: building({
    name: 'Archive', faction: 'synod', cost: 150, time: secs(35), hp: 450, shield: 450, w: 3, h: 2, sight: 6,
    needsPower: true, requires: 'gate', researches: ['s_weapons', 's_armor', 's_shields', 'phase', 'lens', 'recharge'],
    desc: 'Researches Synod upgrades. Requires a Gate. Needs power.',
  }),

  // ---- Naval War docks
  shipyard: building({
    name: 'Shipyard', faction: 'directorate', cost: 150, time: secs(40), hp: 1000, w: 3, h: 3, sight: 8,
    shore: true, trains: ['cutter', 'destroyer', 'monitor'], desc: 'Builds Cutters, Destroyers and Monitors. Must touch open water.',
  }),
  wharf: building({
    name: 'Wharf', faction: 'horde', cost: 115, time: secs(35), hp: 850, w: 3, h: 3, sight: 8,
    shore: true, trains: ['skiff', 'junkboat', 'mortar'], desc: 'Builds Ram Skiffs, Junk Gunboats and Mortar Barges. Must touch open water.',
  }),
  tidegate: building({
    name: 'Tide Gate', faction: 'synod', cost: 150, time: secs(40), hp: 500, shield: 500, w: 3, h: 3, sight: 8,
    shore: true, trains: ['skimmer', 'tidewall', 'leviathan'],
    desc: 'Warps in Skimmers, Tidewalls and Leviathans. Must touch open water; draws its power from the sea.',
  }),

  // ---- Air War airfields
  airfield: building({
    name: 'Airfield', faction: 'directorate', cost: 150, time: secs(40), hp: 1000, w: 4, h: 3, sight: 8,
    trains: ['interceptor', 'gunship', 'bomber'], desc: 'Builds Interceptors, Gunships and Bombers.',
  }),
  roost: building({
    name: 'Roost', faction: 'horde', cost: 115, time: secs(35), hp: 850, w: 3, h: 3, sight: 8,
    trains: ['buzzer', 'copter', 'blimp'], desc: 'Builds Buzzers, Junk Copters and Fire Blimps.',
  }),
  skygate: building({
    name: 'Sky Gate', faction: 'synod', cost: 150, time: secs(40), hp: 500, shield: 500, w: 3, h: 3, sight: 8,
    needsPower: true, trains: ['wisp', 'seraph', 'arbiter'], desc: 'Warps in Wisps, Seraphs and Sky Arbiters. Needs power.',
  }),
};

/** What an upgrade does. Each player only ever researches their own faction's upgrades. */
export type Effect =
  | { k: 'damage' }
  | { k: 'armor' }
  | { k: 'shieldArmor' }
  | { k: 'structures' }
  | { k: 'range'; unit: UnitType }
  | { k: 'speed'; unit: UnitType; pct: number }
  | { k: 'splash'; unit: UnitType; pct: number }
  | { k: 'carry' }
  | { k: 'regen' }
  | { k: 'recharge' };

export interface UpgradeDef {
  name: string;
  faction: FactionId;
  levels: number;
  cost: number[];
  /** Research time in ticks, per level. */
  time: number[];
  at: BuildingType;
  effect: Effect;
  desc: string;
}

const L3 = { levels: 3, cost: [100, 175, 250], time: [secs(45), secs(60), secs(75)] };

export const UPGRADES: Record<UpgradeId, UpgradeDef> = {
  // ---- Directorate
  weapons: {
    name: 'Infantry Weapons', faction: 'directorate', ...L3, at: 'forge', effect: { k: 'damage' },
    desc: 'More damage per level: Troopers +1, Wardens +2, Lancers +3.',
  },
  armor: {
    name: 'Infantry Armor', faction: 'directorate', ...L3, at: 'forge', effect: { k: 'armor' },
    desc: '+1 armor per level for Troopers, Wardens and Lancers.',
  },
  structures: {
    name: 'Reinforced Structures', faction: 'directorate', levels: 1, cost: [150], time: [secs(50)], at: 'forge',
    effect: { k: 'structures' }, desc: '+2 armor for all structures and +1 range for Turrets.',
  },
  barrels: {
    name: 'Long Barrels', faction: 'directorate', levels: 1, cost: [100], time: [secs(45)], at: 'forge',
    effect: { k: 'range', unit: 'trooper' }, desc: 'Troopers get +1 range.',
  },
  servos: {
    name: 'Charge Servos', faction: 'directorate', levels: 1, cost: [125], time: [secs(50)], at: 'forge',
    effect: { k: 'speed', unit: 'warden', pct: 25 }, desc: 'Wardens move 25% faster.',
  },
  cluster: {
    name: 'Cluster Shells', faction: 'directorate', levels: 1, cost: [150], time: [secs(60)], at: 'forge',
    effect: { k: 'splash', unit: 'lancer', pct: 50 }, desc: 'Lancer splash radius +50%.',
  },
  haul: {
    name: 'Heavy Haul', faction: 'directorate', levels: 1, cost: [150], time: [secs(60)], at: 'core',
    effect: { k: 'carry' }, desc: 'Rigs carry 6 ore per trip instead of 5.',
  },

  // ---- Horde
  h_weapons: {
    name: 'Jagged Scrap', faction: 'horde', ...L3, at: 'scrapyard', effect: { k: 'damage' },
    desc: '+1 damage per level for Raiders, Slingers and Torchers.',
  },
  h_armor: {
    name: 'Bolted Plating', faction: 'horde', ...L3, at: 'scrapyard', effect: { k: 'armor' },
    desc: '+1 armor per level for Raiders, Slingers and Torchers.',
  },
  overdrive: {
    name: 'Overdrive', faction: 'horde', levels: 1, cost: [100], time: [secs(45)], at: 'scrapyard',
    effect: { k: 'speed', unit: 'raider', pct: 30 }, desc: 'Raiders move 30% faster.',
  },
  slings: {
    name: 'Long Slings', faction: 'horde', levels: 1, cost: [100], time: [secs(45)], at: 'scrapyard',
    effect: { k: 'range', unit: 'slinger' }, desc: 'Slingers get +1 range.',
  },
  napalm: {
    name: 'Napalm', faction: 'horde', levels: 1, cost: [150], time: [secs(55)], at: 'scrapyard',
    effect: { k: 'splash', unit: 'torcher', pct: 50 }, desc: 'Torcher flame splash +50%.',
  },
  patchwork: {
    name: 'Patchwork', faction: 'horde', levels: 1, cost: [125], time: [secs(50)], at: 'scrapyard',
    effect: { k: 'regen' }, desc: 'Horde units and structures patch themselves up twice as fast.',
  },
  h_haul: {
    name: 'Deep Scoops', faction: 'horde', levels: 1, cost: [150], time: [secs(60)], at: 'warren',
    effect: { k: 'carry' }, desc: 'Crawlers carry 6 ore per trip instead of 5.',
  },

  // ---- Synod
  s_weapons: {
    name: 'Beam Focus', faction: 'synod', ...L3, at: 'archive', effect: { k: 'damage' },
    desc: 'More damage per level: Sentinels +1, Vindicators +2, Harbingers +3.',
  },
  s_armor: {
    name: 'Alloy Frames', faction: 'synod', ...L3, at: 'archive', effect: { k: 'armor' },
    desc: '+1 armor per level for Sentinels, Vindicators and Harbingers.',
  },
  s_shields: {
    name: 'Shield Lattice', faction: 'synod', levels: 2, cost: [150, 225], time: [secs(55), secs(70)], at: 'archive',
    effect: { k: 'shieldArmor' }, desc: '+1 shield armor per level for all Synod units and structures.',
  },
  phase: {
    name: 'Phase Step', faction: 'synod', levels: 1, cost: [125], time: [secs(50)], at: 'archive',
    effect: { k: 'speed', unit: 'vindicator', pct: 25 }, desc: 'Vindicators move 25% faster.',
  },
  lens: {
    name: 'Focusing Lens', faction: 'synod', levels: 1, cost: [150], time: [secs(55)], at: 'archive',
    effect: { k: 'range', unit: 'harbinger' }, desc: 'Harbingers get +1 range.',
  },
  recharge: {
    name: 'Rapid Recharge', faction: 'synod', levels: 1, cost: [125], time: [secs(50)], at: 'archive',
    effect: { k: 'recharge' }, desc: 'Shields start recharging sooner and refill twice as fast.',
  },
  s_haul: {
    name: 'Grav Clamps', faction: 'synod', levels: 1, cost: [150], time: [secs(60)], at: 'sanctum',
    effect: { k: 'carry' }, desc: 'Lifters carry 6 ore per trip instead of 5.',
  },
};

export interface FactionDef {
  id: FactionId;
  name: string;
  tagline: string;
  /** Short lines shown when picking the faction. */
  traits: string[];
  worker: UnitType;
  main: BuildingType;
  supply: BuildingType;
  production: BuildingType;
  defense: BuildingType;
  tech: BuildingType;
  /** Build card order. */
  builds: BuildingType[];
  /** stay: the worker builds until done. consume: the worker becomes the building. warp: it builds itself. */
  build: 'stay' | 'consume' | 'warp';
  repair: boolean;
  regen: boolean;
  shields: boolean;
  /** Units heal while resting near the main or production buildings. */
  medics: boolean;
  army: UnitType[];
  naval: { production: BuildingType; army: UnitType[] };
  air: { production: BuildingType; army: UnitType[] };
}

export const FACTIONS: Record<FactionId, FactionDef> = {
  directorate: {
    id: 'directorate', name: 'Directorate', tagline: 'Disciplined infantry and artillery',
    traits: [
      'Rigs stay on site while they build, and can repair structures.',
      'Medics heal infantry resting near a Command Core or Garrison.',
      'Lancer artillery outranges every defense.',
    ],
    worker: 'rig', main: 'core', supply: 'habitat', production: 'garrison', defense: 'turret', tech: 'forge',
    builds: ['core', 'habitat', 'garrison', 'turret', 'forge'], build: 'stay', repair: true, regen: false, shields: false, medics: true,
    army: ['trooper', 'warden', 'lancer'],
    naval: { production: 'shipyard', army: ['cutter', 'destroyer', 'monitor'] },
    air: { production: 'airfield', army: ['interceptor', 'gunship', 'bomber'] },
  },
  horde: {
    id: 'horde', name: 'Horde', tagline: 'Cheap, fast and many',
    traits: [
      'Crawlers turn into the buildings they make.',
      'Units and structures patch themselves up out of combat.',
      'Cheaper structures, fast and cheap units. Weaker one on one.',
    ],
    worker: 'crawler', main: 'warren', supply: 'den', production: 'pit', defense: 'spiker', tech: 'scrapyard',
    builds: ['warren', 'den', 'pit', 'spiker', 'scrapyard'], build: 'consume', repair: false, regen: true, shields: false, medics: false,
    army: ['raider', 'slinger', 'torcher'],
    naval: { production: 'wharf', army: ['skiff', 'junkboat', 'mortar'] },
    air: { production: 'roost', army: ['buzzer', 'copter', 'blimp'] },
  },
  synod: {
    id: 'synod', name: 'Synod', tagline: 'Few, costly and shielded',
    traits: [
      'Lifters start a warp-in and leave. Structures build themselves.',
      'Shields soak damage first and recharge out of combat.',
      'Structures need a Conduit power field.',
    ],
    worker: 'lifter', main: 'sanctum', supply: 'conduit', production: 'gate', defense: 'bastion', tech: 'archive',
    builds: ['sanctum', 'conduit', 'gate', 'bastion', 'archive'], build: 'warp', repair: false, regen: false, shields: true, medics: false,
    army: ['sentinel', 'vindicator', 'harbinger'],
    naval: { production: 'tidegate', army: ['skimmer', 'tidewall', 'leviathan'] },
    air: { production: 'skygate', army: ['wisp', 'seraph', 'arbiter'] },
  },
};

export const MODES: Record<GameMode, { name: string; desc: string }> = {
  classic: { name: 'Classic', desc: 'Land war. Every faction fields its full ground army.' },
  naval: { name: 'Naval War', desc: 'Each player holds an island. Armies are ships, built at a dock on the coast.' },
  air: { name: 'Air War', desc: 'Armies are aircraft, built at an airfield. Defenses can shoot them down.' },
};
export const MODE_IDS = Object.keys(MODES) as GameMode[];

/** The building that trains a faction's army in this mode. */
export function modeProduction(f: FactionDef, mode: GameMode): BuildingType {
  return mode === 'classic' ? f.production : f[mode].production;
}

export function modeArmy(f: FactionDef, mode: GameMode): UnitType[] {
  return mode === 'classic' ? f.army : f[mode].army;
}

/** Build card for a worker: main, supply, production, defense, tech. */
export function modeBuilds(f: FactionDef, mode: GameMode): BuildingType[] {
  return [f.main, f.supply, modeProduction(f, mode), f.defense, f.tech];
}

/** What a structure requires in this mode: anything that needs the classic production building needs the mode's instead. */
export function requirementFor(type: BuildingType, mode: GameMode): BuildingType | null {
  const def = BUILDINGS[type];
  if (!def.requires) return null;
  const f = FACTIONS[def.faction];
  return def.requires === f.production ? modeProduction(f, mode) : def.requires;
}

/** Unit-specific upgrades only show up in the mode where that unit exists. */
export function upgradeInMode(id: UpgradeId, mode: GameMode): boolean {
  const e = UPGRADES[id].effect;
  if (!('unit' in e)) return true;
  return modeArmy(FACTIONS[UPGRADES[id].faction], mode).includes(e.unit);
}

export function domainOf(t: EntityType): Domain {
  return isUnitType(t) ? UNITS[t].domain : 'ground';
}

export const FACTION_IDS: FactionId[] = ['directorate', 'horde', 'synod'];

export function factionOf(t: UnitType | BuildingType): FactionDef {
  return FACTIONS[isUnitType(t) ? UNITS[t].faction : BUILDINGS[t].faction];
}

export const UPGRADE_IDS = Object.keys(UPGRADES) as UpgradeId[];

export function isUpgrade(item: QueueItem | string): item is UpgradeId {
  return item in UPGRADES;
}

export const UNIT_TYPES = Object.keys(UNITS) as UnitType[];
export const BUILDING_TYPES = Object.keys(BUILDINGS) as BuildingType[];

export function isUnitType(t: EntityType | QueueItem): t is UnitType {
  return t in UNITS;
}

export function isBuildingType(t: EntityType): t is BuildingType {
  return t in BUILDINGS;
}

export function isWorker(t: EntityType): boolean {
  return isUnitType(t) && UNITS[t].worker;
}

export function displayName(t: EntityType): string {
  if (t === 'ore') return 'Ore Deposit';
  return isUnitType(t) ? UNITS[t].name : BUILDINGS[t].name;
}

/** Ore carried per trip, mining time per trip. */
export const CARRY_AMOUNT = 5;
export const MINE_TICKS = secs(2);
export const ORE_MAIN = 1500;
export const ORE_EXPANSION = 1000;
/** Edge gap (sub-units) at which a worker can mine, drop off or start a building. */
export const INTERACT = 112;
/** How far idle units will chase before walking back (sub-units). */
export const LEASH = tiles(10);

/** Synod shields: recharge delay after a hit, and ticks per point of recharge. */
export const SHIELD_DELAY = secs(6);
export const SHIELD_DELAY_FAST = secs(3);
export const SHIELD_EVERY = 12;
/** Horde regeneration: delay after a hit, and ticks per heal step. */
export const REGEN_DELAY = secs(4);
export const REGEN_EVERY = 10;
/** Directorate medics: range around a Command Core or Garrison (sub-units). */
export const MEDIC_RANGE = tiles(9);
