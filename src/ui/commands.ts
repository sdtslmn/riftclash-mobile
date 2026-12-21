import type { Game } from '../game';
import { entityIcon } from '../render/icons';
import { actionIconSvg, upgradeIconSvg } from '../render/shapes';
import { BUILDINGS, FACTIONS, UNITS, UPGRADES, isWorker, modeBuilds, requirementFor, upgradeInMode } from '../sim/defs';
import { hasBuilt } from '../sim/orders';
import { itemCost, level, researching } from '../sim/stats';
import type { BuildingType, Entity, UnitType } from '../sim/types';

export interface CmdButton {
  id: string;
  label: string;
  icon: string;
  tip: string;
  cost?: number;
  supply?: number;
  enabled: boolean;
  active?: boolean;
  /** Draw attention to the button (a choice is expected). */
  pulse?: boolean;
  /** Small corner badge, such as the auto-repeat mark. */
  badge?: string;
  /** Upgrade levels: filled pips for levels researched. */
  pips?: { have: number; max: number };
  run: () => void;
}

const AUTO_ICON = `<svg class="ico" width="40" height="40" viewBox="0 0 40 40"><path d="M29 14a11 11 0 1 0 2 9" fill="none" stroke="#d6dde6" stroke-width="3.5" stroke-linecap="round"/><path d="M24 8l7 6-8 3z" fill="#d6dde6"/><text x="20" y="25" text-anchor="middle" font-size="10" font-weight="700" fill="#4dff88" font-family="system-ui,sans-serif">AUTO</text></svg>`;

function selectedEntities(game: Game): Entity[] {
  const out: Entity[] = [];
  for (const id of game.view.selection) {
    const e = game.state.entities.get(id);
    if (e && !e.dead && e.owner === game.view.player) out.push(e);
  }
  return out;
}

/** Command card for the current selection. */
export function getCommands(game: Game): CmdButton[] {
  const sel = selectedEntities(game);
  if (!sel.length) return [];
  const p = game.view.player;
  const me = game.state.players[p]!;
  const fac = FACTIONS[me.faction];
  const color = game.css[p] ?? '#3d8bff';
  const units = sel.filter((e) => e.kind === 'unit');
  const view = game.view;
  const targeting = (cmd: string): boolean => view.mode?.k === 'target' && view.mode.cmd === cmd;
  const btns: CmdButton[] = [];

  if (units.length) {
    const ids = units.map((u) => u.id);
    btns.push(
      { id: 'attack', label: 'Attack', icon: actionIconSvg('attack'), tip: 'Then tap the map: attack-move there and fight anything on the way, or tap an enemy to attack it.', enabled: true,
        active: targeting('attackMove'), run: () => (view.mode = targeting('attackMove') ? null : { k: 'target', cmd: 'attackMove' }) },
      { id: 'move', label: 'Move', icon: actionIconSvg('move'), tip: 'Then tap the map: move there and ignore enemies. Use it to retreat.', enabled: true,
        active: targeting('move'), run: () => (view.mode = targeting('move') ? null : { k: 'target', cmd: 'move' }) },
      { id: 'stop', label: 'Stop', icon: actionIconSvg('stop'), tip: 'Stop all orders.', enabled: true,
        run: () => game.issue({ t: 'stop', player: p, ids }) },
      { id: 'hold', label: 'Hold', icon: actionIconSvg('hold'), tip: 'Hold position: attack enemies in range without moving.', enabled: true,
        run: () => game.issue({ t: 'hold', player: p, ids }) },
    );
    const workers = units.filter((u) => isWorker(u.type));
    if (workers.length === units.length) {
      const how = fac.build === 'stay' ? ' The Rig stays until it is done.' : fac.build === 'consume' ? ' The Crawler turns into it.' : ' It builds itself.';
      // Most used first: supply and production, then the rest, the main base last.
      const order = modeBuilds(fac, game.state.mode);
      const builds = [order[1]!, order[2]!, order[3]!, order[4]!, order[0]!];
      const buildBtns: CmdButton[] = builds.map((b) => {
        const def = BUILDINGS[b];
        const req = requirementFor(b, game.state.mode);
        const reqOk = !req || hasBuilt(game.state, p, req);
        return {
          id: `b:${b}`, label: def.name, icon: entityIcon(b, color), cost: def.cost,
          tip: `${def.desc}${how}${reqOk ? '' : ` Needs a ${BUILDINGS[req!].name} first.`}`,
          enabled: reqOk && me.ore >= def.cost,
          active: view.mode?.k === 'build' && view.mode.b === b,
          run: () => {
            if (!reqOk) return;
            view.mode = view.mode?.k === 'build' && view.mode.b === b ? null : { k: 'build', b };
          },
        };
      });
      if (fac.repair) {
        buildBtns.push({ id: 'repair', label: 'Repair', icon: actionIconSvg('repair'), tip: 'Then tap a damaged structure, or one nobody is building.',
          enabled: true, active: targeting('repair'), run: () => (view.mode = targeting('repair') ? null : { k: 'target', cmd: 'repair' }) });
      }
      btns.unshift(...buildBtns);
    }
    return btns;
  }

  // Buildings: use the first selected building's type.
  const first = sel[0]!;
  if (!first.built) {
    const ids = sel.filter((b) => !b.built).map((b) => b.id);
    btns.push({ id: 'cancelb', label: 'Cancel', icon: actionIconSvg('cancel'), tip: 'Cancel construction (75% refund).', enabled: true,
      run: () => ids.forEach((id) => game.issue({ t: 'cancelBuilding', player: p, id })) });
    return btns;
  }
  const same = sel.filter((b) => b.type === first.type && b.built);
  const def = BUILDINGS[first.type as BuildingType];
  const picking = view.mode?.k === 'repeat';
  const repeat = same.find((b) => b.repeat)?.repeat ?? null;
  const least = (): Entity => same.reduce((a, b) => (b.prod.length < a.prod.length ? b : a), same[0]!);
  for (const ut of def.trains) {
    const u = UNITS[ut as UnitType];
    btns.push({
      id: `t:${ut}`, label: u.name, icon: entityIcon(ut, color), cost: u.cost, supply: u.supply,
      tip: picking ? `Keep training ${u.name} whenever there is ore and supply.` : u.desc,
      enabled: picking || (me.ore >= u.cost && me.supplyUsed + u.supply <= me.supplyCap),
      pulse: picking, badge: repeat === ut ? 'AUTO' : undefined,
      run: () => {
        if (picking) {
          game.issue({ t: 'repeat', player: p, ids: same.map((b) => b.id), u: ut as UnitType });
          view.mode = null;
          return;
        }
        game.issue({ t: 'train', player: p, id: least().id, u: ut as UnitType });
      },
    });
  }
  if (def.trains.length) {
    btns.push({
      id: 'auto', label: repeat ? 'Auto: on' : 'Auto', icon: AUTO_ICON,
      tip: repeat ? `Training ${UNITS[repeat].name} on repeat. Tap to stop.` : 'Keep one unit type training on repeat. Tap, then pick the unit.',
      enabled: true, active: !!repeat || picking,
      run: () => {
        if (repeat) game.issue({ t: 'repeat', player: p, ids: same.map((b) => b.id), u: null });
        else view.mode = picking ? null : { k: 'repeat' };
      },
    });
  }
  for (const id of def.researches.filter((u) => upgradeInMode(u, game.state.mode))) {
    const up = UPGRADES[id];
    const lv = level(game.state, p, id);
    const maxed = lv >= up.levels;
    const busy = researching(game.state, p, id);
    const cost = maxed ? undefined : itemCost(game.state, p, id);
    const label = up.levels > 1 ? `${up.name} ${Math.min(up.levels, lv + 1)}` : up.name;
    const state = maxed ? ' Fully researched.' : busy ? ' Researching now.' : up.levels > 1 ? ` Level ${lv} of ${up.levels}.` : '';
    btns.push({
      id: `r:${id}`, label, icon: upgradeIconSvg(id), cost, tip: `${up.desc}${state}`,
      enabled: !picking && !maxed && !busy && cost !== undefined && me.ore >= cost,
      pips: up.levels > 1 ? { have: lv, max: up.levels } : maxed ? { have: 1, max: 1 } : undefined,
      run: () => game.issue({ t: 'research', player: p, id: least().id, up: id }),
    });
  }
  if (def.trains.length) {
    btns.push({ id: 'rally', label: 'Rally', icon: actionIconSvg('move'), tip: 'Then tap where new units should gather. Tap ore to send new workers mining.', enabled: !picking,
      active: targeting('rally'), run: () => (view.mode = targeting('rally') ? null : { k: 'target', cmd: 'rally' }) });
  }
  if (def.trains.length || def.researches.length) {
    btns.push({
      id: 'cancelq', label: 'Cancel', icon: actionIconSvg('cancel'), tip: 'Cancel the last item in the queue (full refund).',
      enabled: !picking && same.some((b) => b.prod.length > 0),
      run: () => {
        const b = same.find((s) => s.prod.length > 0);
        if (b) game.issue({ t: 'cancelTrain', player: p, id: b.id, index: -1 });
      },
    });
  }
  return btns;
}
