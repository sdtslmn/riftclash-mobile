import { Container, Graphics } from 'pixi.js';
import { domainOf } from '../sim/defs';
import type { EntityType } from '../sim/types';
import { shade } from './shapes';

/**
 * Top-down unit figures built from vector parts so they stay crisp at any zoom.
 * Every unit faces +x. Parts that animate (boots, tracks, wheels, hover glow,
 * weapon, muzzle flash) are separate children so animation only moves them.
 */
export interface UnitSprite {
  root: Container;
  /** Rotated container holding everything but the shadow. */
  body: Container;
  legs: [Graphics, Graphics] | null;
  /** Two frames that alternate while moving (tracks, wheels or hover glow). */
  treads: [Graphics, Graphics] | null;
  weapon: Container | null;
  flash: Graphics | null;
  cargo: Graphics | null;
  /** How far boots swing (px) and how far the weapon kicks back (px). */
  stride: number;
  recoil: number;
  /** Melee units swing their weapon instead of recoiling. */
  swing: boolean;
  /** Ships: bow wave and wake, shown while moving. */
  wake: Graphics | null;
  /** Helicopters and autogyros: spinning blades. */
  rotor: Graphics | null;
  /** Aircraft fly above everything else. */
  air: boolean;
}

const INK = 0x0b0e12;
const BOOT = 0x262b31;
const GUN = 0x1c2127;
const METAL = 0x8a96a3;
const VISOR = 0x9fe8ff;
const ORE = 0x4fe3ff;
/** Construction-site paint for Directorate machines. */
const SITE = 0xf0b429;
const RUST = 0x9a5a2c;
const SCRAP = 0x6f6a62;
const LEATHER = 0x5c4330;
const PALE = 0xe4e9f0;
const GLOW = 0x7fe8ff;

function boot(g: Graphics, len: number, wid: number, color = BOOT): void {
  g.roundRect(-len / 2, -wid / 2, len, wid, wid * 0.45).fill(color).stroke({ width: 1, color: INK });
}

function helmet(g: Graphics, color: number, r: number, cx: number): void {
  g.circle(cx, 0, r).fill(shade(color, 0.72)).stroke({ width: 1.2, color: INK });
  g.circle(cx - r * 0.2, -r * 0.25, r * 0.5).fill({ color: 0xffffff, alpha: 0.16 });
  g.roundRect(cx + r * 0.45, -r * 0.55, r * 0.38, r * 1.1, r * 0.18).fill({ color: VISOR, alpha: 0.85 });
}

function flashShape(g: Graphics, x: number, y: number, size: number, color: number): void {
  const pts: number[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const rr = i % 2 === 0 ? size : size * 0.45;
    pts.push(x + Math.cos(a) * rr * (i === 0 ? 1.6 : 1), y + Math.sin(a) * rr);
  }
  g.poly(pts, true).fill({ color, alpha: 0.95 });
  g.circle(x, y, size * 0.4).fill(0xffffff);
}

function crystals(g: Graphics, x: number, y: number, s: number): void {
  g.poly([x - s, y + s * 0.6, x - s * 0.4, y - s, x + s * 0.2, y + s * 0.6], true).fill(ORE).stroke({ width: 0.8, color: 0x0d3b47 });
  g.poly([x, y + s * 0.7, x + s * 0.5, y - s * 0.5, x + s, y + s * 0.7], true).fill(0x39c9e6).stroke({ width: 0.8, color: 0x0d3b47 });
}

/** Two-frame caterpillar tracks along both sides. */
function tracks(body: Container, r: number, len: number, inner: number, outer: number): [Graphics, Graphics] {
  const out: Graphics[] = [];
  for (let frame = 0; frame < 2; frame++) {
    const t = new Graphics();
    for (const side of [-1, 1]) {
      const y0 = side > 0 ? r * inner : -r * outer;
      const h = r * (outer - inner);
      t.roundRect(-r * len / 2, y0, r * len, h, h * 0.35).fill(0x22262c).stroke({ width: 1, color: INK });
      for (let x = -r * len / 2 + r * 0.1 + frame * r * 0.12; x < r * len / 2 - r * 0.05; x += r * 0.24) {
        t.rect(x, y0 + h * 0.12, r * 0.07, h * 0.76).fill(0x3b4048);
      }
    }
    t.visible = frame === 0;
    body.addChild(t);
    out.push(t);
  }
  return [out[0]!, out[1]!];
}

/** Two-frame wheels at the given x positions. */
function wheels(body: Container, r: number, xs: number[], y: number, wl: number, ww: number): [Graphics, Graphics] {
  const out: Graphics[] = [];
  for (let frame = 0; frame < 2; frame++) {
    const t = new Graphics();
    for (const x of xs) {
      for (const side of [-1, 1]) {
        const cy = side * r * y;
        t.roundRect(x - r * wl / 2, cy - r * ww / 2, r * wl, r * ww, r * ww * 0.4).fill(0x1d1f22).stroke({ width: 1, color: INK });
        for (let k = 0; k < 3; k++) {
          const tx = x - r * wl / 2 + r * wl * ((k + 0.25 + frame * 0.5) / 3);
          t.rect(tx, cy - r * ww / 2 + 1, r * 0.06, r * ww - 2).fill(0x3a3d42);
        }
      }
    }
    t.visible = frame === 0;
    body.addChild(t);
    out.push(t);
  }
  return [out[0]!, out[1]!];
}

/** Two-frame hover glow under a floating hull. */
function hover(body: Container, r: number, rx: number, ry: number): [Graphics, Graphics] {
  const out: Graphics[] = [];
  for (let frame = 0; frame < 2; frame++) {
    const t = new Graphics();
    const k = frame === 0 ? 1 : 0.82;
    t.ellipse(-r * 0.05, 0, r * rx * k, r * ry * k).fill({ color: GLOW, alpha: 0.18 });
    t.ellipse(-r * 0.05, 0, r * rx * 0.72 * k, r * ry * 0.72 * k).stroke({ width: 1.4, color: GLOW, alpha: 0.55 });
    t.visible = frame === 0;
    body.addChild(t);
    out.push(t);
  }
  return [out[0]!, out[1]!];
}

/** A pointed ship hull facing +x: len and beam are multiples of r. */
function hullShape(g: Graphics, r: number, len: number, beam: number, fill: number, bow = 0.32): void {
  const L = (r * len) / 2;
  const B = (r * beam) / 2;
  g.poly([-L, -B * 0.85, L * (1 - bow), -B, L, 0, L * (1 - bow), B, -L, B * 0.85, -L * 1.04, 0], true).fill(fill).stroke({ width: 1.4, color: INK });
}

function turret(g: Graphics, x: number, y: number, rad: number, barrel: number, fill: number, barrels = 1): void {
  for (let i = 0; i < barrels; i++) {
    const oy = barrels === 1 ? 0 : (i - (barrels - 1) / 2) * rad * 0.7;
    g.roundRect(x, y + oy - rad * 0.16, barrel, rad * 0.32, rad * 0.1).fill(GUN).stroke({ width: 1, color: INK });
  }
  g.circle(x, y, rad).fill(fill).stroke({ width: 1.2, color: INK });
  g.circle(x - rad * 0.25, y - rad * 0.25, rad * 0.35).fill({ color: 0xffffff, alpha: 0.18 });
}

/** Rotor blades (drawn once, spun by the renderer). */
function blades(n: number, len: number, wid: number, col = 0x1a1d22): Graphics {
  const g = new Graphics();
  g.circle(0, 0, len).fill({ color: 0xffffff, alpha: 0.06 });
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    g.poly([c * len - sn * wid, sn * len + c * wid, c * len + sn * wid, sn * len - c * wid, sn * wid, -c * wid, -sn * wid, c * wid], true).fill({ color: col, alpha: 0.75 });
  }
  g.circle(0, 0, wid * 1.4).fill(0x3a3f47).stroke({ width: 1, color: INK });
  return g;
}

export function buildUnitSprite(type: EntityType, color: number, r: number): UnitSprite {
  const root = new Container();
  const domain = domainOf(type);
  const shadow = new Graphics();
  // Aircraft cast a softer shadow further away; ships sit in the water.
  if (domain === 'air') shadow.ellipse(r * 0.9, r * 1.5, r * 0.95, r * 0.7).fill({ color: 0x000000, alpha: 0.2 });
  else if (domain === 'water') shadow.ellipse(1.5, 2.5, r * 1.15, r * 0.7).fill({ color: 0x08202e, alpha: 0.35 });
  else shadow.ellipse(2.5, 3.5, r * 1.05, r * 0.85).fill({ color: 0x000000, alpha: 0.28 });
  root.addChild(shadow);
  const body = new Container();
  root.addChild(body);
  const dark = shade(color, 0.6);
  const mid = shade(color, 0.85);
  const light = shade(color, 1.3);
  const s: UnitSprite = {
    root, body, legs: null, treads: null, weapon: null, flash: null, cargo: null, stride: 0, recoil: 0, swing: false,
    wake: null, rotor: null, air: domain === 'air',
  };
  if (domain === 'water') {
    // Bow wave and a V-shaped wake behind the stern.
    const wk = new Graphics();
    wk.moveTo(r * 1.15, -r * 0.2).quadraticCurveTo(r * 1.3, 0, r * 1.15, r * 0.2).stroke({ width: 2, color: 0xffffff, alpha: 0.7 });
    for (const sd of [-1, 1]) {
      wk.moveTo(-r * 0.9, sd * r * 0.3).lineTo(-r * 2.4, sd * r * 1.0).stroke({ width: 2, color: 0xffffff, alpha: 0.45 });
      wk.moveTo(-r * 1.0, sd * r * 0.15).lineTo(-r * 1.9, sd * r * 0.45).stroke({ width: 1.5, color: 0xffffff, alpha: 0.3 });
    }
    wk.alpha = 0;
    body.addChild(wk);
    s.wake = wk;
  }

  const addLegs = (len: number, wid: number, sep: number, stride: number, col = BOOT): void => {
    const l = new Graphics();
    const rr = new Graphics();
    boot(l, len, wid, col);
    boot(rr, len, wid, col);
    l.position.set(0, -sep);
    rr.position.set(0, sep);
    body.addChild(l, rr);
    s.legs = [l, rr];
    s.stride = stride;
  };
  const addFlash = (x: number, y: number, size: number, col: number): void => {
    const f = new Graphics();
    flashShape(f, x, y, size, col);
    f.visible = false;
    body.addChild(f);
    s.flash = f;
  };
  const weapon = (...parts: Graphics[]): Container => {
    const c = new Container();
    c.addChild(...parts);
    body.addChild(c);
    s.weapon = c;
    return c;
  };

  switch (type) {
    // ================================================================ Directorate
    case 'trooper': {
      addLegs(r * 0.46, r * 0.26, r * 0.28, r * 0.42);
      const torso = new Graphics();
      torso.roundRect(-r * 0.78, -r * 0.4, r * 0.42, r * 0.8, r * 0.12).fill(0x3a4048).stroke({ width: 1, color: INK });
      torso.roundRect(-r * 0.42, -r * 0.78, r * 0.8, r * 1.56, r * 0.4).fill(mid).stroke({ width: 1.2, color: INK });
      torso.roundRect(-r * 0.22, -r * 0.5, r * 0.5, r * 1.0, r * 0.22).fill(color);
      for (const side of [-1, 1]) torso.roundRect(-r * 0.3, side > 0 ? r * 0.46 : -r * 0.74, r * 0.46, r * 0.28, r * 0.12).fill(light);
      body.addChild(torso);
      const w = new Graphics();
      w.moveTo(r * 0.02, r * 0.58).lineTo(r * 0.5, r * 0.16).stroke({ width: r * 0.27, color: dark, cap: 'round' });
      w.moveTo(r * 0.02, -r * 0.58).lineTo(r * 0.88, -r * 0.02).stroke({ width: r * 0.27, color: dark, cap: 'round' });
      w.roundRect(r * 0.22, -r * 0.1, r * 1.3, r * 0.2, r * 0.06).fill(GUN).stroke({ width: 1, color: INK });
      w.rect(r * 0.62, r * 0.08, r * 0.16, r * 0.24).fill(GUN);
      w.circle(r * 0.5, r * 0.16, r * 0.13).fill(BOOT);
      w.circle(r * 0.88, -r * 0.02, r * 0.13).fill(BOOT);
      weapon(w);
      s.recoil = r * 0.22;
      const head = new Graphics();
      helmet(head, color, r * 0.4, -r * 0.02);
      body.addChild(head);
      addFlash(r * 1.62, 0, r * 0.32, 0xffe28a);
      break;
    }
    case 'warden': {
      addLegs(r * 0.5, r * 0.3, r * 0.38, r * 0.3);
      const torso = new Graphics();
      torso.circle(-r * 0.62, -r * 0.25, r * 0.13).fill(0xff9b4a);
      torso.circle(-r * 0.62, r * 0.25, r * 0.13).fill(0xff9b4a);
      torso.roundRect(-r * 0.55, -r * 0.8, r * 1.0, r * 1.6, r * 0.38).fill(dark).stroke({ width: 1.5, color: INK });
      torso.roundRect(-r * 0.3, -r * 0.5, r * 0.65, r * 1.0, r * 0.25).fill(color);
      for (const side of [-1, 1]) {
        torso.roundRect(-r * 0.4, side > 0 ? r * 0.38 : -r * 0.86, r * 0.62, r * 0.48, r * 0.18).fill(light).stroke({ width: 1, color: INK });
      }
      body.addChild(torso);
      const shield = new Graphics();
      const pts: number[] = [];
      const R0 = r * 0.82;
      const R1 = r * 1.05;
      for (let a = -100; a <= -5; a += 8) pts.push(Math.cos((a * Math.PI) / 180) * R1, Math.sin((a * Math.PI) / 180) * R1);
      for (let a = -5; a >= -100; a -= 8) pts.push(Math.cos((a * Math.PI) / 180) * R0, Math.sin((a * Math.PI) / 180) * R0);
      shield.poly(pts, true).fill(METAL).stroke({ width: 1.2, color: INK });
      shield.moveTo(Math.cos(-1.35) * r * 0.94, Math.sin(-1.35) * r * 0.94);
      for (let a = -75; a <= -10; a += 8) shield.lineTo(Math.cos((a * Math.PI) / 180) * r * 0.94, Math.sin((a * Math.PI) / 180) * r * 0.94);
      shield.stroke({ width: 2, color });
      body.addChild(shield);
      const w = new Graphics();
      w.moveTo(0, 0).lineTo(r * 0.9, -r * 0.05).stroke({ width: r * 0.12, color: 0x4a525c, cap: 'round' });
      w.roundRect(r * 0.75, -r * 0.3, r * 0.34, r * 0.5, r * 0.08).fill(0x5d6670).stroke({ width: 1.2, color: INK });
      w.rect(r * 1.06, -r * 0.26, r * 0.06, r * 0.42).fill(light);
      weapon(w).position.set(r * 0.1, r * 0.62);
      s.swing = true;
      const head = new Graphics();
      head.circle(r * 0.05, 0, r * 0.33).fill(shade(color, 0.55)).stroke({ width: 1.2, color: INK });
      head.rect(r * 0.24, -r * 0.2, r * 0.07, r * 0.4).fill(VISOR);
      body.addChild(head);
      break;
    }
    case 'lancer': {
      addLegs(r * 0.48, r * 0.26, r * 0.34, r * 0.34);
      const torso = new Graphics();
      torso.roundRect(-r * 0.98, -r * 0.46, r * 0.52, r * 0.92, r * 0.14).fill(0x343a42).stroke({ width: 1, color: INK });
      torso.circle(-r * 0.72, 0, r * 0.2).fill(0xffa040);
      torso.circle(-r * 0.72, 0, r * 0.1).fill(0xfff0c0);
      torso.ellipse(0, 0, r * 0.5, r * 0.72).fill(mid).stroke({ width: 1.2, color: INK });
      torso.ellipse(r * 0.08, -r * 0.08, r * 0.28, r * 0.42).fill(color);
      torso.circle(-r * 0.05, -r * 0.6, r * 0.24).fill(light).stroke({ width: 1, color: INK });
      body.addChild(torso);
      const w = new Graphics();
      w.moveTo(0, -r * 0.58).lineTo(r * 0.55, r * 0.22).stroke({ width: r * 0.2, color: dark, cap: 'round' });
      w.roundRect(-r * 0.55, r * 0.18, r * 2.15, r * 0.32, r * 0.08).fill(0x262b32).stroke({ width: 1.2, color: INK });
      for (const x of [0.15, 0.55, 0.95]) w.rect(r * x, r * 0.14, r * 0.12, r * 0.4).fill(light);
      w.rect(r * 1.45, r * 0.22, r * 0.15, r * 0.24).fill(0xffa040);
      weapon(w);
      s.recoil = r * 0.35;
      const head = new Graphics();
      helmet(head, color, r * 0.34, -r * 0.02);
      body.addChild(head);
      addFlash(r * 1.75, r * 0.34, r * 0.42, 0xffa040);
      break;
    }
    case 'rig': {
      // Tracked loader-dozer in site yellow; the bucket digs, carries ore and is its weapon.
      s.treads = tracks(body, r, 1.85, 0.52, 0.98);
      s.stride = 1;
      const chassis = new Graphics();
      chassis.roundRect(-r * 0.9, -r * 0.56, r * 1.5, r * 1.12, r * 0.16).fill(SITE).stroke({ width: 1.2, color: INK });
      // Engine deck with hazard stripes and an exhaust stack.
      chassis.roundRect(-r * 0.84, -r * 0.34, r * 0.36, r * 0.68, r * 0.08).fill(0x30343a).stroke({ width: 1, color: INK });
      for (let i = 0; i < 3; i++) chassis.rect(-r * 0.8, -r * 0.28 + i * r * 0.2, r * 0.28, r * 0.08).fill(0x4a4f57);
      // Hazard stripes along the rear edge.
      for (let i = 0; i < 4; i++) chassis.poly([-r * 0.9, -r * 0.56 + i * r * 0.28, -r * 0.9, -r * 0.42 + i * r * 0.28, -r * 0.84, -r * 0.48 + i * r * 0.28], true).fill(0x1a1a1a);
      chassis.circle(-r * 0.36, -r * 0.4, r * 0.1).fill(0x15181c).stroke({ width: 1, color: INK });
      // Cab: team colour roof over tinted glass.
      chassis.roundRect(-r * 0.24, -r * 0.32, r * 0.56, r * 0.64, r * 0.14).fill(0x1f2328).stroke({ width: 1, color: INK });
      chassis.roundRect(-r * 0.18, -r * 0.26, r * 0.4, r * 0.52, r * 0.1).fill(color);
      chassis.roundRect(r * 0.22, -r * 0.24, r * 0.08, r * 0.48, r * 0.04).fill({ color: VISOR, alpha: 0.9 });
      chassis.rect(-r * 0.14, -r * 0.06, r * 0.3, r * 0.12).fill(light);
      chassis.circle(r * 0.5, -r * 0.42, r * 0.08).fill(0xffd34a);
      chassis.circle(r * 0.5, r * 0.42, r * 0.08).fill(0xffd34a);
      body.addChild(chassis);
      const arms = new Graphics();
      for (const side of [-1, 1]) arms.moveTo(r * 0.2, side * r * 0.5).lineTo(r * 0.92, side * r * 0.62).stroke({ width: r * 0.14, color: shade(SITE, 0.75), cap: 'round' });
      const bucket = new Graphics();
      bucket.roundRect(r * 0.86, -r * 0.88, r * 0.42, r * 1.76, r * 0.1).fill(SITE).stroke({ width: 1.2, color: INK });
      bucket.roundRect(r * 0.92, -r * 0.78, r * 0.24, r * 1.56, r * 0.06).fill(0x2e3238);
      for (let i = 0; i < 5; i++) bucket.poly([r * 1.28, -r * 0.8 + i * r * 0.38, r * 1.42, -r * 0.7 + i * r * 0.38, r * 1.28, -r * 0.6 + i * r * 0.38], true).fill(0xaeb6bf);
      const cargo = new Graphics();
      crystals(cargo, r * 1.04, -r * 0.3, r * 0.22);
      crystals(cargo, r * 1.04, r * 0.32, r * 0.2);
      cargo.visible = false;
      s.cargo = cargo;
      weapon(arms, bucket, cargo);
      s.recoil = r * 0.18;
      break;
    }

    // ================================================================ Horde
    case 'crawler': {
      // Scrap-built wheel loader with a dump bed behind the cab.
      s.treads = wheels(body, r, [-r * 0.52, r * 0.38], 0.78, 0.52, 0.34);
      s.stride = 1;
      const hull = new Graphics();
      hull.roundRect(-r * 0.96, -r * 0.6, r * 1.62, r * 1.2, r * 0.12).fill(RUST).stroke({ width: 1.2, color: INK });
      // Dump bed with planks; ore shows here when loaded.
      hull.roundRect(-r * 0.9, -r * 0.5, r * 0.82, r * 1.0, r * 0.06).fill(0x3d2a1b).stroke({ width: 1, color: INK });
      for (let i = 1; i < 4; i++) hull.moveTo(-r * 0.9 + i * r * 0.2, -r * 0.48).lineTo(-r * 0.9 + i * r * 0.2, r * 0.48).stroke({ width: 1, color: 0x2a1c12 });
      // Bolted patches.
      hull.rect(r * 0.06, r * 0.32, r * 0.3, r * 0.22).fill(SCRAP).stroke({ width: 0.8, color: INK });
      hull.rect(-r * 0.2, -r * 0.6, r * 0.24, r * 0.14).fill(0x7c4a26);
      for (const [x, y] of [[0.1, 0.36], [0.3, 0.36], [0.1, 0.5], [0.3, 0.5]]) hull.circle(r * x!, r * y!, r * 0.03).fill(0x2a2a2a);
      // Cab with a patched team-colour tarp.
      hull.roundRect(-r * 0.02, -r * 0.4, r * 0.56, r * 0.66, r * 0.1).fill(0x24221f).stroke({ width: 1, color: INK });
      hull.poly([r * 0.02, -r * 0.36, r * 0.48, -r * 0.4, r * 0.44, r * 0.2, r * 0.04, r * 0.24], true).fill(color);
      hull.rect(r * 0.12, -r * 0.2, r * 0.18, r * 0.16).fill(dark);
      hull.roundRect(r * 0.44, -r * 0.32, r * 0.08, r * 0.5, r * 0.03).fill({ color: 0xc9e7d9, alpha: 0.8 });
      // Exhaust pipe sticking out.
      hull.circle(-r * 0.04, -r * 0.5, r * 0.1).fill(0x1a1a1a).stroke({ width: 1, color: INK });
      body.addChild(hull);
      const cargo = new Graphics();
      crystals(cargo, -r * 0.6, -r * 0.12, r * 0.2);
      crystals(cargo, -r * 0.34, r * 0.18, r * 0.2);
      cargo.visible = false;
      body.addChild(cargo);
      s.cargo = cargo;
      const arm = new Graphics();
      arm.moveTo(r * 0.5, 0).lineTo(r * 0.95, 0).stroke({ width: r * 0.2, color: shade(RUST, 0.7), cap: 'round' });
      arm.poly([r * 0.86, -r * 0.62, r * 1.26, -r * 0.7, r * 1.32, r * 0.7, r * 0.86, r * 0.62], true).fill(SCRAP).stroke({ width: 1.2, color: INK });
      arm.moveTo(r * 0.96, -r * 0.5).lineTo(r * 1.0, r * 0.5).stroke({ width: 1, color: 0x4a4640 });
      for (let i = 0; i < 4; i++) arm.poly([r * 1.3, -r * 0.6 + i * r * 0.36, r * 1.44, -r * 0.48 + i * r * 0.36, r * 1.3, -r * 0.38 + i * r * 0.36], true).fill(0x9a958c);
      weapon(arm);
      s.recoil = r * 0.18;
      break;
    }
    case 'raider': {
      addLegs(r * 0.46, r * 0.25, r * 0.28, r * 0.5, 0x3a2c20);
      const torso = new Graphics();
      torso.roundRect(-r * 0.4, -r * 0.74, r * 0.74, r * 1.48, r * 0.36).fill(LEATHER).stroke({ width: 1.2, color: INK });
      // Team-colour rag across the chest, scrap pauldron on the left.
      torso.poly([-r * 0.3, -r * 0.62, -r * 0.08, -r * 0.7, r * 0.26, r * 0.5, r * 0.04, r * 0.62], true).fill(color);
      torso.roundRect(-r * 0.46, -r * 0.92, r * 0.66, r * 0.42, r * 0.12).fill(SCRAP).stroke({ width: 1, color: INK });
      for (const x of [-0.32, -0.12, 0.06]) torso.circle(r * x, -r * 0.71, r * 0.035).fill(0x2a2a2a);
      torso.circle(-r * 0.2, r * 0.58, r * 0.16).fill(0x7c4a26).stroke({ width: 1, color: INK });
      body.addChild(torso);
      // Cleaver in the right hand, swung on attack.
      const w = new Graphics();
      w.moveTo(0, 0).lineTo(r * 0.55, r * 0.02).stroke({ width: r * 0.14, color: 0x6b4a32, cap: 'round' });
      w.poly([r * 0.52, -r * 0.1, r * 1.12, -r * 0.24, r * 1.18, r * 0.12, r * 0.52, r * 0.16], true).fill(0xb7bec6).stroke({ width: 1, color: INK });
      w.moveTo(r * 0.6, r * 0.12).lineTo(r * 1.14, r * 0.06).stroke({ width: 1, color: 0xffffff, alpha: 0.6 });
      weapon(w).position.set(r * 0.05, r * 0.5);
      s.swing = true;
      // Spiked helmet with a team-colour crest.
      const head = new Graphics();
      head.circle(r * 0.02, 0, r * 0.32).fill(0x3b3632).stroke({ width: 1.2, color: INK });
      head.roundRect(-r * 0.3, -r * 0.07, r * 0.62, r * 0.14, r * 0.05).fill(color);
      for (const a of [-2.3, -1.6, 1.6, 2.3]) head.poly([Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3 - r * 0.05, Math.cos(a) * r * 0.48, Math.sin(a) * r * 0.48, Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3 + r * 0.05], true).fill(0xaeb6bf);
      head.rect(r * 0.22, -r * 0.16, r * 0.08, r * 0.32).fill(0xff8a3d);
      body.addChild(head);
      break;
    }
    case 'slinger': {
      addLegs(r * 0.46, r * 0.25, r * 0.3, r * 0.45, 0x3a2c20);
      const torso = new Graphics();
      // Backpack full of scrap ammunition.
      torso.roundRect(-r * 0.9, -r * 0.42, r * 0.46, r * 0.84, r * 0.12).fill(0x4a3a2a).stroke({ width: 1, color: INK });
      torso.rect(-r * 0.84, -r * 0.3, r * 0.16, r * 0.2).fill(SCRAP);
      torso.rect(-r * 0.64, r * 0.06, r * 0.16, r * 0.22).fill(0x8a8378);
      torso.circle(-r * 0.74, r * 0.24, r * 0.08).fill(0x5d5850);
      // Cloak.
      torso.poly([-r * 0.5, -r * 0.7, r * 0.3, -r * 0.62, r * 0.36, r * 0.62, -r * 0.5, r * 0.7, -r * 0.6, 0], true).fill(shade(color, 0.5)).stroke({ width: 1.2, color: INK });
      torso.poly([-r * 0.36, -r * 0.5, r * 0.18, -r * 0.44, r * 0.22, r * 0.44, -r * 0.36, r * 0.5], true).fill(mid);
      body.addChild(torso);
      // Pipe launcher wrapped in team-colour tape.
      const w = new Graphics();
      w.moveTo(r * 0.0, r * 0.52).lineTo(r * 0.48, r * 0.14).stroke({ width: r * 0.22, color: dark, cap: 'round' });
      w.moveTo(r * 0.0, -r * 0.52).lineTo(r * 0.6, -r * 0.06).stroke({ width: r * 0.22, color: dark, cap: 'round' });
      w.roundRect(r * 0.08, -r * 0.16, r * 1.38, r * 0.3, r * 0.1).fill(0x55514b).stroke({ width: 1, color: INK });
      w.rect(r * 0.5, -r * 0.18, r * 0.12, r * 0.34).fill(color);
      w.rect(r * 0.86, -r * 0.18, r * 0.12, r * 0.34).fill(color);
      w.circle(r * 1.46, -r * 0.01, r * 0.12).fill(0x1a1a1a);
      weapon(w);
      s.recoil = r * 0.26;
      // Hood.
      const head = new Graphics();
      head.circle(-r * 0.02, 0, r * 0.34).fill(shade(color, 0.42)).stroke({ width: 1.2, color: INK });
      head.ellipse(r * 0.14, 0, r * 0.16, r * 0.22).fill(0x1b1712);
      head.circle(r * 0.2, -r * 0.08, r * 0.04).fill(0xffb35a);
      head.circle(r * 0.2, r * 0.08, r * 0.04).fill(0xffb35a);
      body.addChild(head);
      addFlash(r * 1.6, 0, r * 0.3, 0xffc070);
      break;
    }
    case 'torcher': {
      addLegs(r * 0.5, r * 0.3, r * 0.38, r * 0.3, 0x3a2c20);
      const torso = new Graphics();
      // Twin fuel tanks on the back.
      for (const y of [-0.3, 0.3]) {
        torso.roundRect(-r * 1.02, r * y - r * 0.2, r * 0.56, r * 0.4, r * 0.18).fill(0xb8402a).stroke({ width: 1, color: INK });
        torso.rect(-r * 0.9, r * y - r * 0.2, r * 0.08, r * 0.4).fill(0x7a2a1c);
      }
      torso.roundRect(-r * 0.58, -r * 0.84, r * 1.06, r * 1.68, r * 0.36).fill(0x4f4a44).stroke({ width: 1.5, color: INK });
      torso.roundRect(-r * 0.34, -r * 0.52, r * 0.66, r * 1.04, r * 0.24).fill(color);
      for (const side of [-1, 1]) {
        torso.roundRect(-r * 0.44, side > 0 ? r * 0.4 : -r * 0.9, r * 0.66, r * 0.5, r * 0.16).fill(SCRAP).stroke({ width: 1, color: INK });
      }
      torso.rect(-r * 0.12, -r * 0.5, r * 0.08, r * 1.0).fill(0x3a3632);
      body.addChild(torso);
      const w = new Graphics();
      w.moveTo(-r * 0.4, r * 0.3).lineTo(r * 0.3, r * 0.42).stroke({ width: r * 0.1, color: 0x2a2a2a });
      w.roundRect(r * 0.1, r * 0.22, r * 1.1, r * 0.32, r * 0.1).fill(0x3a3d42).stroke({ width: 1, color: INK });
      w.roundRect(r * 1.08, r * 0.18, r * 0.26, r * 0.4, r * 0.08).fill(0x6b6e74).stroke({ width: 1, color: INK });
      w.circle(r * 1.38, r * 0.38, r * 0.07).fill(0x7fd4ff);
      weapon(w);
      s.recoil = r * 0.12;
      // Gas mask.
      const head = new Graphics();
      head.circle(r * 0.04, 0, r * 0.34).fill(0x2d2b29).stroke({ width: 1.2, color: INK });
      head.circle(r * 0.24, -r * 0.14, r * 0.1).fill(0x55514b).stroke({ width: 0.8, color: INK });
      head.circle(r * 0.24, r * 0.14, r * 0.1).fill(0x55514b).stroke({ width: 0.8, color: INK });
      head.rect(r * 0.08, -r * 0.24, r * 0.1, r * 0.12).fill({ color: 0xffb35a, alpha: 0.85 });
      head.rect(r * 0.08, r * 0.12, r * 0.1, r * 0.12).fill({ color: 0xffb35a, alpha: 0.85 });
      body.addChild(head);
      // Flame cone instead of a muzzle flash.
      const f = new Graphics();
      f.poly([r * 1.36, r * 0.3, r * 2.6, r * 0.0, r * 2.9, r * 0.38, r * 2.6, r * 0.76], true).fill({ color: 0xff7a1a, alpha: 0.75 });
      f.poly([r * 1.36, r * 0.34, r * 2.2, r * 0.2, r * 2.36, r * 0.38, r * 2.2, r * 0.56], true).fill({ color: 0xffe08a, alpha: 0.9 });
      f.visible = false;
      body.addChild(f);
      s.flash = f;
      break;
    }

    // ================================================================ Synod
    case 'lifter': {
      // Hover loader: pale hull, glowing pad, twin forks that carry the ore.
      s.treads = hover(body, r, 1.0, 0.85);
      s.stride = 1;
      const hull = new Graphics();
      hull.roundRect(-r * 0.86, -r * 0.6, r * 1.36, r * 1.2, r * 0.5).fill(PALE).stroke({ width: 1.2, color: INK });
      hull.roundRect(-r * 0.7, -r * 0.16, r * 1.1, r * 0.32, r * 0.14).fill(color);
      hull.ellipse(-r * 0.22, 0, r * 0.3, r * 0.3).fill(0x2a3442).stroke({ width: 1, color: INK });
      hull.ellipse(-r * 0.16, -r * 0.06, r * 0.18, r * 0.16).fill({ color: GLOW, alpha: 0.9 });
      for (const side of [-1, 1]) {
        hull.roundRect(-r * 0.98, side * r * 0.4 - r * 0.12, r * 0.3, r * 0.24, r * 0.08).fill(0xb7c2d0).stroke({ width: 1, color: INK });
        hull.circle(-r * 0.84, side * r * 0.4, r * 0.06).fill(GLOW);
      }
      hull.moveTo(r * 0.2, -r * 0.5).lineTo(r * 0.38, -r * 0.74).stroke({ width: 1.2, color: 0x9aa6b5 });
      hull.circle(r * 0.38, -r * 0.76, r * 0.05).fill(GLOW);
      body.addChild(hull);
      const forks = new Graphics();
      forks.rect(r * 0.42, -r * 0.5, r * 0.14, r * 1.0).fill(0x9aa6b5).stroke({ width: 1, color: INK });
      for (const side of [-1, 1]) forks.roundRect(r * 0.54, side * r * 0.3 - r * 0.07, r * 0.86, r * 0.14, r * 0.05).fill(0xc9d2de).stroke({ width: 1, color: INK });
      const cargo = new Graphics();
      crystals(cargo, r * 0.96, -r * 0.02, r * 0.3);
      cargo.visible = false;
      s.cargo = cargo;
      weapon(forks, cargo);
      s.recoil = r * 0.16;
      break;
    }
    case 'sentinel': {
      addLegs(r * 0.5, r * 0.24, r * 0.32, r * 0.36, 0x9aa6b5);
      const torso = new Graphics();
      torso.roundRect(-r * 0.86, -r * 0.34, r * 0.4, r * 0.68, r * 0.12).fill(0xb7c2d0).stroke({ width: 1, color: INK });
      torso.rect(-r * 0.78, -r * 0.2, r * 0.24, r * 0.4).fill({ color: GLOW, alpha: 0.8 });
      torso.roundRect(-r * 0.46, -r * 0.76, r * 0.84, r * 1.52, r * 0.3).fill(PALE).stroke({ width: 1.2, color: INK });
      torso.roundRect(-r * 0.26, -r * 0.42, r * 0.5, r * 0.84, r * 0.18).fill(color);
      for (const side of [-1, 1]) torso.poly([-r * 0.36, side * r * 0.5, r * 0.22, side * r * 0.46, r * 0.14, side * r * 0.78, -r * 0.3, side * r * 0.82], true).fill(0xc9d2de).stroke({ width: 1, color: INK });
      body.addChild(torso);
      const w = new Graphics();
      w.moveTo(r * 0.0, r * 0.56).lineTo(r * 0.5, r * 0.14).stroke({ width: r * 0.2, color: 0x9aa6b5, cap: 'round' });
      w.moveTo(r * 0.0, -r * 0.56).lineTo(r * 0.84, -r * 0.02).stroke({ width: r * 0.2, color: 0x9aa6b5, cap: 'round' });
      w.roundRect(r * 0.2, -r * 0.13, r * 1.48, r * 0.26, r * 0.1).fill(0xdfe6ee).stroke({ width: 1, color: INK });
      w.rect(r * 0.62, -r * 0.13, r * 0.4, r * 0.26).fill(color);
      w.roundRect(r * 1.5, -r * 0.08, r * 0.24, r * 0.16, r * 0.06).fill(GLOW);
      weapon(w);
      s.recoil = r * 0.2;
      const head = new Graphics();
      head.circle(r * 0.02, 0, r * 0.32).fill(0xd2dae5).stroke({ width: 1.2, color: INK });
      head.roundRect(r * 0.14, -r * 0.24, r * 0.12, r * 0.48, r * 0.05).fill(GLOW);
      body.addChild(head);
      addFlash(r * 1.82, 0, r * 0.3, GLOW);
      break;
    }
    case 'vindicator': {
      addLegs(r * 0.52, r * 0.28, r * 0.36, r * 0.34, 0x9aa6b5);
      const torso = new Graphics();
      // Team-colour cape behind.
      torso.poly([-r * 0.3, -r * 0.62, -r * 1.06, -r * 0.48, -r * 1.12, r * 0.48, -r * 0.3, r * 0.62], true).fill(dark).stroke({ width: 1, color: INK });
      torso.roundRect(-r * 0.5, -r * 0.7, r * 0.96, r * 1.4, r * 0.34).fill(PALE).stroke({ width: 1.5, color: INK });
      torso.roundRect(-r * 0.28, -r * 0.4, r * 0.56, r * 0.8, r * 0.2).fill(color);
      for (const side of [-1, 1]) torso.ellipse(-r * 0.06, side * r * 0.68, r * 0.4, r * 0.26).fill(0xc9d2de).stroke({ width: 1.2, color: INK });
      torso.circle(-r * 0.06, -r * 0.68, r * 0.08).fill(GLOW);
      torso.circle(-r * 0.06, r * 0.68, r * 0.08).fill(GLOW);
      body.addChild(torso);
      // Twin energy blades, one per arm.
      const w = new Graphics();
      for (const side of [-1, 1]) {
        w.moveTo(r * 0.1, side * r * 0.62).lineTo(r * 0.5, side * r * 0.56).stroke({ width: r * 0.16, color: 0x9aa6b5, cap: 'round' });
        w.poly([r * 0.48, side * r * 0.5, r * 1.32, side * r * 0.4, r * 0.48, side * r * 0.68], true).fill({ color: GLOW, alpha: 0.9 }).stroke({ width: 1, color: 0x2a8fb0 });
        w.moveTo(r * 0.5, side * r * 0.58).lineTo(r * 1.2, side * r * 0.44).stroke({ width: 1, color: 0xffffff });
      }
      weapon(w);
      s.swing = true;
      const head = new Graphics();
      head.circle(r * 0.06, 0, r * 0.3).fill(0xd2dae5).stroke({ width: 1.2, color: INK });
      head.poly([-r * 0.3, -r * 0.06, r * 0.36, -r * 0.03, r * 0.36, r * 0.03, -r * 0.3, r * 0.06], true).fill(color);
      head.rect(r * 0.22, -r * 0.16, r * 0.08, r * 0.32).fill(GLOW);
      body.addChild(head);
      break;
    }
    case 'harbinger': {
      // Floating beam platform: delta hull, side pods, a long emitter in the middle.
      s.treads = hover(body, r, 1.05, 0.95);
      s.stride = 1;
      const hull = new Graphics();
      hull.poly([-r * 0.9, -r * 0.82, r * 0.5, -r * 0.4, r * 0.62, 0, r * 0.5, r * 0.4, -r * 0.9, r * 0.82, -r * 0.62, 0], true).fill(PALE).stroke({ width: 1.5, color: INK });
      hull.poly([-r * 0.6, -r * 0.5, r * 0.3, -r * 0.24, r * 0.3, r * 0.24, -r * 0.6, r * 0.5, -r * 0.42, 0], true).fill(color);
      for (const side of [-1, 1]) {
        hull.roundRect(-r * 0.96, side * r * 0.66 - r * 0.16, r * 0.56, r * 0.32, r * 0.14).fill(0xb7c2d0).stroke({ width: 1, color: INK });
        hull.circle(-r * 0.92, side * r * 0.66, r * 0.08).fill(GLOW);
      }
      hull.circle(-r * 0.18, 0, r * 0.26).fill(0x2a3442).stroke({ width: 1, color: INK });
      hull.circle(-r * 0.18, 0, r * 0.15).fill(GLOW);
      body.addChild(hull);
      const w = new Graphics();
      w.roundRect(-r * 0.1, -r * 0.14, r * 1.5, r * 0.28, r * 0.08).fill(0xdfe6ee).stroke({ width: 1.2, color: INK });
      for (const x of [0.3, 0.6, 0.9]) w.rect(r * x, -r * 0.18, r * 0.08, r * 0.36).fill(0x9aa6b5);
      w.poly([r * 1.36, -r * 0.2, r * 1.62, 0, r * 1.36, r * 0.2], true).fill(GLOW).stroke({ width: 1, color: 0x2a8fb0 });
      weapon(w);
      s.recoil = r * 0.3;
      addFlash(r * 1.7, 0, r * 0.4, GLOW);
      break;
    }

    // ================================================================ Naval War
    case 'cutter': {
      const h = new Graphics();
      hullShape(h, r, 2.3, 0.95, 0x8d98a5);
      h.rect(-r * 1.05, -r * 0.08, r * 1.9, r * 0.16).fill(color);
      h.roundRect(-r * 0.45, -r * 0.28, r * 0.55, r * 0.56, r * 0.1).fill(0xdfe6ee).stroke({ width: 1, color: INK });
      h.rect(-r * 0.05, -r * 0.22, r * 0.1, r * 0.44).fill({ color: VISOR, alpha: 0.9 });
      h.circle(-r * 0.75, 0, r * 0.12).fill(0x30343a);
      body.addChild(h);
      const w = new Graphics();
      turret(w, r * 0.45, 0, r * 0.2, r * 0.6, shade(color, 0.8));
      weapon(w);
      s.recoil = r * 0.12;
      addFlash(r * 1.1, 0, r * 0.26, 0xffe28a);
      break;
    }
    case 'destroyer': {
      const h = new Graphics();
      hullShape(h, r, 2.4, 0.9, 0x7c8794);
      h.rect(-r * 1.1, -r * 0.42, r * 2.1, r * 0.08).fill(0x5d6670);
      h.rect(-r * 1.1, r * 0.34, r * 2.1, r * 0.08).fill(0x5d6670);
      h.roundRect(-r * 0.35, -r * 0.3, r * 0.6, r * 0.6, r * 0.08).fill(0xc9d2de).stroke({ width: 1, color: INK });
      h.rect(r * 0.18, -r * 0.24, r * 0.06, r * 0.48).fill({ color: VISOR, alpha: 0.9 });
      h.roundRect(-r * 0.62, -r * 0.16, r * 0.24, r * 0.32, r * 0.1).fill(0x2b2f35);
      h.rect(-r * 0.62, -r * 0.16, r * 0.24, r * 0.08).fill(color);
      h.moveTo(-r * 0.1, -r * 0.42).lineTo(-r * 0.1, r * 0.42).stroke({ width: 1, color: 0x2b2f35 });
      turret(h, -r * 0.88, 0, r * 0.17, -r * 0.45, shade(color, 0.7));
      body.addChild(h);
      const w = new Graphics();
      turret(w, r * 0.55, 0, r * 0.22, r * 0.55, shade(color, 0.9), 2);
      weapon(w);
      s.recoil = r * 0.12;
      addFlash(r * 1.15, 0, r * 0.3, 0xffe28a);
      break;
    }
    case 'monitor': {
      const h = new Graphics();
      hullShape(h, r, 2.1, 1.25, 0x6f7a87, 0.22);
      h.roundRect(-r * 0.9, -r * 0.45, r * 1.5, r * 0.9, r * 0.12).fill(shade(color, 0.55));
      h.roundRect(-r * 0.95, -r * 0.2, r * 0.35, r * 0.4, r * 0.06).fill(0xc9d2de).stroke({ width: 1, color: INK });
      body.addChild(h);
      const w = new Graphics();
      turret(w, r * 0.1, 0, r * 0.4, r * 1.05, shade(color, 0.95), 2);
      w.rect(r * 0.05, -r * 0.42, r * 0.1, r * 0.84).fill(light);
      weapon(w);
      s.recoil = r * 0.3;
      addFlash(r * 1.25, 0, r * 0.38, 0xffa040);
      break;
    }
    case 'skiff': {
      const h = new Graphics();
      hullShape(h, r, 2.0, 1.0, 0x7a5232, 0.25);
      for (let i = 0; i < 5; i++) h.moveTo(-r * 0.95 + i * r * 0.36, -r * 0.4).lineTo(-r * 0.95 + i * r * 0.36, r * 0.4).stroke({ width: 1, color: 0x4a3220 });
      h.roundRect(-r * 1.2, -r * 0.16, r * 0.26, r * 0.32, r * 0.06).fill(0x3a3d42).stroke({ width: 1, color: INK });
      h.poly([-r * 0.2, 0, r * 0.25, -r * 0.55, r * 0.35, 0], true).fill(color).stroke({ width: 1, color: INK });
      h.circle(-r * 0.3, r * 0.2, r * 0.14).fill(0x2d2b29);
      body.addChild(h);
      const w = new Graphics();
      w.poly([r * 0.75, -r * 0.18, r * 1.45, 0, r * 0.75, r * 0.18], true).fill(0xaeb6bf).stroke({ width: 1, color: INK });
      w.rect(r * 0.6, -r * 0.08, r * 0.2, r * 0.16).fill(0x5d5850);
      weapon(w);
      s.recoil = -r * 0.25;
      break;
    }
    case 'junkboat': {
      const h = new Graphics();
      hullShape(h, r, 2.2, 1.0, RUST, 0.28);
      h.rect(-r * 0.7, -r * 0.4, r * 0.4, r * 0.3).fill(SCRAP).stroke({ width: 0.8, color: INK });
      h.rect(r * 0.05, r * 0.12, r * 0.32, r * 0.26).fill(0x857e72).stroke({ width: 0.8, color: INK });
      h.poly([-r * 0.55, -r * 0.05, -r * 0.05, -r * 0.3, 0, r * 0.3, -r * 0.5, r * 0.32], true).fill(color).stroke({ width: 1, color: INK });
      h.circle(-r * 0.9, r * 0.25, r * 0.1).fill(0x1a1a1a);
      body.addChild(h);
      const w = new Graphics();
      w.roundRect(r * 0.2, -r * 0.14, r * 0.95, r * 0.28, r * 0.08).fill(0x55514b).stroke({ width: 1, color: INK });
      w.rect(r * 0.55, -r * 0.16, r * 0.1, r * 0.32).fill(color);
      w.circle(r * 0.25, 0, r * 0.2).fill(0x3a3632).stroke({ width: 1, color: INK });
      weapon(w);
      s.recoil = r * 0.2;
      addFlash(r * 1.2, 0, r * 0.26, 0xffc070);
      break;
    }
    case 'mortar': {
      const h = new Graphics();
      h.roundRect(-r * 1.05, -r * 0.7, r * 2.0, r * 1.4, r * 0.25).fill(0x5a4632).stroke({ width: 1.4, color: INK });
      for (let i = 0; i < 6; i++) h.moveTo(-r * 0.95 + i * r * 0.36, -r * 0.66).lineTo(-r * 0.95 + i * r * 0.36, r * 0.66).stroke({ width: 1, color: 0x3d2a1b });
      for (const [x, y] of [[-0.8, -0.45], [-0.8, 0.2], [0.55, 0.3]]) h.rect(r * x!, r * y!, r * 0.3, r * 0.26).fill(0x7c4a26).stroke({ width: 0.8, color: INK });
      h.poly([-r * 0.5, -r * 0.7, -r * 0.1, -r * 0.95, 0.1 * r, -r * 0.7], true).fill(color);
      body.addChild(h);
      const w = new Graphics();
      w.circle(0, 0, r * 0.42).fill(0x3a3d42).stroke({ width: 1.4, color: INK });
      w.circle(0, 0, r * 0.28).fill(0x111316);
      w.circle(0, 0, r * 0.42).stroke({ width: 2, color: color });
      weapon(w);
      s.recoil = r * 0.15;
      addFlash(0, 0, r * 0.4, 0xffa040);
      break;
    }
    case 'skimmer': {
      const h = new Graphics();
      for (const sd of [-1, 1]) h.roundRect(-r * 0.2, sd * r * 0.62 - r * 0.08, r * 0.7, r * 0.16, r * 0.08).fill({ color: GLOW, alpha: 0.85 });
      hullShape(h, r, 2.2, 0.85, PALE, 0.4);
      h.poly([-r * 0.9, -r * 0.12, r * 0.6, -r * 0.06, r * 0.6, r * 0.06, -r * 0.9, r * 0.12], true).fill(color);
      h.ellipse(-r * 0.25, 0, r * 0.28, r * 0.22).fill(0x2a3442).stroke({ width: 1, color: INK });
      h.ellipse(-r * 0.2, -r * 0.05, r * 0.15, r * 0.1).fill({ color: GLOW, alpha: 0.9 });
      body.addChild(h);
      const w = new Graphics();
      w.roundRect(r * 0.2, -r * 0.1, r * 0.8, r * 0.2, r * 0.08).fill(0xdfe6ee).stroke({ width: 1, color: INK });
      w.circle(r * 1.0, 0, r * 0.08).fill(GLOW);
      weapon(w);
      s.recoil = r * 0.15;
      addFlash(r * 1.15, 0, r * 0.25, GLOW);
      break;
    }
    case 'tidewall': {
      const h = new Graphics();
      hullShape(h, r, 2.1, 1.2, PALE, 0.3);
      h.roundRect(-r * 0.75, -r * 0.35, r * 1.1, r * 0.7, r * 0.2).fill(0xc9d2de).stroke({ width: 1, color: INK });
      h.rect(-r * 0.75, -r * 0.08, r * 1.1, r * 0.16).fill(color);
      for (const sd of [-1, 1]) {
        h.circle(-r * 0.1, sd * r * 0.5, r * 0.13).fill(GLOW).stroke({ width: 1, color: 0x2a8fb0 });
        h.circle(-r * 0.1, sd * r * 0.5, r * 0.24).stroke({ width: 1.2, color: GLOW, alpha: 0.6 });
      }
      body.addChild(h);
      const w = new Graphics();
      for (const sd of [-1, 1]) w.roundRect(r * 0.3, sd * r * 0.22 - r * 0.07, r * 0.65, r * 0.14, r * 0.05).fill(0xdfe6ee).stroke({ width: 1, color: INK });
      w.circle(r * 0.95, -r * 0.22, r * 0.07).fill(GLOW);
      w.circle(r * 0.95, r * 0.22, r * 0.07).fill(GLOW);
      weapon(w);
      s.recoil = r * 0.12;
      addFlash(r * 1.05, 0, r * 0.28, GLOW);
      break;
    }
    case 'leviathan': {
      const h = new Graphics();
      hullShape(h, r, 2.4, 1.15, PALE, 0.3);
      h.poly([-r * 1.0, -r * 0.38, r * 0.45, -r * 0.18, r * 0.45, r * 0.18, -r * 1.0, r * 0.38], true).fill(color);
      for (const sd of [-1, 1]) {
        h.roundRect(-r * 0.95, sd * r * 0.48 - r * 0.1, r * 0.6, r * 0.2, r * 0.08).fill(0xb7c2d0).stroke({ width: 1, color: INK });
        h.circle(-r * 0.4, sd * r * 0.48, r * 0.06).fill(GLOW);
      }
      h.circle(-r * 0.3, 0, r * 0.24).fill(0x2a3442).stroke({ width: 1, color: INK });
      h.circle(-r * 0.3, 0, r * 0.13).fill(GLOW);
      body.addChild(h);
      const w = new Graphics();
      w.roundRect(-r * 0.05, -r * 0.13, r * 1.25, r * 0.26, r * 0.08).fill(0xdfe6ee).stroke({ width: 1.2, color: INK });
      for (const x of [0.3, 0.6, 0.9]) w.rect(r * x, -r * 0.16, r * 0.07, r * 0.32).fill(0x9aa6b5);
      w.poly([r * 1.15, -r * 0.18, r * 1.4, 0, r * 1.15, r * 0.18], true).fill(GLOW).stroke({ width: 1, color: 0x2a8fb0 });
      weapon(w);
      s.recoil = r * 0.25;
      addFlash(r * 1.48, 0, r * 0.36, GLOW);
      break;
    }

    // ================================================================ Air War
    case 'interceptor': {
      const h = new Graphics();
      // Swept delta wings, a slim fuselage and a team-colour tail.
      h.poly([r * 0.2, 0, -r * 0.65, -r * 1.05, -r * 0.85, -r * 1.0, -r * 0.55, 0, -r * 0.85, r * 1.0, -r * 0.65, r * 1.05], true).fill(0x8d98a5).stroke({ width: 1.2, color: INK });
      h.poly([-r * 0.55, -r * 1.0, -r * 0.75, -r * 1.02, -r * 0.6, -r * 0.6], true).fill(color);
      h.poly([-r * 0.55, r * 1.0, -r * 0.75, r * 1.02, -r * 0.6, r * 0.6], true).fill(color);
      h.poly([r * 1.15, 0, r * 0.5, -r * 0.18, -r * 1.05, -r * 0.16, -r * 1.05, r * 0.16, r * 0.5, r * 0.18], true).fill(0xb3bdc8).stroke({ width: 1.2, color: INK });
      h.poly([-r * 0.7, 0, -r * 1.15, -r * 0.45, -r * 1.2, -r * 0.42, -r * 0.95, 0, -r * 1.2, r * 0.42, -r * 1.15, r * 0.45], true).fill(color).stroke({ width: 1, color: INK });
      h.ellipse(r * 0.45, 0, r * 0.28, r * 0.11).fill({ color: VISOR, alpha: 0.95 });
      h.circle(-r * 1.08, 0, r * 0.1).fill(0xffa040);
      body.addChild(h);
      const w = new Graphics();
      w.rect(r * 0.1, -r * 0.42, r * 0.5, r * 0.06).fill(GUN);
      w.rect(r * 0.1, r * 0.36, r * 0.5, r * 0.06).fill(GUN);
      weapon(w);
      s.recoil = r * 0.06;
      addFlash(r * 0.7, -r * 0.39, r * 0.18, 0xffe28a);
      break;
    }
    case 'gunship': {
      const h = new Graphics();
      // Tail boom, stub wings with rocket pods, fuselage and canopy.
      h.rect(-r * 1.5, -r * 0.08, r * 1.1, r * 0.16).fill(0x5d6670).stroke({ width: 1, color: INK });
      h.roundRect(-r * 1.6, -r * 0.3, r * 0.14, r * 0.6, r * 0.05).fill(color);
      for (const sd of [-1, 1]) {
        h.rect(-r * 0.15, sd > 0 ? r * 0.3 : -r * 0.62, r * 0.2, r * 0.32).fill(0x5d6670);
        h.roundRect(-r * 0.25, sd * r * 0.62 - r * 0.1, r * 0.45, r * 0.2, r * 0.08).fill(0x3a4048).stroke({ width: 1, color: INK });
      }
      h.roundRect(-r * 0.55, -r * 0.35, r * 1.3, r * 0.7, r * 0.3).fill(shade(color, 0.6)).stroke({ width: 1.4, color: INK });
      h.roundRect(-r * 0.3, -r * 0.22, r * 0.6, r * 0.44, r * 0.18).fill(color);
      h.ellipse(r * 0.55, 0, r * 0.2, r * 0.22).fill({ color: VISOR, alpha: 0.9 });
      body.addChild(h);
      const w = new Graphics();
      w.circle(r * 0.8, 0, r * 0.12).fill(GUN);
      w.rect(r * 0.8, -r * 0.05, r * 0.45, r * 0.1).fill(GUN);
      weapon(w);
      s.recoil = r * 0.08;
      addFlash(r * 1.3, 0, r * 0.2, 0xffe28a);
      const rt = blades(4, r * 1.15, r * 0.07);
      rt.position.set(-r * 0.05, 0);
      body.addChild(rt);
      s.rotor = rt;
      break;
    }
    case 'bomber': {
      const h = new Graphics();
      // Straight long wings with four engines.
      h.roundRect(-r * 0.35, -r * 1.35, r * 0.55, r * 2.7, r * 0.18).fill(0x7c8794).stroke({ width: 1.2, color: INK });
      for (const y of [-1.0, -0.55, 0.55, 1.0]) {
        h.roundRect(r * 0.0, r * y - r * 0.1, r * 0.35, r * 0.2, r * 0.08).fill(0x3a4048).stroke({ width: 1, color: INK });
        h.circle(r * 0.38, r * y, r * 0.06).fill(0x1d2228);
      }
      h.rect(-r * 0.3, -r * 1.2, r * 0.45, r * 0.12).fill(color);
      h.rect(-r * 0.3, r * 1.08, r * 0.45, r * 0.12).fill(color);
      h.roundRect(-r * 1.25, -r * 0.2, r * 2.15, r * 0.4, r * 0.18).fill(0x9aa6b5).stroke({ width: 1.2, color: INK });
      h.roundRect(-r * 1.3, -r * 0.55, r * 0.3, r * 1.1, r * 0.08).fill(shade(color, 0.8)).stroke({ width: 1, color: INK });
      h.ellipse(r * 0.75, 0, r * 0.14, r * 0.12).fill({ color: VISOR, alpha: 0.9 });
      body.addChild(h);
      const w = new Graphics();
      w.rect(-r * 0.6, -r * 0.1, r * 0.5, r * 0.2).fill(0x2b2f35);
      weapon(w);
      s.recoil = r * 0.05;
      break;
    }
    case 'buzzer': {
      const h = new Graphics();
      // Open-frame autogyro with a pusher prop.
      h.moveTo(-r * 0.9, 0).lineTo(r * 0.7, 0).stroke({ width: r * 0.12, color: 0x55514b });
      h.roundRect(-r * 0.3, -r * 0.25, r * 0.75, r * 0.5, r * 0.18).fill(RUST).stroke({ width: 1.2, color: INK });
      h.rect(-r * 0.05, -r * 0.24, r * 0.2, r * 0.48).fill(color);
      h.circle(r * 0.05, 0, r * 0.16).fill(0x3b3632).stroke({ width: 1, color: INK });
      h.roundRect(-r * 1.05, -r * 0.45, r * 0.12, r * 0.9, r * 0.04).fill(0x2a2a2a);
      body.addChild(h);
      const w = new Graphics();
      w.rect(r * 0.4, -r * 0.05, r * 0.5, r * 0.1).fill(GUN);
      weapon(w);
      s.recoil = r * 0.08;
      addFlash(r * 0.95, 0, r * 0.18, 0xffc070);
      const rt = blades(2, r * 1.05, r * 0.08, 0x2d2b29);
      body.addChild(rt);
      s.rotor = rt;
      break;
    }
    case 'copter': {
      const h = new Graphics();
      h.rect(-r * 1.4, -r * 0.07, r * 1.0, r * 0.14).fill(SCRAP).stroke({ width: 1, color: INK });
      h.poly([-r * 1.45, -r * 0.3, -r * 1.25, 0, -r * 1.45, r * 0.3], true).fill(color);
      h.roundRect(-r * 0.5, -r * 0.42, r * 1.15, r * 0.84, r * 0.12).fill(0x857e72).stroke({ width: 1.4, color: INK });
      h.rect(-r * 0.4, -r * 0.42, r * 0.4, r * 0.3).fill(RUST);
      h.rect(-r * 0.1, r * 0.12, r * 0.35, r * 0.28).fill(color);
      h.roundRect(r * 0.45, -r * 0.25, r * 0.18, r * 0.5, r * 0.06).fill({ color: 0xc9e7d9, alpha: 0.8 });
      for (const sd of [-1, 1]) h.roundRect(-r * 0.1, sd * r * 0.55 - r * 0.1, r * 0.5, r * 0.2, r * 0.06).fill(0x3a3d42).stroke({ width: 1, color: INK });
      body.addChild(h);
      const w = new Graphics();
      for (const sd of [-1, 1]) w.rect(r * 0.4, sd * r * 0.55 - r * 0.04, r * 0.25, r * 0.08).fill(0xff8a3d);
      weapon(w);
      s.recoil = r * 0.08;
      addFlash(r * 0.75, r * 0.55, r * 0.2, 0xffc070);
      const rt = blades(2, r * 1.15, r * 0.08, 0x2d2b29);
      body.addChild(rt);
      s.rotor = rt;
      break;
    }
    case 'blimp': {
      const h = new Graphics();
      // Patched envelope with team panels, tail fins and a gondola.
      for (const sd of [-1, 1]) h.poly([-r * 1.0, sd * r * 0.15, -r * 1.45, sd * r * 0.6, -r * 1.25, sd * r * 0.1], true).fill(shade(color, 0.7)).stroke({ width: 1, color: INK });
      h.ellipse(0, 0, r * 1.3, r * 0.75).fill(0xa39a8c).stroke({ width: 1.5, color: INK });
      h.ellipse(0, 0, r * 1.3, r * 0.3).fill({ color: color, alpha: 0.9 });
      for (const [x, y, ww, hh] of [[-0.6, -0.6, 0.4, 0.25], [0.3, 0.35, 0.35, 0.22], [-0.2, 0.4, 0.25, 0.18]] as const) h.rect(r * x, r * y, r * ww, r * hh).fill(0x857e72).stroke({ width: 0.8, color: INK });
      h.moveTo(-r * 1.2, 0).lineTo(r * 1.25, 0).stroke({ width: 1, color: 0x5a5248 });
      body.addChild(h);
      const w = new Graphics();
      w.roundRect(-r * 0.25, -r * 0.14, r * 0.55, r * 0.28, r * 0.08).fill(0x3a3d42).stroke({ width: 1, color: INK });
      w.circle(r * 0.1, 0, r * 0.07).fill(0xff7a1a);
      weapon(w);
      s.recoil = r * 0.05;
      break;
    }
    case 'wisp': {
      const h = new Graphics();
      h.circle(0, 0, r * 0.95).stroke({ width: 1.5, color: GLOW, alpha: 0.5 });
      h.poly([r * 0.9, 0, 0, -r * 0.62, -r * 0.7, 0, 0, r * 0.62], true).fill(PALE).stroke({ width: 1.2, color: INK });
      h.poly([r * 0.5, 0, 0, -r * 0.3, -r * 0.35, 0, 0, r * 0.3], true).fill(color);
      for (const sd of [-1, 1]) h.poly([-r * 0.1, sd * r * 0.55, -r * 0.6, sd * r * 0.95, -r * 0.45, sd * r * 0.45], true).fill(0xc9d2de).stroke({ width: 1, color: INK });
      h.circle(0, 0, r * 0.14).fill(GLOW);
      body.addChild(h);
      const w = new Graphics();
      w.circle(r * 0.85, 0, r * 0.1).fill(GLOW);
      weapon(w);
      s.recoil = r * 0.05;
      addFlash(r * 1.0, 0, r * 0.22, GLOW);
      break;
    }
    case 'seraph': {
      const h = new Graphics();
      // Feather-like wing plates either side of a pale body.
      for (const sd of [-1, 1]) {
        for (let k = 0; k < 3; k++) {
          h.poly([r * 0.2 - k * r * 0.25, sd * r * 0.25, -r * 0.4 - k * r * 0.25, sd * (r * 1.05 - k * r * 0.12), -r * 0.55 - k * r * 0.25, sd * (r * 0.95 - k * r * 0.12), -r * 0.1 - k * r * 0.25, sd * r * 0.25], true)
            .fill(k === 0 ? PALE : 0xc9d2de).stroke({ width: 1, color: INK });
        }
      }
      h.roundRect(-r * 0.85, -r * 0.28, r * 1.6, r * 0.56, r * 0.26).fill(PALE).stroke({ width: 1.3, color: INK });
      h.roundRect(-r * 0.6, -r * 0.14, r * 1.0, r * 0.28, r * 0.12).fill(color);
      h.circle(r * 0.45, 0, r * 0.16).fill(GLOW);
      body.addChild(h);
      const w = new Graphics();
      for (const sd of [-1, 1]) {
        w.roundRect(r * 0.2, sd * r * 0.4 - r * 0.06, r * 0.65, r * 0.12, r * 0.05).fill(0xdfe6ee).stroke({ width: 1, color: INK });
        w.circle(r * 0.86, sd * r * 0.4, r * 0.07).fill(GLOW);
      }
      weapon(w);
      s.recoil = r * 0.1;
      addFlash(r * 0.95, -r * 0.4, r * 0.2, GLOW);
      break;
    }
    case 'arbiter': {
      const h = new Graphics();
      const hex: number[] = [];
      for (let i = 0; i < 6; i++) hex.push(Math.cos((i / 6) * Math.PI * 2) * r * 1.1, Math.sin((i / 6) * Math.PI * 2) * r * 1.1);
      h.poly(hex, true).fill(PALE).stroke({ width: 1.5, color: INK });
      const inner: number[] = [];
      for (let i = 0; i < 6; i++) inner.push(Math.cos((i / 6) * Math.PI * 2 + Math.PI / 6) * r * 0.7, Math.sin((i / 6) * Math.PI * 2 + Math.PI / 6) * r * 0.7);
      h.poly(inner, true).fill(color).stroke({ width: 1, color: INK });
      for (let i = 0; i < 6; i++) h.circle(Math.cos((i / 6) * Math.PI * 2) * r * 0.95, Math.sin((i / 6) * Math.PI * 2) * r * 0.95, r * 0.08).fill(GLOW);
      h.circle(0, 0, r * 0.34).fill(0x2a3442).stroke({ width: 1, color: INK });
      body.addChild(h);
      const w = new Graphics();
      w.poly([0, -r * 0.26, r * 0.36, 0, 0, r * 0.26, -r * 0.2, 0], true).fill(GLOW).stroke({ width: 1, color: 0x2a8fb0 });
      weapon(w);
      s.recoil = r * 0.08;
      addFlash(r * 0.4, 0, r * 0.3, GLOW);
      break;
    }
  }
  return s;
}
