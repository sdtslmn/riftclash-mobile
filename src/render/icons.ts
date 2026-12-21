import { Container, Graphics, Rectangle, type Renderer } from 'pixi.js';
import { TILE_PX } from '../config';
import { BUILDINGS, UNITS, isBuildingType, isUnitType } from '../sim/defs';
import type { EntityType } from '../sim/types';
import { drawBuilding, drawOre, drawTurretBarrel } from './shapes';
import { buildUnitSprite } from './sprites';

/**
 * HUD icons are rendered from the same vector drawings as the units and
 * buildings on the map, so the two always match. Rendered once per type and
 * colour, then cached as data URLs.
 */
const SIZE = 96;
let pixi: Renderer | null = null;
const cache = new Map<string, string>();

export function initIcons(renderer: Renderer): void {
  pixi = renderer;
}

function cssToNum(css: string): number {
  return parseInt(css.replace('#', ''), 16) || 0xffffff;
}

function draw(type: EntityType, color: number): Container {
  const holder = new Container();
  if (isUnitType(type)) {
    const sp = buildUnitSprite(type, color, SIZE * 0.3);
    // Face up and to the right so long weapons fill the square.
    sp.body.rotation = -Math.PI / 4;
    holder.addChild(sp.root);
  } else if (isBuildingType(type)) {
    const def = BUILDINGS[type];
    const g = new Graphics();
    drawBuilding(g, type, color, def.w * TILE_PX, def.h * TILE_PX, true);
    holder.addChild(g);
    if (def.damage > 0) {
      const top = new Graphics();
      drawTurretBarrel(top, color, 22, type);
      top.rotation = -0.5;
      holder.addChild(top);
    }
  } else {
    const g = new Graphics();
    drawOre(g, TILE_PX * 1.6);
    holder.addChild(g);
  }
  return holder;
}

export function entityIconUrl(type: EntityType, css: string): string {
  const key = `${type}|${css}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (!pixi) return '';
  const content = draw(type, cssToNum(css));
  const frame = new Container();
  frame.addChild(content);
  const b = content.getLocalBounds();
  const pad = isUnitType(type) && UNITS[type].radius < 100 ? 10 : 4;
  const k = Math.min((SIZE - pad * 2) / b.width, (SIZE - pad * 2) / b.height);
  content.scale.set(k);
  content.position.set(SIZE / 2 - (b.x + b.width / 2) * k, SIZE / 2 - (b.y + b.height / 2) * k);
  const canvas = pixi.extract.canvas({ target: frame, frame: new Rectangle(0, 0, SIZE, SIZE), clearColor: [0, 0, 0, 0] }) as HTMLCanvasElement;
  const url = canvas.toDataURL('image/png');
  frame.destroy({ children: true });
  cache.set(key, url);
  return url;
}

/** An <img> tag for the HUD. */
export function entityIcon(type: EntityType, css: string, size = 40): string {
  const url = entityIconUrl(type, css);
  return url ? `<img class="ico" src="${url}" width="${size}" height="${size}" alt="" draggable="false">` : '';
}
