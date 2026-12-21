import { SUB } from '../config';
import type { Entity } from './types';

/** Exact integer square root (floor). */
export function isqrt(n: number): number {
  if (n <= 0) return 0;
  let r = Math.floor(Math.sqrt(n));
  while (r * r > n) r--;
  while ((r + 1) * (r + 1) <= n) r++;
  return r;
}

export function dist(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return isqrt(dx * dx + dy * dy);
}

export function dist2(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Distance from a point to an axis-aligned rect given in sub-units. */
export function rectDistRaw(x0: number, y0: number, x1: number, y1: number, px: number, py: number): number {
  const dx = px < x0 ? x0 - px : px > x1 ? px - x1 : 0;
  const dy = py < y0 ? y0 - py : py > y1 ? py - y1 : 0;
  if (dx === 0) return dy;
  if (dy === 0) return dx;
  return isqrt(dx * dx + dy * dy);
}

/** Distance from a point to the footprint of a building or resource. */
export function rectDist(e: Entity, px: number, py: number): number {
  return rectDistRaw(e.tx * SUB, e.ty * SUB, (e.tx + e.w) * SUB, (e.ty + e.h) * SUB, px, py);
}

/** Edge-to-edge gap between two entities. */
export function gap(a: Entity, b: Entity): number {
  const aUnit = a.kind === 'unit';
  const bUnit = b.kind === 'unit';
  if (aUnit && bUnit) return Math.max(0, dist(a.x, a.y, b.x, b.y) - a.r - b.r);
  if (aUnit) return Math.max(0, rectDist(b, a.x, a.y) - a.r);
  if (bUnit) return Math.max(0, rectDist(a, b.x, b.y) - b.r);
  // rect to rect
  const ax0 = a.tx, ax1 = a.tx + a.w, ay0 = a.ty, ay1 = a.ty + a.h;
  const bx0 = b.tx, bx1 = b.tx + b.w, by0 = b.ty, by1 = b.ty + b.h;
  const dx = Math.max(0, bx0 - ax1, ax0 - bx1) * SUB;
  const dy = Math.max(0, by0 - ay1, ay0 - by1) * SUB;
  return isqrt(dx * dx + dy * dy);
}
