import type { FactionPick, MapPick } from './net/session';
import type { Difficulty } from './ai/ai';
import type { GameMode } from './sim/types';

export type Quality = 'high' | 'balanced' | 'battery';

export interface Settings {
  quality: Quality;
  /** What a tap on open ground does when combat units are selected. */
  tap: 'attack' | 'move';
  haptics: 'on' | 'off';
  ui: 'small' | 'normal' | 'large';
  /** Remembered "Play now" choices. */
  faction: FactionPick;
  mode: GameMode;
  map: MapPick;
  difficulty: Difficulty;
  /** The gesture guide has been shown once. */
  seenHelp: boolean;
}

const KEY = 'riftclash-mobile.settings';

const DEFAULTS: Settings = {
  quality: 'balanced', tap: 'attack', haptics: 'on', ui: 'normal',
  faction: 'random', mode: 'classic', map: 'random', difficulty: 'easy', seenHelp: false,
};

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    /* storage unavailable or corrupt */
  }
  return { ...DEFAULTS };
}

export const settings: Settings = load();

export function saveSettings(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* storage unavailable */
  }
}

/** Short buzz on phones that support it. */
export function buzz(ms = 12): void {
  if (settings.haptics !== 'on') return;
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* not supported */
  }
}
