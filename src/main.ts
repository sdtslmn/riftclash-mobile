import './ui/style.css';
import { SUB, TILE_PX } from './config';
import { Game, type GameListener } from './game';
import { TouchInput } from './input/touch';
import type { MatchConfig } from './match';
import { ClientSession, HostSession, configFromLobby, normalizeCode, type LobbyState, type MatchLink } from './net/session';
import { Renderer } from './render/renderer';
import { PLAYER_CSS } from './render/shapes';
import { BUILDINGS, FACTIONS, MODES, modeProduction } from './sim/defs';
import { MAP_TYPES } from './sim/map';
import type { BuildingType, UnitType } from './sim/types';
import { addBuilding, addUnit } from './sim/world';
import { saveSettings, settings } from './settings';
import { Hud } from './ui/hud';
import { LobbyUI, localLobby } from './ui/lobby';
import { Menus } from './ui/menu';
import { Minimap } from './ui/minimap';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const randomSeed = (): number => Math.floor(Math.random() * 1_000_000);

/** Running inside the Android app shell (Capacitor) rather than a browser. */
const NATIVE = !!(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
const STANDALONE = NATIVE || window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches
  || (navigator as unknown as { standalone?: boolean }).standalone === true;
const portrait = window.matchMedia('(orientation: portrait)');

function applyUiSize(): void {
  document.body.classList.remove('ui-small', 'ui-normal', 'ui-large');
  document.body.classList.add(`ui-${settings.ui}`);
}

/** Browsers only allow fullscreen and orientation lock from a tap, so this runs on "Play". */
async function goFullscreen(): Promise<void> {
  if (STANDALONE) return;
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
  try {
    if (!document.fullscreenElement && el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else if (!document.fullscreenElement && el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
  } catch {
    /* refused or not supported (iPhone Safari): the rotate hint covers it */
  }
  try {
    await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape');
  } catch {
    /* not supported */
  }
}

let wakeLock: { release: () => Promise<void> } | null = null;
async function keepAwake(on: boolean): Promise<void> {
  try {
    if (on && !wakeLock && 'wakeLock' in navigator) {
      wakeLock = await (navigator as unknown as { wakeLock: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock.request('screen');
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    wakeLock = null;
  }
}

async function boot(): Promise<void> {
  applyUiSize();
  const renderer = new Renderer();
  await renderer.init($('stage'));
  renderer.setQuality(settings.quality);

  const hud = new Hud();
  const minimap = new Minimap($('minimap') as HTMLCanvasElement);
  const menus = new Menus();
  const lobby = new LobbyUI();
  const input = new TouchInput(renderer.canvas);
  let game: Game | null = null;
  let session: HostSession | ClientSession | null = null;
  let localState: LobbyState | null = null;

  const listener: GameListener = {
    onEvents(g, events) {
      for (const ev of events) {
        if (ev.k === 'msg' && ev.player === g.local) hud.message(ev.text);
        else if (ev.k === 'alert' && ev.player === g.local) {
          hud.message('We are under attack', 'alert');
          minimap.ping(ev.x, ev.y);
        } else if (ev.k === 'eliminated' && ev.player !== g.local) {
          hud.message(`${g.nameOf(ev.player)} has been eliminated`, 'alert');
        }
      }
    },
    onEnd(g) {
      setTimeout(() => {
        if (game === g) menus.showEnd(g, false);
      }, 1200);
    },
    onEliminated(g) {
      setTimeout(() => {
        if (game === g && !g.ended) menus.showEnd(g, true);
      }, 1000);
    },
    onNotice: (t, k) => hud.message(t, k),
    onChat: (n, c, t) => hud.chat(n, PLAYER_CSS[c] ?? '#ccc', t),
    onClosed(reason) {
      if (game) menus.showEnd(game, false, reason);
    },
  };

  /** Tell the camera how much of each screen edge the HUD covers. */
  const fitInsets = (g: Game): void => {
    const u = $('q-army').offsetWidth || 46;
    const groups = $('groups').getBoundingClientRect();
    const sel = $('selbar').getBoundingClientRect();
    const cam = g.camera;
    cam.topInset = 48;
    cam.leftInset = groups.width ? groups.right + 6 : u * 1.8 + 18;
    cam.rightInset = u * 3 + 24;
    cam.bottomInset = sel.height ? window.innerHeight - sel.top + 6 : u + 18;
  };

  menus.onSettings = (s) => {
    applyUiSize();
    renderer.setQuality(s.quality);
    if (game) fitInsets(game);
  };

  // ---------------------------------------------------------------- chat (online)
  const chatBox = $('chatbox');
  const chatInput = $<HTMLInputElement>('chat-input');
  const hideChat = (): void => {
    chatBox.style.display = 'none';
    chatInput.value = '';
    chatInput.blur();
  };
  const sendChat = (): void => {
    const text = chatInput.value.trim();
    if (text) game?.link?.sendChat(text);
    hideChat();
  };
  chatInput.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') sendChat();
    else if (e.key === 'Escape') hideChat();
  });
  $('chat-send').addEventListener('click', sendChat);
  menus.onChat = () => {
    if (!game?.link) return;
    menus.show(null);
    chatBox.style.display = 'flex';
    chatInput.focus();
  };

  // ---------------------------------------------------------------- matches
  const startGame = (config: MatchConfig, local: number, link: MatchLink | null): void => {
    game?.leave();
    game = new Game(config, local, renderer, listener, link);
    const cw = renderer.canvas.clientWidth || window.innerWidth;
    const ch = renderer.canvas.clientHeight || window.innerHeight;
    game.camera.resize(cw, ch);
    // The HUD must be showing to measure what it covers.
    document.body.classList.add('playing');
    fitInsets(game);
    // Units big enough to tap; pinch out for the wider view.
    game.camera.zoom = Math.min(1.5, Math.max(1, ch / 340));
    const me = game.state.players[local]!;
    game.camera.centerOn((me.startX / SUB) * TILE_PX, (me.startY / SUB) * TILE_PX + TILE_PX);
    input.attach(game);
    hud.bind(game, input);
    minimap.bind(game);
    menus.show(null);
    hideChat();
    history.pushState({ riftclash: 'game' }, '');
    void keepAwake(true);
    const fac = FACTIONS[me.faction];
    const mode = game.state.mode;
    const where = mode === 'classic' ? MAP_TYPES[game.state.mapType].name : `${MODES[mode].name} on ${MAP_TYPES[game.state.mapType].name}`;
    hud.message(`${fac.name} in ${where}. Mine, build a ${BUILDINGS[modeProduction(fac, mode)].name}, destroy every enemy structure.`);
  };

  const toMenu = (status = ''): void => {
    game?.leave();
    game = null;
    input.game = null;
    session?.leave();
    session = null;
    hideChat();
    document.body.classList.remove('playing');
    void keepAwake(false);
    menus.show('main');
    menus.busy(false);
    menus.status(status);
  };

  const rememberChoices = (s: LobbyState): void => {
    settings.faction = s.slots[0]!.faction;
    settings.mode = s.mode;
    settings.map = s.map;
    const bot = s.slots.find((sl) => sl.kind === 'bot');
    if (bot) settings.difficulty = bot.difficulty;
    saveSettings();
  };

  // ---------------------------------------------------------------- single player
  const startLocal = (): void => {
    if (!localState) return;
    rememberChoices(localState);
    void goFullscreen();
    startGame(configFromLobby(localState, false), 0, null);
  };

  menus.onPlayNow = () => {
    const s = localLobby(menus.name, randomSeed());
    s.slots[0]!.faction = settings.faction;
    s.slots[1]!.difficulty = settings.difficulty;
    s.mode = settings.mode;
    s.map = settings.mode === 'naval' ? 'islands' : settings.map;
    localState = s;
    startLocal();
  };

  menus.onPlayBots = () => {
    if (!localState) {
      localState = localLobby(menus.name, randomSeed());
      localState.slots[0]!.faction = settings.faction;
      localState.slots[1]!.difficulty = settings.difficulty;
      localState.mode = settings.mode;
      localState.map = settings.mode === 'naval' ? 'islands' : settings.map;
    }
    localState.slots[0]!.name = menus.name;
    lobby.onChange = (s) => (localState = s);
    lobby.onStart = startLocal;
    lobby.onLeave = () => menus.show('main');
    lobby.onChat = () => {};
    lobby.show('local', localState, 0);
    menus.show('lobby');
  };

  // ---------------------------------------------------------------- hosting
  menus.onHost = async () => {
    menus.busy(true);
    menus.status('Creating a room...');
    const host = new HostSession(menus.name);
    let code: string;
    try {
      code = await host.open();
    } catch (err) {
      menus.status((err as Error).message);
      menus.busy(false);
      return;
    }
    session = host;
    menus.status('');
    host.onLobby = (s) => lobby.update(s, 0);
    host.onChat = (n, c, t) => lobby.addChat(n, c, t);
    host.onNotice = (t) => lobby.setStatus(t);
    lobby.onChange = (s) => host.setLobby(s);
    lobby.onStart = () => {
      const { config, local } = host.start();
      void goFullscreen();
      startGame(config, local, host);
    };
    lobby.onLeave = () => toMenu();
    lobby.onChat = (t) => host.sendChat(t);
    lobby.show('host', host.lobby, 0, code);
    lobby.addChat('', -1, 'Room created. Share the code with your rivals.');
    menus.show('lobby');
  };

  // ---------------------------------------------------------------- joining
  menus.onJoin = async (raw) => {
    const code = normalizeCode(raw);
    if (code.length !== 5) {
      menus.status('Room codes are 5 letters.');
      return;
    }
    menus.busy(true);
    menus.status('Connecting...');
    const client = new ClientSession();
    const you = (s: LobbyState): number => s.slots.findIndex((sl) => sl.peerId === client.id);
    client.onLobby = (s) => lobby.update(s, you(s));
    client.onChat = (n, c, t) => lobby.addChat(n, c, t);
    client.onClosed = (reason) => {
      if (!game) toMenu(reason);
    };
    client.onStart = (config, local) => {
      void goFullscreen();
      startGame(config, local, client);
    };
    try {
      await client.join(code, menus.name);
    } catch (err) {
      menus.status((err as Error).message);
      menus.busy(false);
      return;
    }
    session = client;
    menus.status('');
    lobby.onChange = () => {};
    lobby.onStart = () => {};
    lobby.onLeave = () => toMenu();
    lobby.onChat = (t) => client.sendChat(t);
    lobby.onFaction = (f) => client.pickFaction(f);
    lobby.show('client', client.lobby!, you(client.lobby!), code);
    menus.show('lobby');
  };

  // ---------------------------------------------------------------- pause
  const openPause = (): void => {
    if (!game || game.ended) return;
    if (!game.online) game.paused = true;
    menus.showPause(game.online, hud.rosterHtml());
  };
  const togglePause = (): void => {
    if (!game || game.ended) return;
    if (menus.screen === 'pause') menus.onResume();
    else openPause();
  };
  input.onPause = togglePause;
  $('pause-btn').addEventListener('click', () => {
    if (game && !game.ended && menus.screen === null) openPause();
  });
  menus.onResume = () => {
    if (!game) return;
    if (portrait.matches) return; // still sideways-only; the rotate hint is showing
    game.paused = false;
    menus.show(null);
  };
  menus.onRestart = () => {
    if (game && !game.online) startGame(game.config, game.local, null);
  };
  menus.onQuit = () => toMenu();
  menus.onAgain = () => {
    if (!localState) return;
    localState.seed = randomSeed();
    startLocal();
  };
  menus.onWatch = () => {
    if (!game) return;
    game.spectating = true;
    renderer.revealAll = true;
    menus.show(null);
    hud.message('Watching. The whole map is revealed.');
  };

  // Phones get interrupted: pause single-player games when the app is hidden or held upright.
  portrait.addEventListener('change', () => {
    if (portrait.matches && game && !game.online && !game.ended && menus.screen === null) openPause();
  });

  // The Android back button (and the browser's) opens the menu instead of leaving the game.
  window.addEventListener('popstate', () => {
    if (game && !game.ended && document.body.classList.contains('playing')) {
      history.pushState({ riftclash: 'game' }, '');
      togglePause();
      return;
    }
    const s = menus.screen;
    if (s === 'help' || s === 'settings' || s === 'online') {
      history.pushState({ riftclash: 'menu' }, '');
      menus.show('main');
    }
  });

  // ---------------------------------------------------------------- install (PWA)
  let installEvent: (Event & { prompt: () => Promise<void> }) | null = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e as Event & { prompt: () => Promise<void> };
    menus.setInstallable(true);
  });
  window.addEventListener('appinstalled', () => menus.setInstallable(false));
  menus.onInstall = () => {
    void installEvent?.prompt();
    installEvent = null;
    menus.setInstallable(false);
  };
  if ('serviceWorker' in navigator && import.meta.env.PROD && !NATIVE) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // ---------------------------------------------------------------- minimap, loop
  input.onMarker = (wx, wy, color) => renderer.addMarker(wx, wy, color, performance.now());
  input.onMessage = (t) => hud.message(t);
  minimap.onCenter = (wx, wy) => game?.camera.centerOn(wx, wy);
  minimap.onCommand = (wx, wy) => {
    if (game?.view.selection.length) input.targetCommand('move', wx, wy, false);
  };
  minimap.onTarget = (wx, wy) => {
    const m = game?.view.mode;
    if (!game || !m || m.k !== 'target') return false;
    input.targetCommand(m.cmd, wx, wy, false);
    game.view.mode = null;
    return true;
  };

  renderer.app.ticker.add((ticker) => {
    const now = performance.now();
    if (!game) return;
    const cw = renderer.canvas.clientWidth;
    const ch = renderer.canvas.clientHeight;
    if (cw > 0 && ch > 0 && (cw !== game.camera.viewW || ch !== game.camera.viewH)) {
      fitInsets(game);
      game.camera.resize(cw, ch);
    }
    input.update(ticker.deltaMS, now);
    game.frame(ticker.deltaMS, now);
    hud.update(now);
    minimap.draw(now);
  });

  // Hidden tab or app in the background: single player pauses, online keeps simulating on a
  // timer so one player switching apps does not freeze the game for everyone.
  let hiddenTimer: ReturnType<typeof setInterval> | null = null;
  let hiddenLast = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (game && !game.online && !game.ended && menus.screen === null) openPause();
      if (game?.online) {
        hiddenLast = performance.now();
        hiddenTimer = setInterval(() => {
          const now = performance.now();
          game?.frame(now - hiddenLast, now, 60, false);
          hiddenLast = now;
        }, 200);
      }
    } else {
      if (hiddenTimer) clearInterval(hiddenTimer);
      hiddenTimer = null;
      if (game) void keepAwake(true);
    }
  });

  // Debug and automated-check hooks.
  (window as unknown as { riftclash: unknown }).riftclash = {
    get game() {
      return game;
    },
    get session() {
      return session;
    },
    get input() {
      return input;
    },
    spawn(type: UnitType, owner: number, tx: number, ty: number) {
      if (game && !game.online) return addUnit(game.state, type, owner, tx * SUB + SUB / 2, ty * SUB + SUB / 2).id;
      return 0;
    },
    reveal() {
      if (game && !game.online) renderer.revealAll = true;
    },
    build(type: BuildingType, owner: number, tx: number, ty: number) {
      if (game && !game.online) return addBuilding(game.state, type, owner, tx, ty, true).id;
      return 0;
    },
  };

  history.replaceState({ riftclash: 'menu' }, '');
  menus.show(settings.seenHelp ? 'main' : 'help');
}

void boot();
