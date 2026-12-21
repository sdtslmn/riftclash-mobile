import { SUB } from '../config';
import type { Entity } from './types';

/** Uniform grid for proximity queries. Rebuilt every tick; not part of serialized state. */
export class SpatialGrid {
  readonly cellSize: number;
  readonly cw: number;
  readonly ch: number;
  private cells: Entity[][];

  constructor(mapW: number, mapH: number, cellTiles = 4) {
    this.cellSize = cellTiles * SUB;
    this.cw = Math.ceil(mapW / cellTiles);
    this.ch = Math.ceil(mapH / cellTiles);
    this.cells = [];
    for (let i = 0; i < this.cw * this.ch; i++) this.cells.push([]);
  }

  clear(): void {
    for (const c of this.cells) c.length = 0;
  }

  insert(e: Entity): void {
    const cx = Math.min(this.cw - 1, Math.max(0, Math.floor(e.x / this.cellSize)));
    const cy = Math.min(this.ch - 1, Math.max(0, Math.floor(e.y / this.cellSize)));
    this.cells[cy * this.cw + cx]!.push(e);
  }

  /** Collect entities whose center lies in cells overlapping the square around (x,y). */
  query(x: number, y: number, r: number, out: Entity[]): Entity[] {
    out.length = 0;
    const cs = this.cellSize;
    const x0 = Math.max(0, Math.floor((x - r) / cs));
    const y0 = Math.max(0, Math.floor((y - r) / cs));
    const x1 = Math.min(this.cw - 1, Math.floor((x + r) / cs));
    const y1 = Math.min(this.ch - 1, Math.floor((y + r) / cs));
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const cell = this.cells[cy * this.cw + cx]!;
        for (let i = 0; i < cell.length; i++) out.push(cell[i]!);
      }
    }
    return out;
  }
}
