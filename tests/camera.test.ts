import { describe, expect, it } from 'vitest';
import { Camera } from '../src/render/camera';

describe('Camera', () => {
  it('keeps looking at the same point through viewport resizes', () => {
    const c = new Camera(3072, 3072);
    c.topInset = 36;
    c.bottomInset = 200;
    c.viewW = 0;
    c.viewH = 0;
    c.centerOn(1500, 1500);
    c.resize(1200, 800);
    c.resize(1200, 609);
    const [sx, sy] = c.worldToScreen(1500, 1500);
    expect(sx).toBeCloseTo(600, 0);
    expect(sy).toBeCloseTo(36 + (609 - 236) / 2, 0);
  });
  it('clamps to the map edges', () => {
    const c = new Camera(3072, 3072);
    c.viewW = 1200;
    c.viewH = 800;
    c.centerOn(0, 0);
    expect(c.x).toBeCloseTo(0);
    expect(c.y).toBeCloseTo(0);
  });
});
