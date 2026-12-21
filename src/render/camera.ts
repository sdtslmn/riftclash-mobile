export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 2.4;

/**
 * Camera in CSS pixels. (x, y) is the world pixel at the top-left of the screen.
 * The insets are screen pixels covered by HUD on each side. The camera may scroll that
 * far past the map edge, so nothing in a corner stays stuck under a button.
 */
export class Camera {
  x = 0;
  y = 0;
  zoom = 1;
  viewW = 800;
  viewH = 600;
  topInset = 0;
  bottomInset = 0;
  leftInset = 0;
  rightInset = 0;

  constructor(public mapW: number, public mapH: number) {}

  get visibleW(): number {
    return this.viewW / this.zoom;
  }

  get visibleH(): number {
    return this.viewH / this.zoom;
  }

  /** World point at the middle of the uncovered part of the screen, kept so resizes do not drift. */
  private focusX = 0;
  private focusY = 0;

  private get midX(): number {
    return this.leftInset + (this.viewW - this.leftInset - this.rightInset) / 2;
  }

  private get midY(): number {
    return this.topInset + (this.viewH - this.topInset - this.bottomInset) / 2;
  }

  resize(w: number, h: number): void {
    if (w === this.viewW && h === this.viewH) return;
    this.viewW = w;
    this.viewH = h;
    this.centerOn(this.focusX, this.focusY);
  }

  private remember(): void {
    this.focusX = this.x + this.midX / this.zoom;
    this.focusY = this.y + this.midY / this.zoom;
  }

  clamp(): void {
    const z = this.zoom;
    const minX = -this.leftInset / z;
    const maxX = this.mapW - this.visibleW + this.rightInset / z;
    const minY = -this.topInset / z;
    const maxY = this.mapH - this.visibleH + this.bottomInset / z;
    this.x = maxX < minX ? (minX + maxX) / 2 : Math.min(Math.max(this.x, minX), maxX);
    this.y = maxY < minY ? (minY + maxY) / 2 : Math.min(Math.max(this.y, minY), maxY);
  }

  screenToWorld(sx: number, sy: number): [number, number] {
    return [sx / this.zoom + this.x, sy / this.zoom + this.y];
  }

  worldToScreen(wx: number, wy: number): [number, number] {
    return [(wx - this.x) * this.zoom, (wy - this.y) * this.zoom];
  }

  centerOn(wx: number, wy: number): void {
    this.focusX = wx;
    this.focusY = wy;
    this.x = wx - this.midX / this.zoom;
    this.y = wy - this.midY / this.zoom;
    this.clamp();
  }

  zoomAt(sx: number, sy: number, factor: number): void {
    const [wx, wy] = this.screenToWorld(sx, sy);
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * factor));
    this.x = wx - sx / this.zoom;
    this.y = wy - sy / this.zoom;
    this.clamp();
    this.remember();
  }

  pan(dx: number, dy: number): void {
    this.x += dx / this.zoom;
    this.y += dy / this.zoom;
    this.clamp();
    this.remember();
  }
}
