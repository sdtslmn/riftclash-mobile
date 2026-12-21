import { Rng } from '../sim/rng';
import { T_GROUND, T_GROUND2, T_ROCK, T_SAND, T_WATER, type MapData } from '../sim/types';

/** Pixels per tile in the baked terrain texture (scaled up when rendered). */
export const TERRAIN_RES = 16;

const BASE: Record<number, [number, number, number]> = {
  [T_GROUND]: [86, 84, 58],
  [T_GROUND2]: [98, 92, 62],
  [T_SAND]: [132, 120, 84],
  [T_WATER]: [27, 56, 86],
  [T_ROCK]: [58, 52, 50],
};

function rgb(c: [number, number, number], f = 1, a = 1): string {
  return `rgba(${Math.round(c[0] * f)},${Math.round(c[1] * f)},${Math.round(c[2] * f)},${a})`;
}

/** Bake the terrain into a canvas: base colours, speckle, shorelines and rock shading. */
export function bakeTerrain(map: MapData, seed: number): HTMLCanvasElement {
  const R = TERRAIN_RES;
  const canvas = document.createElement('canvas');
  canvas.width = map.w * R;
  canvas.height = map.h * R;
  const ctx = canvas.getContext('2d')!;
  const rng = new Rng(seed ^ 0x2545f491);
  const at = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= map.w || y >= map.h) return T_ROCK;
    return map.tiles[y * map.w + x]!;
  };

  // Smooth brightness field so neighbouring tiles blend instead of forming a checkerboard.
  const cell = 6;
  const gw = Math.ceil(map.w / cell) + 2;
  const gh = Math.ceil(map.h / cell) + 2;
  const grid = Array.from({ length: gw * gh }, () => rng.float());
  const smooth = (fx: number, fy: number): number => {
    const ix = Math.floor(fx), iy = Math.floor(fy);
    let tx = fx - ix, ty = fy - iy;
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);
    const a = grid[iy * gw + ix]!, b = grid[iy * gw + ix + 1]!, c = grid[(iy + 1) * gw + ix]!, d = grid[(iy + 1) * gw + ix + 1]!;
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
  const step = 4;
  for (let y = 0; y < map.h; y++) {
    for (let x = 0; x < map.w; x++) {
      const t = at(x, y);
      const base = BASE[t]!;
      for (let sy = 0; sy < R; sy += step) {
        for (let sx = 0; sx < R; sx += step) {
          const f = 0.9 + 0.2 * smooth((x + sx / R) / cell, (y + sy / R) / cell) + (rng.float() - 0.5) * 0.025;
          ctx.fillStyle = rgb(base, f);
          ctx.fillRect(x * R + sx, y * R + sy, step, step);
        }
      }
      const specks = t === T_WATER ? 1 : 5;
      for (let i = 0; i < specks; i++) {
        const sx = x * R + rng.int(R);
        const sy = y * R + rng.int(R);
        const light = rng.float() < 0.5;
        ctx.fillStyle = t === T_WATER ? 'rgba(120,170,210,0.18)' : light ? 'rgba(255,240,200,0.07)' : 'rgba(0,0,0,0.12)';
        ctx.fillRect(sx, sy, 1 + rng.int(2), 1);
      }
    }
  }

  // Shorelines and cliff shading
  for (let y = 0; y < map.h; y++) {
    for (let x = 0; x < map.w; x++) {
      const t = at(x, y);
      const px = x * R;
      const py = y * R;
      if (t === T_WATER) {
        ctx.fillStyle = 'rgba(150,200,230,0.28)';
        if (at(x, y - 1) !== T_WATER) ctx.fillRect(px, py, R, 2);
        if (at(x - 1, y) !== T_WATER) ctx.fillRect(px, py, 2, R);
        if (at(x + 1, y) !== T_WATER) ctx.fillRect(px + R - 2, py, 2, R);
        if (at(x, y + 1) !== T_WATER) ctx.fillRect(px, py + R - 2, R, 2);
      } else if (t === T_ROCK) {
        ctx.fillStyle = 'rgba(190,175,160,0.22)';
        if (at(x, y - 1) !== T_ROCK) ctx.fillRect(px, py, R, 3);
        if (at(x - 1, y) !== T_ROCK) ctx.fillRect(px, py, 3, R);
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        if (at(x, y + 1) !== T_ROCK) ctx.fillRect(px, py + R - 3, R, 3);
        if (at(x + 1, y) !== T_ROCK) ctx.fillRect(px + R - 3, py, 3, R);
        // a few boulder highlights
        if (rng.float() < 0.35) {
          ctx.fillStyle = rgb(BASE[T_ROCK]!, 1.35, 0.6);
          ctx.beginPath();
          ctx.arc(px + 4 + rng.int(R - 8), py + 4 + rng.int(R - 8), 2 + rng.int(3), 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // drop shadow from rock to the south/east
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        if (at(x, y - 1) === T_ROCK) ctx.fillRect(px, py, R, 4);
        if (at(x - 1, y) === T_ROCK) ctx.fillRect(px, py, 4, R);
      }
    }
  }
  return canvas;
}

/** One pixel per tile, for the minimap. */
export function terrainMiniColors(map: MapData): ImageData {
  const img = new ImageData(map.w, map.h);
  for (let i = 0; i < map.tiles.length; i++) {
    const c = BASE[map.tiles[i]!]!;
    img.data[i * 4] = Math.min(255, c[0] * 1.15);
    img.data[i * 4 + 1] = Math.min(255, c[1] * 1.15);
    img.data[i * 4 + 2] = Math.min(255, c[2] * 1.15);
    img.data[i * 4 + 3] = 255;
  }
  return img;
}
