import { VERSION } from '../config';
import type { Game } from '../game';
import { webrtcSupported } from '../net/session';
import { FACTIONS, MODES } from '../sim/defs';
import { saveSettings, settings, type Settings } from '../settings';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

const GESTURES: [string, string, string][] = [
  ['tap', 'Tap a unit or building', 'Select it. Tap the ✕ on the strip at the bottom to clear the selection.'],
  ['tap2', 'Tap the same unit twice', 'Select every unit of that type on screen. Holding a unit does the same.'],
  ['hold', 'Hold, then drag', 'Draw a box to select a group. A green ring fills while you hold. Workers are left out when there is army in the box.'],
  ['tapgo', 'With units selected, tap the map', 'Your army attack-moves there (Settings can change this to a plain move). Tap an enemy to attack it, or tap ore to send workers mining.'],
  ['drag', 'Drag one finger', 'Move the camera. Flick to glide. Tap or drag on the minimap to jump.'],
  ['pinch', 'Pinch with two fingers', 'Zoom in and out.'],
  ['army', 'Army, Idle and Alert buttons', 'Select your whole army (tap twice to look at it), cycle idle workers, or jump to the last attack.'],
  ['groups', 'Groups 1, 2, 3', 'Select units and tap an empty group to save them. Tap to recall, tap twice to look, hold to save the current selection again.'],
  ['bar', 'Production bar at the top', 'Your bases and production buildings. Tap one to give it orders from anywhere, without moving the camera. Tap twice to look at it.'],
  ['build', 'Building', 'Select a worker and tap a structure. Drag the outline into place and tap Build.'],
  ['auto', 'Auto', 'On a base or production building: tap Auto, then pick a unit. It keeps training while you have ore and supply.'],
  ['holdbtn', 'Hold any button', 'Read what it does and what it costs, without using it.'],
];

const GESTURE_ICON: Record<string, string> = {
  tap: '<circle cx="20" cy="20" r="7" fill="#4dff88"/>',
  tap2: '<circle cx="14" cy="20" r="6" fill="#4dff88"/><circle cx="27" cy="20" r="6" fill="#4dff88" opacity="0.6"/>',
  hold: '<circle cx="12" cy="12" r="6" fill="#4dff88"/><rect x="12" y="12" width="20" height="18" fill="none" stroke="#4dff88" stroke-width="2" stroke-dasharray="3 2"/>',
  tapgo: '<path d="M8 30 L30 10" stroke="#ff8a50" stroke-width="3"/><circle cx="30" cy="10" r="5" fill="#ff8a50"/>',
  drag: '<path d="M8 20h24M26 14l6 6-6 6" stroke="#d6dde6" stroke-width="3" fill="none"/>',
  pinch: '<circle cx="11" cy="11" r="5" fill="#d6dde6"/><circle cx="29" cy="29" r="5" fill="#d6dde6"/><path d="M15 15l10 10" stroke="#d6dde6" stroke-width="2" stroke-dasharray="3 2"/>',
  army: '<path d="M9 31 L20 9 L31 31 Z" fill="none" stroke="#d6dde6" stroke-width="3"/>',
  groups: '<text x="20" y="27" text-anchor="middle" font-size="20" font-weight="700" fill="#f2e7a6" font-family="system-ui">1</text>',
  bar: '<rect x="5" y="12" width="9" height="9" fill="#3d8bff"/><rect x="16" y="12" width="9" height="9" fill="#3d8bff"/><rect x="27" y="12" width="9" height="9" fill="#3d8bff"/><rect x="5" y="24" width="9" height="2" fill="#4dff88"/>',
  build: '<rect x="9" y="9" width="22" height="22" fill="none" stroke="#4dff88" stroke-width="3"/>',
  auto: '<path d="M30 15a11 11 0 1 0 1 9" fill="none" stroke="#4dff88" stroke-width="3"/><path d="M25 9l7 6-8 3z" fill="#4dff88"/>',
  holdbtn: '<rect x="8" y="8" width="24" height="24" rx="5" fill="none" stroke="#d6dde6" stroke-width="3"/><circle cx="20" cy="20" r="4" fill="#f2e7a6"/>',
};

export const HELP_HTML = `
<p class="howto">Mine ore with your workers, add supply, then build a production building and an army. Destroy every enemy structure to win.
The Directorate builds with Rigs that stay on site, the Horde turns its Crawlers into buildings and heals itself, and the Synod warps buildings in behind recharging shields.</p>
<div class="gestures">${GESTURES.map(([k, t, d]) => `<div class="gest"><svg viewBox="0 0 40 40" width="40" height="40">${GESTURE_ICON[k]}</svg><div><b>${t}</b><span>${d}</span></div></div>`).join('')}</div>`;

export type Screen = 'main' | 'online' | 'help' | 'settings' | 'lobby' | 'pause' | 'end' | null;

/** Main menu, online, help, settings, pause and end screens. */
export class Menus {
  onPlayNow: () => void = () => {};
  onPlayBots: () => void = () => {};
  onHost: () => void = () => {};
  onJoin: (code: string) => void = () => {};
  onResume: () => void = () => {};
  onRestart: () => void = () => {};
  onQuit: () => void = () => {};
  onAgain: () => void = () => {};
  onWatch: () => void = () => {};
  onChat: () => void = () => {};
  onSettings: (s: Settings) => void = () => {};
  onInstall: () => void = () => {};
  private current: Screen = 'main';
  /** Where help and settings go back to. */
  private back: Screen = 'main';

  constructor() {
    $('version').textContent = `v${VERSION}`;
    $('help-body').innerHTML = HELP_HTML;
    const name = $<HTMLInputElement>('player-name');
    name.value = this.storedName();
    name.onchange = () => this.saveName(name.value);
    $('play-now').onclick = () => this.onPlayNow();
    $('play-bots').onclick = () => this.onPlayBots();
    $('open-online').onclick = () => this.show('online');
    $('online-back').onclick = () => this.show('main');
    $('open-help').onclick = () => this.openHelp('main');
    $('open-settings').onclick = () => this.openSettings('main');
    $('pause-help').onclick = () => this.openHelp('pause');
    $('pause-settings').onclick = () => this.openSettings('pause');
    $('help-back').onclick = () => {
      settings.seenHelp = true;
      saveSettings();
      this.show(this.back);
    };
    $('settings-back').onclick = () => this.show(this.back);
    $('host-game').onclick = () => this.onHost();
    const code = $<HTMLInputElement>('join-code');
    code.oninput = () => (code.value = code.value.toUpperCase().replace(/[^A-Z]/g, ''));
    code.onkeydown = (e) => {
      if (e.key === 'Enter') this.onJoin(code.value);
    };
    $('join-game').onclick = () => this.onJoin(code.value);
    $('resume').onclick = () => this.onResume();
    $('restart').onclick = () => this.onRestart();
    $('quit').onclick = () => this.onQuit();
    $('again').onclick = () => this.onAgain();
    $('tomenu').onclick = () => this.onQuit();
    $('watch').onclick = () => this.onWatch();
    $('pause-chat').onclick = () => this.onChat();
    $('install-btn').onclick = () => this.onInstall();
    this.bindSettings();
    if (!webrtcSupported()) {
      $<HTMLButtonElement>('host-game').disabled = true;
      $<HTMLButtonElement>('join-game').disabled = true;
      this.status('Online play is not available in this browser.');
    }
    this.refreshPlayNow();
  }

  refreshPlayNow(): void {
    const fac = settings.faction === 'random' ? 'Random faction' : FACTIONS[settings.faction].name;
    const diff = { easy: 'Easy', normal: 'Normal', hard: 'Hard' }[settings.difficulty];
    $('play-now-sub').textContent = `1v1 vs ${diff} bot · ${fac} · ${MODES[settings.mode].name}`;
  }

  private bindSettings(): void {
    const groups: [string, keyof Settings][] = [['set-quality', 'quality'], ['set-tap', 'tap'], ['set-haptics', 'haptics'], ['set-ui', 'ui']];
    for (const [id, key] of groups) {
      const box = $(id);
      const mark = (): void => box.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.classList.toggle('on', b.dataset.v === settings[key]));
      box.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
        b.onclick = () => {
          (settings as unknown as Record<string, string>)[key] = b.dataset.v!;
          saveSettings();
          mark();
          this.onSettings(settings);
        };
      });
      mark();
    }
  }

  private openHelp(back: Screen): void {
    this.back = back;
    this.show('help');
  }

  private openSettings(back: Screen): void {
    this.back = back;
    this.show('settings');
  }

  get name(): string {
    const v = $<HTMLInputElement>('player-name').value.trim().slice(0, 20);
    return v || 'Commander';
  }

  get screen(): Screen {
    return this.current;
  }

  private storedName(): string {
    try {
      return localStorage.getItem('riftclash-mobile.name') ?? '';
    } catch {
      return '';
    }
  }

  private saveName(v: string): void {
    try {
      localStorage.setItem('riftclash-mobile.name', v.trim().slice(0, 20));
    } catch {
      /* storage unavailable */
    }
  }

  status(text: string): void {
    $('menu-status').textContent = text;
    $('online-status').textContent = text;
  }

  busy(on: boolean): void {
    for (const id of ['play-now', 'play-bots', 'host-game', 'join-game']) {
      $<HTMLButtonElement>(id).disabled = on || ((id === 'host-game' || id === 'join-game') && !webrtcSupported());
    }
  }

  show(which: Screen): void {
    this.current = which;
    for (const id of ['menu', 'online', 'help', 'settings', 'lobby', 'pause', 'end']) {
      const key = id === 'menu' ? 'main' : id;
      $(id).classList.toggle('hidden', which !== key);
    }
    if (which === 'main') this.refreshPlayNow();
  }

  showPause(online: boolean, roster: string): void {
    $('pause-title').textContent = online ? 'Menu' : 'Paused';
    $('pause-note').textContent = online ? 'The game keeps running while this menu is open.' : '';
    $('resume').textContent = online ? 'Back to game' : 'Resume';
    $('restart').classList.toggle('hidden', online);
    $('pause-chat').classList.toggle('hidden', !online);
    $('quit').textContent = online ? 'Leave game' : 'Quit to menu';
    $('roster').innerHTML = roster;
    this.show('pause');
  }

  /** End of the match, or the local player's elimination while it continues (`ongoing`). */
  showEnd(game: Game, ongoing: boolean, closedReason = ''): void {
    const s = game.state;
    const myTeam = s.players[game.local]!.team;
    const title = $('end-title');
    if (closedReason) {
      title.textContent = 'Disconnected';
      title.className = 'lose';
    } else if (ongoing) {
      title.textContent = 'You were eliminated';
      title.className = 'lose';
    } else if (s.winner === -2) {
      title.textContent = 'Draw';
      title.className = '';
    } else {
      const won = s.winner === myTeam;
      title.textContent = won ? 'Victory' : 'Defeat';
      title.className = won ? 'win' : 'lose';
    }
    const secs = Math.floor(s.tick / 20);
    const time = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    const ps = game.config.players;
    const head = ps.map((p, i) => `<th style="color:${game.css[i]}">${esc(p.name)}${i === game.local ? ' (you)' : ''}</th>`).join('');
    const row = (label: string, f: (i: number) => number): string =>
      `<tr><td>${label}</td>${ps.map((_, i) => `<td>${f(i)}</td>`).join('')}</tr>`;
    const st = (i: number) => s.players[i]!.stats;
    $('end-stats').innerHTML = `${closedReason ? `<p>${esc(closedReason)}</p>` : ''}
      <p class="tag">Game time ${time}</p>
      <div class="scroll"><table class="stats-table"><tr><th></th>${head}</tr>
      ${row('Ore mined', (i) => st(i).oreMined)}${row('Units trained', (i) => st(i).unitsTrained)}
      ${row('Units lost', (i) => st(i).unitsLost)}${row('Structures built', (i) => st(i).buildingsBuilt)}
      ${row('Kills', (i) => st(i).kills)}</table></div>`;
    $('watch').classList.toggle('hidden', !ongoing || !!closedReason);
    $('again').classList.toggle('hidden', ongoing || game.online || !!closedReason);
    $('tomenu').textContent = game.online && ongoing ? 'Leave game' : 'Main menu';
    this.show('end');
  }

  /** Show the install button when the browser offers installing (Android Chrome). */
  setInstallable(on: boolean): void {
    $('install-btn').classList.toggle('hidden', !on);
  }
}
