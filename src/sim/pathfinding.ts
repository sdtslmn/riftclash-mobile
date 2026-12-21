import { SUB } from '../config';
import { isqrt } from './math';

const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DY = [0, 0, 1, -1, 1, -1, 1, -1];

/**
 * Grid A* with 8-way movement (no corner cutting) and an octile heuristic.
 * All buffers are preallocated and reused via a generation counter.
 * If the goal cannot be reached, returns a path to the closest explored tile.
 */
export class Pathfinder {
  readonly w: number;
  readonly h: number;
  private g: Int32Array;
  private parent: Int32Array;
  private seen: Uint32Array;
  private closed: Uint32Array;
  private gen = 0;
  private heapNode: Int32Array;
  private heapF: Int32Array;
  private heapSize = 0;
  /** Nodes expanded by the last search (for debugging and tests). */
  lastExpanded = 0;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    const n = w * h;
    this.g = new Int32Array(n);
    this.parent = new Int32Array(n);
    this.seen = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    this.heapNode = new Int32Array(n * 8 + 16);
    this.heapF = new Int32Array(n * 8 + 16);
  }

  private push(node: number, f: number): void {
    let i = this.heapSize++;
    const hn = this.heapNode;
    const hf = this.heapF;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hf[p]! <= f) break;
      hn[i] = hn[p]!;
      hf[i] = hf[p]!;
      i = p;
    }
    hn[i] = node;
    hf[i] = f;
  }

  private pop(): number {
    const hn = this.heapNode;
    const hf = this.heapF;
    const top = hn[0]!;
    const n = --this.heapSize;
    if (n > 0) {
      const node = hn[n]!;
      const f = hf[n]!;
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && hf[c + 1]! < hf[c]!) c++;
        if (hf[c]! >= f) break;
        hn[i] = hn[c]!;
        hf[i] = hf[c]!;
        i = c;
      }
      hn[i] = node;
      hf[i] = f;
    }
    return top;
  }

  /**
   * Find a path of tile indices from (sx,sy) to (gx,gy), excluding the start tile.
   * Returns null when no progress toward the goal is possible.
   */
  find(walk: Uint8Array, occ: Int32Array, sx: number, sy: number, gx: number, gy: number, maxNodes: number): number[] | null {
    const w = this.w;
    const h = this.h;
    const start = sy * w + sx;
    const goal = gy * w + gx;
    if (start === goal) return [];
    this.gen++;
    if (this.gen >= 0xfffffff0) {
      this.seen.fill(0);
      this.closed.fill(0);
      this.gen = 1;
    }
    const gen = this.gen;
    const g = this.g;
    const parent = this.parent;
    const seen = this.seen;
    const closed = this.closed;
    const heur = (i: number): number => {
      const dx = Math.abs((i % w) - gx);
      const dy = Math.abs(((i / w) | 0) - gy);
      return dx > dy ? 10 * dx + 4 * dy : 10 * dy + 4 * dx;
    };
    const pass = (x: number, y: number): boolean => {
      if (x < 0 || y < 0 || x >= w || y >= h) return false;
      const i = y * w + x;
      return walk[i] === 1 && occ[i] === 0;
    };

    this.heapSize = 0;
    g[start] = 0;
    seen[start] = gen;
    parent[start] = -1;
    this.push(start, heur(start));
    let best = start;
    let bestH = heur(start);
    let expanded = 0;
    let found = false;

    while (this.heapSize > 0) {
      const cur = this.pop();
      if (closed[cur] === gen) continue;
      closed[cur] = gen;
      if (cur === goal) {
        found = true;
        break;
      }
      const hc = heur(cur);
      if (hc < bestH) {
        bestH = hc;
        best = cur;
      }
      if (++expanded > maxNodes) break;
      const cx = cur % w;
      const cy = (cur / w) | 0;
      const gc = g[cur]!;
      for (let d = 0; d < 8; d++) {
        const nx = cx + DX[d]!;
        const ny = cy + DY[d]!;
        if (!pass(nx, ny)) continue;
        const diag = d >= 4;
        if (diag && (!pass(cx + DX[d]!, cy) || !pass(cx, cy + DY[d]!))) continue;
        const ni = ny * w + nx;
        if (closed[ni] === gen) continue;
        const ng = gc + (diag ? 14 : 10);
        if (seen[ni] !== gen || ng < g[ni]!) {
          g[ni] = ng;
          seen[ni] = gen;
          parent[ni] = cur;
          this.push(ni, ng + heur(ni));
        }
      }
    }
    this.lastExpanded = expanded;
    const end = found ? goal : best;
    if (end === start) return null;
    const path: number[] = [];
    for (let i = end; i !== start; i = parent[i]!) path.push(i);
    path.reverse();
    return path;
  }
}

export function tileCenter(i: number, w: number): [number, number] {
  return [(i % w) * SUB + SUB / 2, ((i / w) | 0) * SUB + SUB / 2];
}

/** True when a strip of half-width `hw` along the segment stays on passable tiles. */
export function lineClear(
  walk: Uint8Array, occ: Int32Array, w: number, h: number,
  x0: number, y0: number, x1: number, y1: number, hw: number,
): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = isqrt(dx * dx + dy * dy);
  if (len === 0) return true;
  const steps = Math.ceil(len / 64);
  const ox = Math.trunc((-dy * hw) / len);
  const oy = Math.trunc((dx * hw) / len);
  const pass = (px: number, py: number): boolean => {
    const tx = Math.floor(px / SUB);
    const ty = Math.floor(py / SUB);
    if (tx < 0 || ty < 0 || tx >= w || ty >= h) return false;
    const i = ty * w + tx;
    return walk[i] === 1 && occ[i] === 0;
  };
  for (let s = 1; s <= steps; s++) {
    const px = x0 + Math.trunc((dx * s) / steps);
    const py = y0 + Math.trunc((dy * s) / steps);
    if (!pass(px, py) || !pass(px + ox, py + oy) || !pass(px - ox, py - oy)) return false;
  }
  return true;
}

/** Drop intermediate waypoints that have a clear straight line between them. */
export function smoothPath(
  walk: Uint8Array, occ: Int32Array, w: number, h: number,
  raw: number[], sx: number, sy: number,
): number[] {
  const out: number[] = [];
  let ax = sx;
  let ay = sy;
  let i = 0;
  while (i < raw.length) {
    let j = i;
    while (j + 1 < raw.length && j - i < 12) {
      const [cx, cy] = tileCenter(raw[j + 1]!, w);
      if (!lineClear(walk, occ, w, h, ax, ay, cx, cy, 80)) break;
      j++;
    }
    out.push(raw[j]!);
    [ax, ay] = tileCenter(raw[j]!, w);
    i = j + 1;
  }
  return out;
}
