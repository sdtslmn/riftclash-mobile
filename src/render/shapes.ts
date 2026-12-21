import type { Graphics } from 'pixi.js';
import { UPGRADES, isUpgrade, type Effect } from '../sim/defs';
import type { EntityType, QueueItem, UpgradeId } from '../sim/types';
import { entityIcon } from './icons';

/** Colours for the four lobby slots: blue, red, green, yellow. */
export const PLAYER_COLORS = [0x3d8bff, 0xff4a3d, 0x3fcf6a, 0xf2c12e];
export const PLAYER_CSS = ['#3d8bff', '#ff4a3d', '#3fcf6a', '#f2c12e'];
export const ORE_COLOR = 0x4fe3ff;

export function shade(color: number, f: number): number {
  const r = Math.min(255, Math.max(0, Math.round(((color >> 16) & 255) * f)));
  const g = Math.min(255, Math.max(0, Math.round(((color >> 8) & 255) * f)));
  const b = Math.min(255, Math.max(0, Math.round((color & 255) * f)));
  return (r << 16) | (g << 8) | b;
}

const OUTLINE = 0x0b0e12;

const PALE = 0xe4e9f0;
const GLOW = 0x7fe8ff;
const VISOR_B = 0x9fe8ff;
const RUST = 0x9a5a2c;
const SCRAP = 0x6f6a62;

type Look = 'steel' | 'scrap' | 'pale';
const LOOK: Partial<Record<EntityType, Look>> = {
  warren: 'scrap', den: 'scrap', pit: 'scrap', spiker: 'scrap', scrapyard: 'scrap', wharf: 'scrap', roost: 'scrap',
  sanctum: 'pale', conduit: 'pale', gate: 'pale', bastion: 'pale', archive: 'pale', tidegate: 'pale', skygate: 'pale',
};

/** Buildings are drawn centered on (0,0) with pixel width w and height h. */
export function drawBuilding(g: Graphics, type: EntityType, color: number, w: number, h: number, built: boolean): void {
  g.clear();
  const hw = w / 2 - 2;
  const hh = h / 2 - 2;
  const m = Math.min(hw, hh);
  const look = LOOK[type] ?? 'steel';
  g.roundRect(-hw + 4, -hh + 5, hw * 2, hh * 2, 7).fill({ color: 0x000000, alpha: 0.3 });
  if (look === 'steel') {
    g.roundRect(-hw, -hh, hw * 2, hh * 2, 6).fill(built ? 0x2b3139 : 0x252a31).stroke({ width: 2, color: OUTLINE });
    g.roundRect(-hw + 3, -hh + 3, hw * 2 - 6, hh * 2 - 6, 4).stroke({ width: 1, color: 0x3d4550 });
  } else if (look === 'scrap') {
    // Packed dirt yard with a ragged plank fence.
    g.roundRect(-hw, -hh, hw * 2, hh * 2, 10).fill(built ? 0x3a2f24 : 0x30271e).stroke({ width: 2, color: OUTLINE });
    for (let x = -hw + 6; x < hw - 4; x += 9) {
      g.rect(x, -hh + 2, 5, 3).fill(0x5a4632);
      g.rect(x + 2, hh - 5, 5, 3).fill(0x5a4632);
    }
  } else {
    g.roundRect(-hw, -hh, hw * 2, hh * 2, 8).fill(built ? 0x4a5463 : 0x3a424e).stroke({ width: 2, color: OUTLINE });
    g.roundRect(-hw + 3, -hh + 3, hw * 2 - 6, hh * 2 - 6, 6).stroke({ width: 1, color: built ? GLOW : 0x5a6b7e, alpha: 0.45 });
  }
  const c = built ? color : shade(color, 0.6);
  switch (type) {
    // ---------------------------------------------------------------- Directorate
    case 'core': {
      g.roundRect(-hw * 0.55, -hh * 0.6, hw * 1.1, hh * 1.2, 6).fill(shade(c, 0.6)).stroke({ width: 2, color: OUTLINE });
      g.roundRect(-hw * 0.32, -hh * 0.35, hw * 0.64, hh * 0.7, 4).fill(c);
      g.circle(0, 0, m * 0.18).fill(0xdfe8f2);
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        g.rect(sx! * hw * 0.85 - 5, sy! * hh * 0.78 - 5, 10, 10).fill(c).stroke({ width: 1, color: OUTLINE });
      }
      break;
    }
    case 'habitat': {
      g.circle(-hw * 0.4, -hh * 0.3, hw * 0.38).fill(shade(c, 0.7)).stroke({ width: 1.5, color: OUTLINE });
      g.circle(hw * 0.35, hh * 0.3, hw * 0.42).fill(c).stroke({ width: 1.5, color: OUTLINE });
      g.circle(hw * 0.35, hh * 0.3, hw * 0.16).fill(0xdfe8f2);
      break;
    }
    case 'garrison': {
      g.rect(-hw * 0.7, -hh * 0.7, hw * 1.4, hh * 0.35).fill(c);
      g.roundRect(-hw * 0.35, -hh * 0.15, hw * 0.7, hh * 0.85, 3).fill(0x161a1f).stroke({ width: 1.5, color: shade(c, 0.8) });
      for (let i = 0; i < 3; i++) {
        const y = hh * (0.05 + i * 0.22);
        g.moveTo(-hw * 0.2, y).lineTo(0, y + hh * 0.1).lineTo(hw * 0.2, y).stroke({ width: 2, color: c });
      }
      g.circle(-hw * 0.72, hh * 0.55, m * 0.13).fill(0xffffff).stroke({ width: 1, color: OUTLINE });
      g.rect(-hw * 0.72 - m * 0.03, hh * 0.55 - m * 0.09, m * 0.06, m * 0.18).fill(0xd9534f);
      g.rect(-hw * 0.72 - m * 0.09, hh * 0.55 - m * 0.03, m * 0.18, m * 0.06).fill(0xd9534f);
      break;
    }
    case 'turret': {
      g.circle(0, 0, m * 0.75).fill(shade(c, 0.55)).stroke({ width: 2, color: OUTLINE });
      g.circle(0, 0, m * 0.45).fill(c);
      break;
    }
    case 'forge': {
      g.roundRect(-hw * 0.82, -hh * 0.62, hw * 0.62, hh * 1.24, 5).fill(0x1d2228).stroke({ width: 1.5, color: OUTLINE });
      g.roundRect(-hw * 0.72, -hh * 0.38, hw * 0.42, hh * 0.76, 4).fill(built ? 0xff8a30 : 0x6b4a2a);
      g.roundRect(-hw * 0.64, -hh * 0.2, hw * 0.26, hh * 0.4, 3).fill(built ? 0xffd27a : 0x6b4a2a);
      g.poly([-hw * 0.1, -hh * 0.35, hw * 0.4, -hh * 0.35, hw * 0.3, -hh * 0.05, hw * 0.18, hh * 0.05, hw * 0.18, hh * 0.4,
        -hw * 0.02, hh * 0.4, -hw * 0.02, hh * 0.05, -hw * 0.14, -hh * 0.05], true).fill(c).stroke({ width: 1.5, color: OUTLINE });
      for (const cy of [-0.4, 0.4]) {
        g.circle(hw * 0.7, hh * cy, m * 0.22).fill(0x3a4048).stroke({ width: 1.5, color: OUTLINE });
        g.circle(hw * 0.7, hh * cy, m * 0.11).fill(0x101317);
      }
      break;
    }

    // ---------------------------------------------------------------- Horde
    case 'warren': {
      // Patchwork dome of scrap plates with a ramp out front and team banners.
      const plates = [RUST, SCRAP, 0x7c4a26, 0x857e72, 0x8a5530, 0x5d5850];
      for (let i = 0; i < 6; i++) {
        const a0 = (i / 6) * Math.PI * 2;
        const a1 = ((i + 1) / 6) * Math.PI * 2;
        g.poly([0, 0, Math.cos(a0) * hw * 0.78, Math.sin(a0) * hh * 0.82, Math.cos((a0 + a1) / 2) * hw * 0.82, Math.sin((a0 + a1) / 2) * hh * 0.86,
          Math.cos(a1) * hw * 0.78, Math.sin(a1) * hh * 0.82], true).fill(built ? plates[i]! : shade(plates[i]!, 0.7)).stroke({ width: 1.5, color: OUTLINE });
      }
      g.circle(0, 0, m * 0.32).fill(0x1f1a15).stroke({ width: 1.5, color: OUTLINE });
      g.circle(0, 0, m * 0.16).fill(built ? 0xff8a3d : 0x5a3a22);
      g.poly([-hw * 0.18, hh * 0.68, hw * 0.18, hh * 0.68, hw * 0.26, hh, -hw * 0.26, hh], true).fill(0x5a4632).stroke({ width: 1, color: OUTLINE });
      for (const sx of [-1, 1]) {
        g.moveTo(sx * hw * 0.86, -hh * 0.86).lineTo(sx * hw * 0.86, -hh * 0.3).stroke({ width: 2, color: 0x2a2018 });
        g.poly([sx * hw * 0.86, -hh * 0.86, sx * hw * 0.86 + sx * 14, -hh * 0.76, sx * hw * 0.86, -hh * 0.64], true).fill(c);
      }
      break;
    }
    case 'den': {
      // Tarp shelter on a pole with patches.
      g.poly([0, -hh * 0.82, hw * 0.84, 0, 0, hh * 0.82, -hw * 0.84, 0], true).fill(shade(c, 0.62)).stroke({ width: 1.5, color: OUTLINE });
      g.poly([0, -hh * 0.82, hw * 0.84, 0, 0, 0], true).fill(c);
      g.poly([0, hh * 0.82, -hw * 0.84, 0, 0, 0], true).fill(shade(c, 0.8));
      g.rect(-hw * 0.4, hh * 0.05, hw * 0.3, hh * 0.24).fill(SCRAP).stroke({ width: 1, color: OUTLINE });
      g.circle(0, 0, m * 0.1).fill(0x3a2f24).stroke({ width: 1, color: OUTLINE });
      break;
    }
    case 'pit': {
      // Fighting ring: sand floor, posts and a team-colour rope.
      g.circle(0, 0, m * 0.86).fill(0x5a4632).stroke({ width: 2, color: OUTLINE });
      g.circle(0, 0, m * 0.68).fill(built ? 0x9a7b52 : 0x6e583a).stroke({ width: 1.5, color: OUTLINE });
      g.circle(0, 0, m * 0.74).stroke({ width: 2.5, color: c });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        g.circle(Math.cos(a) * m * 0.78, Math.sin(a) * m * 0.78, m * 0.07).fill(0x3a2f24).stroke({ width: 1, color: OUTLINE });
      }
      g.moveTo(-m * 0.3, -m * 0.2).lineTo(m * 0.25, m * 0.3).stroke({ width: 2, color: 0x6f6a62 });
      g.moveTo(m * 0.3, -m * 0.25).lineTo(-m * 0.2, m * 0.3).stroke({ width: 2, color: 0x6f6a62 });
      g.rect(-m * 0.16, m * 0.66, m * 0.32, m * 0.22).fill(0x3a2f24);
      break;
    }
    case 'spiker': {
      // Mound of scrap bristling with spikes; the throwing arm turns on top.
      g.circle(0, 0, m * 0.74).fill(shade(RUST, built ? 0.8 : 0.6)).stroke({ width: 2, color: OUTLINE });
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        g.poly([Math.cos(a - 0.12) * m * 0.66, Math.sin(a - 0.12) * m * 0.66, Math.cos(a) * m * 0.98, Math.sin(a) * m * 0.98,
          Math.cos(a + 0.12) * m * 0.66, Math.sin(a + 0.12) * m * 0.66], true).fill(0xb7bec6).stroke({ width: 0.8, color: OUTLINE });
      }
      g.circle(0, 0, m * 0.42).fill(c).stroke({ width: 1.5, color: OUTLINE });
      break;
    }
    case 'scrapyard': {
      // Workshop with a corrugated roof, a crane and a junk pile.
      g.roundRect(-hw * 0.84, -hh * 0.7, hw * 0.96, hh * 1.4, 3).fill(SCRAP).stroke({ width: 1.5, color: OUTLINE });
      for (let x = -hw * 0.78; x < hw * 0.08; x += 6) g.moveTo(x, -hh * 0.66).lineTo(x, hh * 0.66).stroke({ width: 1, color: 0x55514b });
      g.rect(-hw * 0.84, -hh * 0.7, hw * 0.96, hh * 0.2).fill(c);
      for (const [x, y, ww, hh2, col] of [[0.3, 0.1, 0.24, 0.3, RUST], [0.5, -0.3, 0.2, 0.26, 0x857e72], [0.62, 0.3, 0.22, 0.24, 0x5d5850], [0.36, -0.5, 0.16, 0.2, 0x7c4a26]] as const) {
        g.rect(hw * x, hh * y, hw * ww, hh * hh2).fill(col).stroke({ width: 1, color: OUTLINE });
      }
      g.moveTo(-hw * 0.2, hh * 0.5).lineTo(hw * 0.72, -hh * 0.62).stroke({ width: 3, color: built ? 0xf0b429 : 0x7a6020 });
      g.moveTo(hw * 0.72, -hh * 0.62).lineTo(hw * 0.72, -hh * 0.2).stroke({ width: 1, color: 0x2a2a2a });
      g.circle(hw * 0.72, -hh * 0.18, 2.5).fill(0x2a2a2a);
      break;
    }

    // ---------------------------------------------------------------- Synod
    case 'sanctum': {
      // Octagonal platform around a glowing crystal, with four corner pylons.
      const oct: number[] = [];
      for (let i = 0; i < 8; i++) {
        const a = ((i + 0.5) / 8) * Math.PI * 2;
        oct.push(Math.cos(a) * hw * 0.82, Math.sin(a) * hh * 0.86);
      }
      g.poly(oct, true).fill(PALE).stroke({ width: 2, color: OUTLINE });
      g.ellipse(0, 0, hw * 0.52, hh * 0.56).fill(0xc9d2de).stroke({ width: 1.5, color: OUTLINE });
      g.ellipse(0, 0, hw * 0.4, hh * 0.44).stroke({ width: 3, color: c });
      g.poly([0, -m * 0.42, m * 0.26, 0, 0, m * 0.42, -m * 0.26, 0], true).fill(built ? GLOW : 0x4a7d8c).stroke({ width: 1.5, color: 0x2a8fb0 });
      g.poly([0, -m * 0.42, m * 0.1, -m * 0.05, 0, m * 0.12], true).fill({ color: 0xffffff, alpha: 0.6 });
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        g.circle(sx! * hw * 0.82, sy! * hh * 0.78, m * 0.13).fill(0xb7c2d0).stroke({ width: 1.2, color: OUTLINE });
        g.circle(sx! * hw * 0.82, sy! * hh * 0.78, m * 0.06).fill(built ? GLOW : 0x4a7d8c);
      }
      break;
    }
    case 'conduit': {
      g.circle(0, 0, m * 0.82).stroke({ width: 2, color: c, alpha: 0.9 });
      g.poly([0, -m * 0.78, m * 0.5, 0, 0, m * 0.78, -m * 0.5, 0], true).fill(PALE).stroke({ width: 1.5, color: OUTLINE });
      g.poly([0, -m * 0.5, m * 0.26, 0, 0, m * 0.5, -m * 0.26, 0], true).fill(built ? GLOW : 0x4a7d8c);
      g.poly([0, -m * 0.5, m * 0.1, -m * 0.06, 0, m * 0.1], true).fill({ color: 0xffffff, alpha: 0.6 });
      break;
    }
    case 'gate': {
      // Two pillars and a glowing portal between them.
      g.ellipse(0, 0, hw * 0.46, hh * 0.68).fill(built ? 0x1d4a5c : 0x2a333e).stroke({ width: 3, color: c });
      if (built) g.ellipse(0, 0, hw * 0.32, hh * 0.52).fill({ color: GLOW, alpha: 0.55 });
      for (const sx of [-1, 1]) {
        g.roundRect(sx * hw * 0.72 - hw * 0.16, -hh * 0.8, hw * 0.32, hh * 1.6, 6).fill(PALE).stroke({ width: 1.5, color: OUTLINE });
        g.rect(sx * hw * 0.72 - 2, -hh * 0.6, 4, hh * 1.2).fill(built ? GLOW : 0x4a7d8c);
      }
      g.rect(-hw * 0.6, -hh * 0.84, hw * 1.2, hh * 0.14).fill(0xc9d2de).stroke({ width: 1, color: OUTLINE });
      break;
    }
    case 'bastion': {
      const hex: number[] = [];
      for (let i = 0; i < 6; i++) hex.push(Math.cos((i / 6) * Math.PI * 2) * m * 0.86, Math.sin((i / 6) * Math.PI * 2) * m * 0.86);
      g.poly(hex, true).fill(PALE).stroke({ width: 2, color: OUTLINE });
      g.circle(0, 0, m * 0.5).fill(0xc9d2de).stroke({ width: 1.5, color: OUTLINE });
      g.circle(0, 0, m * 0.5).stroke({ width: 2, color: c });
      break;
    }
    case 'archive': {
      // Stacked tiers with glowing glyph panels.
      g.roundRect(-hw * 0.84, -hh * 0.72, hw * 1.68, hh * 1.44, 6).fill(PALE).stroke({ width: 1.5, color: OUTLINE });
      g.roundRect(-hw * 0.6, -hh * 0.48, hw * 1.2, hh * 0.96, 5).fill(0xc9d2de).stroke({ width: 1, color: OUTLINE });
      g.rect(-hw * 0.84, -hh * 0.08, hw * 1.68, hh * 0.16).fill(c);
      for (const x of [-0.45, -0.15, 0.15, 0.45]) {
        g.rect(hw * x - 3, -hh * 0.4, 6, hh * 0.24).fill(built ? GLOW : 0x4a7d8c);
        g.rect(hw * x - 3, hh * 0.16, 6, hh * 0.24).fill(built ? GLOW : 0x4a7d8c);
      }
      g.circle(0, 0, m * 0.2).fill(0xdfe6ee).stroke({ width: 1, color: OUTLINE });
      break;
    }

    // ---------------------------------------------------------------- Docks and airfields
    case 'shipyard': {
      // Slipway with a hull on the stocks and a gantry crane.
      g.roundRect(-hw * 0.78, -hh * 0.5, hw * 1.56, hh * 1.0, 4).fill(0x1d4a5c).stroke({ width: 1.5, color: OUTLINE });
      g.poly([-hw * 0.55, -hh * 0.22, hw * 0.35, -hh * 0.26, hw * 0.6, 0, hw * 0.35, hh * 0.26, -hw * 0.55, hh * 0.22], true).fill(built ? 0x8d98a5 : 0x5d6670).stroke({ width: 1, color: OUTLINE });
      g.rect(-hw * 0.4, -hh * 0.06, hw * 0.7, hh * 0.12).fill(c);
      g.rect(-hw * 0.9, -hh * 0.86, hw * 1.8, hh * 0.18).fill(c).stroke({ width: 1, color: OUTLINE });
      g.moveTo(hw * 0.5, -hh * 0.86).lineTo(hw * 0.5, hh * 0.6).stroke({ width: 3, color: built ? 0xf0b429 : 0x7a6020 });
      g.moveTo(-hw * 0.6, -hh * 0.86).lineTo(-hw * 0.6, hh * 0.6).stroke({ width: 3, color: built ? 0xf0b429 : 0x7a6020 });
      break;
    }
    case 'wharf': {
      // Plank pier, scrap crane and barrels.
      for (let i = 0; i < 6; i++) g.rect(-hw * 0.82 + i * hw * 0.29, -hh * 0.75, hw * 0.25, hh * 1.5).fill(i % 2 ? 0x7a5232 : 0x6b4a2c).stroke({ width: 1, color: 0x3d2a1b });
      g.rect(-hw * 0.82, -hh * 0.75, hw * 1.64, hh * 0.2).fill(c);
      for (const [x, y] of [[-0.55, 0.45], [-0.3, 0.5], [-0.42, 0.2]]) g.circle(hw * x!, hh * y!, m * 0.11).fill(0x8a3a24).stroke({ width: 1, color: OUTLINE });
      g.moveTo(hw * 0.1, hh * 0.6).lineTo(hw * 0.65, -hh * 0.5).stroke({ width: 3, color: built ? RUST : 0x5a3a22 });
      g.moveTo(hw * 0.65, -hh * 0.5).lineTo(hw * 0.65, -hh * 0.1).stroke({ width: 1, color: 0x2a2a2a });
      break;
    }
    case 'tidegate': {
      // Pale arch over a glowing channel.
      g.roundRect(-hw * 0.7, -hh * 0.45, hw * 1.4, hh * 0.9, 6).fill(built ? 0x1d4a5c : 0x2a333e).stroke({ width: 2, color: c });
      if (built) for (let i = 0; i < 3; i++) g.moveTo(-hw * 0.6, -hh * 0.2 + i * hh * 0.2).quadraticCurveTo(0, -hh * 0.3 + i * hh * 0.2, hw * 0.6, -hh * 0.2 + i * hh * 0.2).stroke({ width: 1.5, color: GLOW, alpha: 0.7 });
      for (const sy of [-1, 1]) {
        g.roundRect(-hw * 0.85, sy * hh * 0.7 - hh * 0.14, hw * 1.7, hh * 0.28, 5).fill(PALE).stroke({ width: 1.5, color: OUTLINE });
        g.rect(-hw * 0.6, sy * hh * 0.7 - 2, hw * 1.2, 4).fill(built ? GLOW : 0x4a7d8c);
      }
      break;
    }
    case 'airfield': {
      // Runway with centre markings, a hangar and a control tower.
      g.rect(-hw * 0.95, -hh * 0.2, hw * 1.9, hh * 0.62).fill(0x2a2e34).stroke({ width: 1, color: OUTLINE });
      for (let x = -hw * 0.8; x < hw * 0.8; x += 14) g.rect(x, hh * 0.08, 8, 2).fill(0xdfe6ee);
      g.rect(-hw * 0.95, -hh * 0.2, 6, hh * 0.62).fill(c);
      g.roundRect(-hw * 0.9, -hh * 0.88, hw * 0.9, hh * 0.58, 4).fill(0x5d6670).stroke({ width: 1.5, color: OUTLINE });
      for (let x = -hw * 0.85; x < -hw * 0.05; x += 6) g.moveTo(x, -hh * 0.86).lineTo(x, -hh * 0.32).stroke({ width: 1, color: 0x4a525c });
      g.rect(-hw * 0.9, -hh * 0.88, hw * 0.9, hh * 0.12).fill(c);
      g.circle(hw * 0.6, -hh * 0.6, m * 0.24).fill(0x3a4048).stroke({ width: 1.5, color: OUTLINE });
      g.circle(hw * 0.6, -hh * 0.6, m * 0.13).fill(built ? VISOR_B : 0x3a4048);
      break;
    }
    case 'roost': {
      // Scrap landing pad with a windsock.
      g.circle(0, hh * 0.05, m * 0.72).fill(0x55514b).stroke({ width: 2, color: OUTLINE });
      g.circle(0, hh * 0.05, m * 0.52).stroke({ width: 3, color: c });
      g.moveTo(-m * 0.2, -m * 0.2 + hh * 0.05).lineTo(-m * 0.2, m * 0.25 + hh * 0.05).moveTo(m * 0.2, -m * 0.2 + hh * 0.05).lineTo(m * 0.2, m * 0.25 + hh * 0.05)
        .moveTo(-m * 0.2, hh * 0.05).lineTo(m * 0.2, hh * 0.05).stroke({ width: 3, color: 0xdfe6ee });
      for (const [x, y] of [[-0.75, -0.7], [0.62, 0.62], [-0.7, 0.62]]) g.rect(hw * x!, hh * y!, hw * 0.2, hh * 0.18).fill(RUST).stroke({ width: 1, color: OUTLINE });
      g.moveTo(hw * 0.72, -hh * 0.8).lineTo(hw * 0.72, -hh * 0.35).stroke({ width: 2, color: 0x2a2018 });
      g.poly([hw * 0.72, -hh * 0.8, hw * 0.98, -hh * 0.72, hw * 0.72, -hh * 0.64], true).fill(0xff8a3d);
      break;
    }
    case 'skygate': {
      // Floating ring held up by three pylons.
      g.circle(0, 0, m * 0.78).fill(0xc9d2de).stroke({ width: 2, color: OUTLINE });
      g.circle(0, 0, m * 0.55).stroke({ width: 5, color: built ? GLOW : 0x4a7d8c, alpha: built ? 0.8 : 1 });
      g.circle(0, 0, m * 0.55).stroke({ width: 1.5, color: c });
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 - Math.PI / 2;
        g.circle(Math.cos(a) * m * 0.78, Math.sin(a) * m * 0.78, m * 0.13).fill(PALE).stroke({ width: 1.2, color: OUTLINE });
        g.circle(Math.cos(a) * m * 0.78, Math.sin(a) * m * 0.78, m * 0.06).fill(built ? GLOW : 0x4a7d8c);
      }
      break;
    }
  }
  if (!built) {
    if (look === 'pale') {
      // Warp-in: a shimmering grid.
      for (let x = -hw + 6; x < hw; x += 8) g.moveTo(x, -hh + 2).lineTo(x, hh - 2).stroke({ width: 1, color: GLOW, alpha: 0.35 });
      for (let y = -hh + 6; y < hh; y += 8) g.moveTo(-hw + 2, y).lineTo(hw - 2, y).stroke({ width: 1, color: GLOW, alpha: 0.35 });
    } else {
      const col = look === 'scrap' ? 0x8a6a44 : 0xc8a640;
      for (let x = -hw; x < hw; x += 10) {
        g.moveTo(x, -hh).lineTo(Math.min(hw, x + hh * 2), Math.min(hh, -hh + (Math.min(hw, x + hh * 2) - x))).stroke({ width: 1, color: col, alpha: 0.45 });
      }
    }
  }
}

/** The rotating top of a defense building: Turret barrel, Spike Nest arm or Bastion emitter. */
export function drawTurretBarrel(g: Graphics, color: number, len: number, type: EntityType = 'turret'): void {
  g.clear();
  if (type === 'spiker') {
    g.rect(-len * 0.3, -2.5, len * 1.1, 5).fill(0x5a4632).stroke({ width: 1, color: OUTLINE });
    g.poly([len * 0.8, -5, len * 1.15, 0, len * 0.8, 5], true).fill(0xb7bec6).stroke({ width: 1, color: OUTLINE });
    g.circle(0, 0, 5).fill(shade(color, 1.2)).stroke({ width: 1, color: OUTLINE });
    return;
  }
  if (type === 'bastion') {
    g.poly([0, -6, len, -3, len, 3, 0, 6], true).fill(0xdfe6ee).stroke({ width: 1, color: OUTLINE });
    g.rect(len * 0.35, -4, 3, 8).fill(color);
    g.circle(len, 0, 3.5).fill(GLOW);
    g.circle(0, 0, 6).fill(0xc9d2de).stroke({ width: 1, color: OUTLINE });
    g.circle(0, 0, 3).fill(GLOW);
    return;
  }
  g.rect(0, -3, len, 6).fill(0x1d232b).stroke({ width: 1, color: shade(color, 0.8) });
  g.circle(0, 0, 5).fill(shade(color, 1.3));
}

export function drawOre(g: Graphics, px: number): void {
  g.clear();
  const s = px / 2;
  const crystal = (cx: number, cy: number, hgt: number, wid: number, col: number): void => {
    g.poly([cx, cy - hgt, cx + wid, cy - hgt * 0.3, cx + wid * 0.7, cy + hgt * 0.4, cx - wid * 0.7, cy + hgt * 0.4, cx - wid, cy - hgt * 0.3], true)
      .fill(col).stroke({ width: 1, color: 0x0d3b47 });
    g.poly([cx, cy - hgt, cx + wid * 0.35, cy - hgt * 0.3, cx, cy + hgt * 0.3], true).fill({ color: 0xffffff, alpha: 0.35 });
  };
  g.ellipse(0, s * 0.45, s * 0.85, s * 0.35).fill({ color: 0x000000, alpha: 0.3 });
  crystal(-s * 0.35, s * 0.1, s * 0.6, s * 0.3, 0x2fb7d6);
  crystal(s * 0.38, s * 0.15, s * 0.5, s * 0.28, 0x39c9e6);
  crystal(0, -s * 0.05, s * 0.85, s * 0.36, ORE_COLOR);
}

const ACCENT = { directorate: '#f2c12e', horde: '#ff8a3d', synod: '#7fe8ff' } as const;

/** Upgrade icons, one glyph per kind of effect in the faction's accent colour. */
export function upgradeIconSvg(id: UpgradeId, size = 40): string {
  const ink = '#0b0e12';
  const up = UPGRADES[id];
  const a = ACCENT[up.faction];
  const metal = up.faction === 'synod' ? '#dfe6ee' : up.faction === 'horde' ? '#a39a8c' : '#cfd8e3';
  const glyph: Record<Effect['k'], string> = {
    damage: `<path d="M8 31L24 15" stroke="${metal}" stroke-width="5" stroke-linecap="round"/><path d="M8 31L24 15" stroke="${ink}" stroke-width="1" />
      <path d="M6 25l9 9" stroke="#5d6670" stroke-width="3.4" stroke-linecap="round"/><path d="M26 14l5-5 5 5M26 21l5-5 5 5" stroke="${a}" stroke-width="2.4" fill="none"/>`,
    armor: `<path d="M20 5l12 4v9c0 8-5.5 13-12 16C13.5 31 8 26 8 18V9z" fill="${metal}" stroke="${ink}" stroke-width="1.4"/><path d="M20 10v19" stroke="${a}" stroke-width="2.4"/>`,
    shieldArmor: `<polygon points="20,4 33,11.5 33,26.5 20,34 7,26.5 7,11.5" fill="#1d4a5c" stroke="${a}" stroke-width="2.4"/><polygon points="20,11 27,15 27,23 20,27 13,23 13,15" fill="${a}" opacity=".75"/>`,
    structures: `<rect x="5" y="16" width="22" height="16" fill="#5d6670" stroke="${ink}"/><path d="M5 21h22M5 26h22M11 16v5M19 21v5M11 26v6" stroke="${ink}"/>
      <path d="M29 9l7 2.4v5.4c0 4.6-3 7.6-7 9.2-4-1.6-7-4.6-7-9.2v-5.4z" fill="${metal}" stroke="${ink}"/>`,
    range: `<rect x="4" y="17" width="18" height="6" rx="1.5" fill="${metal}" stroke="${ink}"/><rect x="22" y="18.5" width="10" height="3" fill="#9aa3ad" stroke="${ink}"/>
      <path d="M29 11l6 9-6 9" stroke="${a}" stroke-width="2.6" fill="none"/>`,
    speed: `<path d="M10 9l10 11-10 11M19 9l10 11-10 11" stroke="${a}" stroke-width="3.2" fill="none" stroke-linejoin="round"/><path d="M3 15h5M2 20h6M3 25h5" stroke="${metal}" stroke-width="2" stroke-linecap="round"/>`,
    splash: `<circle cx="18" cy="21" r="8" fill="${a}" stroke="${ink}"/><circle cx="18" cy="21" r="3.5" fill="#fff4cc"/><circle cx="31" cy="11" r="3" fill="${a}"/><circle cx="33" cy="23" r="2.5" fill="${a}"/>
      <circle cx="27" cy="32" r="2.5" fill="${a}"/><circle cx="7" cy="9" r="2" fill="${a}"/>`,
    carry: `<rect x="6" y="15" width="24" height="17" rx="2" fill="#5d4a30" stroke="${ink}"/><path d="M6 21h24" stroke="${ink}"/>
      <polygon points="14,15 18,6 22,15" fill="#4fe3ff" stroke="#0d3b47"/><polygon points="20,15 25,8 28,15" fill="#39c9e6" stroke="#0d3b47"/>
      <path d="M34 23v-9M31 17l3-3 3 3" stroke="${a}" stroke-width="2" fill="none"/>`,
    regen: `<circle cx="20" cy="20" r="14" fill="none" stroke="${a}" stroke-width="2.4" stroke-dasharray="20 6"/><rect x="16.5" y="10" width="7" height="20" rx="1.5" fill="#4dd96b" stroke="${ink}"/>
      <rect x="10" y="16.5" width="20" height="7" rx="1.5" fill="#4dd96b" stroke="${ink}"/>`,
    recharge: `<polygon points="20,4 33,11.5 33,26.5 20,34 7,26.5 7,11.5" fill="#1d4a5c" stroke="${a}" stroke-width="2"/><polygon points="22,8 13,22 19,22 17,32 27,17 21,17" fill="#ffe28a" stroke="${ink}"/>`,
  };
  return `<svg width="${size}" height="${size}" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">${glyph[up.effect.k]}</svg>`;
}

/** Icon for a production queue item. */
export function queueIconSvg(item: QueueItem, color: string, size = 40): string {
  return isUpgrade(item) ? upgradeIconSvg(item, size) : entityIcon(item, color, size);
}

export function actionIconSvg(kind: 'move' | 'stop' | 'hold' | 'attack' | 'gather' | 'return' | 'cancel' | 'repair', size = 40): string {
  const c = '#cfd8e3';
  const body = {
    move: `<path d="M8 20h18M20 12l8 8-8 8" stroke="${c}" stroke-width="3" fill="none"/>`,
    stop: `<rect x="11" y="11" width="18" height="18" rx="2" fill="#d9534f"/>`,
    hold: `<rect x="11" y="10" width="6" height="20" fill="${c}"/><rect x="23" y="10" width="6" height="20" fill="${c}"/>`,
    attack: `<path d="M10 30L28 12M22 10h8v8" stroke="#ff8a5c" stroke-width="3" fill="none"/><path d="M9 25l6 6" stroke="#ff8a5c" stroke-width="3"/>`,
    gather: `<polygon points="20,8 26,16 24,28 16,28 14,16" fill="#4fe3ff"/>`,
    return: `<path d="M28 14H14l5-5M14 14l5 5" stroke="${c}" stroke-width="3" fill="none"/><polygon points="22,22 26,27 24,33 18,33 17,27" fill="#4fe3ff"/>`,
    cancel: `<path d="M12 12l16 16M28 12L12 28" stroke="#d9534f" stroke-width="4"/>`,
    repair: `<path d="M27 7a7 7 0 0 0-7 9L9 27a3 3 0 0 0 4 4l11-11a7 7 0 0 0 9-7l-4 4-4-1-1-4z" fill="#f0b429" stroke="#0b0e12" stroke-width="1.2"/>`,
  }[kind];
  return `<svg width="${size}" height="${size}" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
}
