import { SUB, TICK_RATE, TILE_PX } from '../config';
import type { Game } from '../game';
import type { TouchInput } from '../input/touch';
import { entityIcon as iconSvg } from '../render/icons';
import { queueIconSvg } from '../render/shapes';
import { BUILDINGS, FACTIONS, UNITS, UPGRADES, displayName, isUpgrade, isWorker } from '../sim/defs';
import { itemTime, level } from '../sim/stats';
import type { BuildingType, Entity, GameState, QueueItem } from '../sim/types';
import { buzz } from '../settings';
import { getCommands, type CmdButton } from './commands';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const HOLD_MS = 420;

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

function fmtTime(ticks: number): string {
  const s = Math.floor(ticks / TICK_RATE);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function itemName(state: GameState, owner: number, item: QueueItem): string {
  if (!isUpgrade(item)) return UNITS[item].name;
  const u = UPGRADES[item];
  return u.levels > 1 ? `${u.name} ${Math.min(u.levels, level(state, owner, item) + 1)}` : u.name;
}

function statusOf(state: GameState, e: Entity): string {
  if (e.kind === 'resource') return `${e.amount} ore left`;
  if (e.kind === 'building') {
    if (!e.built) return `Building: ${Math.floor((e.progress / BUILDINGS[e.type as BuildingType].time) * 100)}%`;
    if (e.prod.length) return `${isUpgrade(e.prod[0]!) ? 'Researching' : 'Training'} ${itemName(state, e.owner, e.prod[0]!)}`;
    if (e.repeat) return `Auto: ${UNITS[e.repeat].name}`;
    if (BUILDINGS[e.type as BuildingType].damage > 0) return e.target ? 'Firing' : 'Watching';
    return 'Idle';
  }
  const o = e.order;
  let s: string;
  if (!o) s = e.target ? 'Fighting' : 'Idle';
  else if (o.k === 'move') s = 'Moving';
  else if (o.k === 'attackMove') s = e.target ? 'Fighting' : 'Advancing';
  else if (o.k === 'attack') s = 'Attacking';
  else if (o.k === 'hold') s = 'Holding';
  else if (o.k === 'build') s = `Going to build ${BUILDINGS[o.b].name}`;
  else if (o.k === 'return') s = 'Returning ore';
  else if (o.k === 'repair') s = e.phase === 1 ? 'Building' : 'Heading out';
  else s = e.phase === 1 ? 'Mining' : e.phase === 2 ? 'Returning ore' : 'Heading to ore';
  return s;
}

/**
 * Tap on release, or hold to show a tip without acting. Buttons on a phone have no
 * hover, so holding is how you read what a button does before using it.
 */
function pressable(el: HTMLElement, onTap: () => void, onHold?: () => void, onEnd?: () => void): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let held = false;
  let down = false;
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    down = true;
    held = false;
    el.classList.add('down');
    if (onHold) {
      timer = setTimeout(() => {
        held = true;
        buzz(8);
        onHold();
      }, HOLD_MS);
    }
  });
  const finish = (fire: boolean): void => {
    if (!down) return;
    down = false;
    el.classList.remove('down');
    if (timer) clearTimeout(timer);
    timer = null;
    if (fire && !held) onTap();
    if (held) onEnd?.();
  };
  el.addEventListener('pointerup', (e) => {
    e.stopPropagation();
    finish(true);
  });
  el.addEventListener('pointercancel', () => finish(false));
  el.addEventListener('pointerleave', () => finish(false));
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}

/** Phone HUD: resources, production bar, quick buttons, selection strip, command card. */
export class Hud {
  private game: Game | null = null;
  private input: TouchInput | null = null;
  private lastPanel = 0;
  private lastSlow = 0;
  private selSig = '';
  private cardSig = '';
  private prodSig = '';
  private bannerSig = '';
  private groupSig = '';
  private buttons: CmdButton[] = [];
  private msgs: { text: string; t: number; kind: string; name?: string; color?: string }[] = [];
  private top = { ore: -1, sup: '', time: '' };
  private prodIds: number[] = [];
  private lastProdTap = { id: 0, t: 0 };
  private lastArmyTap = 0;
  private lastGroupTap = { n: -1, t: 0 };

  constructor() {
    pressable($('q-army'), () => this.selectArmy());
    pressable($('q-idle'), () => this.nextIdle());
    pressable($('q-alert'), () => this.jumpAlert());
    $('groups').innerHTML = [1, 2, 3].map((n) => `<button class="gbtn" data-n="${n}"><b>${n}</b><span></span></button>`).join('');
    $('groups').querySelectorAll<HTMLButtonElement>('.gbtn').forEach((b) => {
      const n = Number(b.dataset.n);
      pressable(b, () => this.groupTap(n), () => this.groupHold(n));
    });
  }

  bind(game: Game, input: TouchInput): void {
    this.game = game;
    this.input = input;
    this.selSig = '';
    this.cardSig = '';
    this.prodSig = '';
    this.bannerSig = '';
    this.groupSig = '';
    this.msgs = [];
    $('messages').innerHTML = '';
    this.top = { ore: -1, sup: '', time: '' };
  }

  message(text: string, kind = 'info'): void {
    const now = performance.now();
    if (this.msgs.some((m) => m.text === text && now - m.t < 1500)) return;
    this.msgs.push({ text, t: now, kind });
    if (this.msgs.length > 3) this.msgs.shift();
    this.renderMessages(now);
  }

  chat(name: string, color: string, text: string): void {
    if (!name) {
      this.message(text);
      return;
    }
    this.msgs.push({ text, t: performance.now() + 4000, kind: 'chat', name, color });
    if (this.msgs.length > 4) this.msgs.shift();
    this.renderMessages(performance.now());
  }

  private renderMessages(now: number): void {
    this.msgs = this.msgs.filter((m) => now - m.t < 3500);
    $('messages').innerHTML = this.msgs
      .map((m) => {
        const op = Math.min(1, (3500 - (now - m.t)) / 700);
        const who = m.name ? `<b style="color:${m.color}">${esc(m.name)}:</b> ` : '';
        return `<div class="msg ${m.kind}" style="opacity:${op}">${who}${esc(m.text)}</div>`;
      })
      .join('');
  }

  /** Player list for the pause menu. */
  rosterHtml(): string {
    const g = this.game;
    if (!g) return '';
    return g.config.players
      .map((p, i) => {
        const st = g.state.players[i]!;
        const status = !st.alive ? 'out' : g.match.isBot(i) && p.kind === 'human' ? 'left, bot playing' : p.kind === 'bot' ? `bot` : i === g.local ? 'you' : '';
        return `<div class="rrow${st.alive ? '' : ' out'}"><i style="background:${g.css[i]}"></i><span class="rname">${esc(p.name)}</span>` +
          `<span class="rfac">${FACTIONS[st.faction].name} · team ${st.team + 1}</span>${status ? `<span class="rstat">${esc(status)}</span>` : ''}</div>`;
      })
      .join('');
  }

  update(now: number): void {
    const g = this.game;
    if (!g) return;
    const me = g.state.players[g.view.player]!;
    if (me.ore !== this.top.ore) {
      $('ore').textContent = String(me.ore);
      this.top.ore = me.ore;
    }
    const sup = `${me.supplyUsed}/${me.supplyCap}`;
    if (sup !== this.top.sup) {
      $('supply').textContent = sup;
      $('supply-box').classList.toggle('blocked', me.supplyUsed >= me.supplyCap && me.supplyCap < 100);
      this.top.sup = sup;
    }
    const time = fmtTime(g.state.tick);
    if (time !== this.top.time) {
      $('clock').textContent = time;
      this.top.time = time;
    }
    if (this.msgs.length) this.renderMessages(now);
    const wait = $('waiting');
    if (g.waiting.length && now - g.waitingSince > 400) {
      wait.textContent = `Waiting for ${g.waiting.map((p) => g.nameOf(p)).join(', ')}...`;
      wait.style.display = 'block';
    } else wait.style.display = 'none';

    const dbg = $('debug');
    if (g.view.debug) {
      dbg.style.display = 'block';
      dbg.textContent = `FPS ${g.fps.toFixed(0)}  sim ${g.simMs.toFixed(2)} ms  x${g.camera.zoom.toFixed(2)}`;
    } else dbg.style.display = 'none';

    this.updateProgress();
    if (now - this.lastPanel >= 100) {
      this.lastPanel = now;
      this.renderSel();
      this.renderCard();
      this.renderBanner();
    }
    if (now - this.lastSlow >= 250) {
      this.lastSlow = now;
      this.renderProd();
      this.renderQuick(now);
      this.renderGroups();
    }
  }

  private selected(): Entity[] {
    const g = this.game!;
    return g.view.selection.map((id) => g.state.entities.get(id)).filter((e): e is Entity => !!e && !e.dead);
  }

  private color(e: Entity): string {
    return e.owner >= 0 ? (this.game!.css[e.owner] ?? '#fff') : '#4fe3ff';
  }

  // ------------------------------------------------------------------ selection strip

  private renderSel(): void {
    const g = this.game!;
    const sel = this.selected();
    const bar = $('selbar');
    let sig: string;
    if (sel.length === 1) {
      const e = sel[0]!;
      sig = `1|${e.id}|${e.hp}|${e.shield}|${statusOf(g.state, e)}|${e.prod.join(',')}|${e.amount}`;
    } else sig = `n|${sel.map((e) => `${e.id}:${Math.ceil((e.hp / e.maxHp) * 6)}`).join(',')}`;
    if (sig === this.selSig) return;
    this.selSig = sig;
    if (!sel.length) {
      bar.className = 'hud empty';
      bar.innerHTML = `<span class="hint">Tap a unit to select it. Hold, then drag, to select a group.</span>`;
      return;
    }
    bar.className = 'hud';
    const clear = `<button class="selx" aria-label="Clear selection">✕</button>`;
    if (sel.length === 1) {
      const e = sel[0]!;
      const hpf = e.maxHp ? e.hp / e.maxHp : 0;
      const shield = e.maxShield > 0 ? `<div class="bar sh"><div style="width:${(e.shield / e.maxShield) * 100}%"></div></div>` : '';
      const hp = e.kind === 'resource' ? '' : `${shield}<div class="bar"><div style="width:${hpf * 100}%"></div></div>`;
      let queue = '';
      if (e.kind === 'building' && e.owner === g.view.player && e.prod.length) {
        queue = `<div class="queue">${e.prod
          .map((u, i) => `<button class="qitem" data-i="${i}">${queueIconSvg(u, this.color(e), 26)}${i === 0 ? '<div class="qprog"><div id="qprog-fill"></div></div>' : ''}</button>`)
          .join('')}</div>`;
      }
      const owner = e.owner >= 0 && e.owner !== g.view.player ? ` <span class="owner" style="color:${g.css[e.owner]}">${esc(g.nameOf(e.owner))}</span>` : '';
      bar.innerHTML = `<div class="one"><div class="portrait">${iconSvg(e.type, this.color(e), 40)}</div>
        <div class="info"><div class="name">${esc(displayName(e.type))}${owner}</div>${hp}
        <div class="sstat">${esc(statusOf(g.state, e))}${e.kind !== 'resource' ? ` · ${e.hp}${e.maxShield ? `+${e.shield}` : ''}` : ''}</div></div>${queue}</div>${clear}`;
      bar.querySelectorAll<HTMLButtonElement>('.qitem').forEach((b) => {
        pressable(b, () => g.issue({ t: 'cancelTrain', player: g.view.player, id: e.id, index: Number(b.dataset.i) }));
      });
    } else {
      const room = Math.max(4, Math.floor((bar.clientWidth - 90) / 38));
      const shown = sel.slice(0, room);
      bar.innerHTML = `<div class="many">${shown
        .map((e) => {
          const f = e.hp / e.maxHp;
          const col = f > 0.6 ? '#4dd96b' : f > 0.3 ? '#f0c040' : '#f05040';
          return `<button class="mini" data-id="${e.id}">${iconSvg(e.type, this.color(e), 28)}<div class="minibar"><div style="width:${f * 100}%;background:${col}"></div></div></button>`;
        })
        .join('')}${sel.length > shown.length ? `<div class="more">+${sel.length - shown.length}</div>` : ''}</div>${clear}`;
      bar.querySelectorAll<HTMLButtonElement>('.mini').forEach((b) => {
        const id = Number(b.dataset.id);
        pressable(b, () => (g.view.selection = [id]), () => (g.view.selection = g.view.selection.filter((x) => x !== id)));
      });
    }
    const x = bar.querySelector<HTMLButtonElement>('.selx');
    if (x) {
      pressable(x, () => {
        g.view.selection = [];
        if (g.view.mode) this.input?.cancelMode();
      });
    }
    this.updateProgress();
  }

  private updateProgress(): void {
    const g = this.game!;
    const fill = document.getElementById('qprog-fill');
    if (fill && g.view.selection.length === 1) {
      const e = g.state.entities.get(g.view.selection[0]!);
      if (e && e.prod.length) fill.style.width = `${(e.prodTime / itemTime(g.state, e.owner, e.prod[0]!)) * 100}%`;
    }
    const chips = $('prodbar').children;
    for (let i = 0; i < this.prodIds.length && i < chips.length; i++) {
      const e = g.state.entities.get(this.prodIds[i]!);
      const bar = chips[i]!.querySelector<HTMLElement>('.cp div');
      if (!e || !bar) continue;
      bar.style.width = e.prod.length ? `${(e.prodTime / itemTime(g.state, e.owner, e.prod[0]!)) * 100}%` : '0%';
    }
  }

  // ------------------------------------------------------------------ command card

  private renderCard(): void {
    const g = this.game!;
    this.buttons = getCommands(g);
    const me = g.state.players[g.view.player]!;
    const sig = this.buttons.map((b) => `${b.id}${b.enabled ? 1 : 0}${b.active ? 1 : 0}${b.pulse ? 1 : 0}${b.badge ?? ''}${b.pips?.have ?? ''}${b.cost ?? ''}`).join('|') + `|${g.view.selection.join(',')}`;
    if (sig === this.cardSig) return;
    this.cardSig = sig;
    const card = $('cmdcard');
    card.classList.toggle('none', !this.buttons.length);
    // Rows of three, first row at the bottom and first button on the right: the most used
    // buttons sit under the right thumb. Each button gets its cell explicitly.
    const rows = Math.ceil(this.buttons.length / 3);
    card.innerHTML = this.buttons
      .map((b, i) => {
        const row = rows - Math.floor(i / 3);
        const col = 3 - (i % 3);
        const pips = b.pips ? `<span class="pips">${Array.from({ length: b.pips.max }, (_, k) => `<i class="${k < b.pips!.have ? 'on' : ''}"></i>`).join('')}</span>` : '';
        const poor = b.cost !== undefined && me.ore < b.cost;
        const foot = b.cost !== undefined ? `<span class="cost${poor ? ' poor' : ''}">${b.cost}</span>` : `<span class="lbl">${esc(b.label)}</span>`;
        const badge = b.badge ? `<span class="cbadge">${esc(b.badge)}</span>` : '';
        const cls = `cmd${b.enabled ? '' : ' disabled'}${b.active ? ' active' : ''}${b.pulse ? ' pulse' : ''}`;
        return `<button class="${cls}" style="grid-row:${row};grid-column:${col}" data-i="${i}" data-cid="${esc(b.id)}">${b.icon}${foot}${badge}${pips}</button>`;
      })
      .join('');
    card.querySelectorAll<HTMLButtonElement>('.cmd').forEach((el) => {
      const b = this.buttons[Number(el.dataset.i)]!;
      pressable(
        el,
        () => {
          if (!b.enabled) {
            this.message(this.whyDisabled(b));
            return;
          }
          buzz(6);
          b.run();
          this.cardSig = '';
          this.renderCard();
        },
        () => this.showTip(el, b),
        () => this.hideTip(),
      );
    });
  }

  private whyDisabled(b: CmdButton): string {
    const g = this.game!;
    const me = g.state.players[g.view.player]!;
    if (b.cost !== undefined && me.ore < b.cost) return `Need ${b.cost - me.ore} more ore`;
    if (b.supply && me.supplyUsed + b.supply > me.supplyCap) return `Not enough supply: build a ${BUILDINGS[FACTIONS[me.faction].supply].name}`;
    return b.tip;
  }

  private showTip(el: HTMLElement, b: CmdButton): void {
    const tip = $('tip');
    const cost = b.cost !== undefined ? `<span class="cost">${b.cost} ore</span>` : '';
    const supply = b.supply ? `<span class="cost">${b.supply} supply</span>` : '';
    tip.innerHTML = `<div class="tt-title">${esc(b.label)} ${cost} ${supply}</div><div>${esc(b.tip)}</div><div class="tt-hint">Release to cancel</div>`;
    tip.style.display = 'block';
    const r = el.getBoundingClientRect();
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    tip.style.left = `${Math.max(8, Math.min(window.innerWidth - tw - 8, r.left - tw - 10))}px`;
    tip.style.top = `${Math.max(8, Math.min(window.innerHeight - th - 8, r.top + r.height / 2 - th / 2))}px`;
  }

  private hideTip(): void {
    $('tip').style.display = 'none';
  }

  // ------------------------------------------------------------------ banner (placing, targeting)

  private renderBanner(): void {
    const g = this.game!;
    const m = g.view.mode;
    const el = $('banner');
    let sig = '';
    let html = '';
    if (m?.k === 'build') {
      const ok = g.view.placement?.ok ?? false;
      sig = `b${m.b}${ok}`;
      html = `<span>${ok ? `Drag the outline, then tap Build` : esc(this.input?.placementProblem() || "Can't build there")}</span>` +
        `<button class="ok${ok ? '' : ' disabled'}" data-a="ok">Build ${esc(BUILDINGS[m.b].name)}</button><button data-a="x">✕</button>`;
    } else if (m?.k === 'target') {
      const what = { attackMove: 'Tap where to attack', move: 'Tap where to move', rally: 'Tap the rally point', gather: 'Tap ore to mine', repair: 'Tap a structure to repair' }[m.cmd];
      sig = `t${m.cmd}`;
      html = `<span>${what}</span><button data-a="x">Cancel</button>`;
    } else if (m?.k === 'repeat') {
      sig = 'r';
      html = `<span>Pick the unit to keep training</span><button data-a="x">Cancel</button>`;
    }
    if (sig === this.bannerSig) return;
    this.bannerSig = sig;
    el.classList.toggle('show', !!sig);
    el.innerHTML = html;
    el.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
      pressable(b, () => {
        if (b.dataset.a === 'ok') this.input?.confirmPlacement();
        else this.input?.cancelMode();
        this.bannerSig = '';
        this.renderBanner();
      });
    });
  }

  // ------------------------------------------------------------------ production bar

  private renderProd(): void {
    const g = this.game!;
    const me = g.view.player;
    const list: Entity[] = [];
    for (const e of g.state.entities.values()) {
      if (e.dead || e.owner !== me || e.kind !== 'building' || !e.built) continue;
      const d = BUILDINGS[e.type as BuildingType];
      if (d.trains.length || d.researches.length) list.push(e);
    }
    const rank = (e: Entity): number => {
      const d = BUILDINGS[e.type as BuildingType];
      return d.main ? 0 : d.trains.length ? 1 : 2;
    };
    list.sort((a, b) => rank(a) - rank(b) || a.id - b.id);
    const room = Math.max(3, Math.floor(($('prodbar').parentElement!.clientWidth * 0.5) / 46));
    const shown = list.slice(0, room);
    const sel = new Set(g.view.selection);
    const sig = shown.map((e) => `${e.id}:${e.prod.length}:${e.prod[0] ?? ''}:${e.repeat ?? ''}:${sel.has(e.id) ? 1 : 0}`).join(',');
    if (sig === this.prodSig) return;
    this.prodSig = sig;
    this.prodIds = shown.map((e) => e.id);
    const bar = $('prodbar');
    bar.innerHTML = shown
      .map((e) => {
        const now = e.prod[0];
        const icon = now ? queueIconSvg(now, this.color(e), 30) : iconSvg(e.type, this.color(e), 30);
        const n = e.prod.length > 1 ? `<b class="cn">${e.prod.length}</b>` : '';
        const auto = e.repeat ? `<b class="ca">↻</b>` : '';
        return `<button class="chip${now ? ' busy' : ''}${sel.has(e.id) ? ' sel' : ''}" data-id="${e.id}">${icon}${n}${auto}<span class="cp"><div></div></span></button>`;
      })
      .join('');
    bar.querySelectorAll<HTMLButtonElement>('.chip').forEach((b) => {
      const id = Number(b.dataset.id);
      pressable(b, () => this.prodTap(id), () => {
        const e = g.state.entities.get(id);
        if (!e) return;
        const q = e.prod.length ? e.prod.map((it) => itemName(g.state, e.owner, it)).join(', ') : 'nothing queued';
        this.message(`${displayName(e.type)}: ${q}`);
      });
    });
  }

  private prodTap(id: number): void {
    const g = this.game!;
    const e = g.state.entities.get(id);
    if (!e || e.dead) return;
    const now = performance.now();
    const dbl = this.lastProdTap.id === id && now - this.lastProdTap.t < 350;
    this.lastProdTap = { id, t: now };
    g.view.selection = [id];
    if (g.view.mode) this.input?.cancelMode();
    if (dbl) g.camera.centerOn((e.x / SUB) * TILE_PX, (e.y / SUB) * TILE_PX);
    this.prodSig = '';
  }

  // ------------------------------------------------------------------ quick buttons and groups

  private renderQuick(now: number): void {
    const g = this.game!;
    let army = 0;
    let idle = 0;
    for (const e of g.state.entities.values()) {
      if (e.dead || e.owner !== g.view.player || e.kind !== 'unit') continue;
      if (isWorker(e.type)) {
        if (!e.order) idle++;
      } else army++;
    }
    $('army-count').textContent = army ? String(army) : '';
    $('idle-count').textContent = idle ? String(idle) : '';
    $('q-idle').classList.toggle('dim', !idle);
    $('q-army').classList.toggle('dim', !army);
    const hot = !!g.lastAlert && g.lastAlertAt > 0 && now - g.lastAlertAt < 6000;
    $('q-alert').classList.toggle('hot', hot);
    $('q-alert').classList.toggle('dim', !g.lastAlert);
  }

  private armyUnits(): Entity[] {
    const g = this.game!;
    return [...g.state.entities.values()].filter((u) => !u.dead && u.owner === g.view.player && u.kind === 'unit' && !isWorker(u.type));
  }

  private selectArmy(): void {
    const g = this.game!;
    const army = this.armyUnits();
    if (!army.length) {
      this.message('No army yet');
      return;
    }
    const now = performance.now();
    g.view.selection = army.map((u) => u.id);
    if (now - this.lastArmyTap < 350) this.centerOn(army);
    this.lastArmyTap = now;
    buzz(6);
  }

  private centerOn(list: Entity[]): void {
    const g = this.game!;
    if (!list.length) return;
    let x = 0;
    let y = 0;
    for (const e of list) {
      x += e.x;
      y += e.y;
    }
    g.camera.centerOn((x / list.length / SUB) * TILE_PX, (y / list.length / SUB) * TILE_PX);
  }

  private nextIdle(): void {
    const g = this.game!;
    const idle = [...g.state.entities.values()].filter((e) => !e.dead && e.owner === g.view.player && isWorker(e.type) && !e.order);
    if (!idle.length) {
      this.message('Every worker is busy');
      return;
    }
    const cur = g.view.selection.length === 1 ? g.view.selection[0] : 0;
    const i = idle.findIndex((w) => w.id === cur);
    const w = idle[(i + 1) % idle.length]!;
    g.view.selection = [w.id];
    this.centerOn([w]);
    buzz(6);
  }

  private jumpAlert(): void {
    const g = this.game!;
    if (!g.lastAlert) {
      this.message('No alerts yet');
      return;
    }
    g.camera.centerOn((g.lastAlert.x / SUB) * TILE_PX, (g.lastAlert.y / SUB) * TILE_PX);
    buzz(6);
  }

  private groupUnits(n: number): number[] {
    const g = this.game!;
    const alive = g.view.groups[n]!.filter((id) => {
      const e = g.state.entities.get(id);
      return !!e && !e.dead;
    });
    g.view.groups[n] = alive;
    return alive;
  }

  private ownSelection(): number[] {
    const g = this.game!;
    return g.view.selection.filter((id) => {
      const e = g.state.entities.get(id);
      return !!e && !e.dead && e.owner === g.view.player;
    });
  }

  private groupTap(n: number): void {
    const g = this.game!;
    const ids = this.groupUnits(n);
    if (!ids.length) {
      const own = this.ownSelection();
      if (!own.length) {
        this.message(`Select units, then tap ${n} to save them as group ${n}`);
        return;
      }
      g.view.groups[n] = own;
      this.message(`Group ${n} saved. Hold ${n} to change it.`);
      buzz(15);
      this.groupSig = '';
      return;
    }
    const now = performance.now();
    g.view.selection = [...ids];
    if (this.lastGroupTap.n === n && now - this.lastGroupTap.t < 350) {
      this.centerOn(ids.map((id) => g.state.entities.get(id)!).filter(Boolean));
    }
    this.lastGroupTap = { n, t: now };
    buzz(6);
  }

  private groupHold(n: number): void {
    const g = this.game!;
    const own = this.ownSelection();
    g.view.groups[n] = own;
    this.message(own.length ? `Group ${n} saved` : `Group ${n} cleared`);
    buzz(15);
    this.groupSig = '';
  }

  private renderGroups(): void {
    const g = this.game!;
    const counts = [1, 2, 3].map((n) => this.groupUnits(n).length);
    const sig = counts.join(',');
    if (sig === this.groupSig) return;
    this.groupSig = sig;
    $('groups').querySelectorAll<HTMLButtonElement>('.gbtn').forEach((b, i) => {
      const c = counts[i]!;
      b.classList.toggle('set', c > 0);
      b.querySelector('span')!.textContent = c ? String(c) : '+';
    });
    void g;
  }
}
