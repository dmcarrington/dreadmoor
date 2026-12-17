/** pygame.draw-style primitives on a 2D canvas, pixel-exact (no anti-aliasing). */
import type { RGB } from "./config.js";
import { css, int } from "./util.js";

export type Surf = CanvasRenderingContext2D;
export type Img = HTMLCanvasElement;

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  const ctx = c.getContext("2d", { willReadFrequently: false })!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

export function fill(s: Surf, col: RGB, x: number, y: number, w: number, h: number) {
  if (w <= 0 || h <= 0) return;
  s.fillStyle = css(col);
  s.fillRect(int(x), int(y), int(w), int(h));
}

export function fillAll(s: Surf, col: RGB, alpha?: number) {
  s.fillStyle = css(col, alpha);
  s.fillRect(0, 0, s.canvas.width, s.canvas.height);
}

/** pygame.draw.rect with width 1 */
export function rectOutline(s: Surf, col: RGB, x: number, y: number, w: number, h: number) {
  fill(s, col, x, y, w, 1);
  fill(s, col, x, y + h - 1, w, 1);
  fill(s, col, x, y, 1, h);
  fill(s, col, x + w - 1, y, 1, h);
}

/** pygame.draw.line, 1px, endpoints inclusive (Bresenham) */
export function line(s: Surf, col: RGB, x0: number, y0: number, x1: number, y1: number) {
  x0 = int(x0); y0 = int(y0); x1 = int(x1); y1 = int(y1);
  if (y0 === y1) return fill(s, col, Math.min(x0, x1), y0, Math.abs(x1 - x0) + 1, 1);
  if (x0 === x1) return fill(s, col, x0, Math.min(y0, y1), 1, Math.abs(y1 - y0) + 1);
  s.fillStyle = css(col);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    s.fillRect(x0, y0, 1, 1);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

/** pygame.draw.circle, filled: bounding box (cx-r, cy-r, 2r, 2r) */
export function circle(s: Surf, col: RGB, cx: number, cy: number, r: number) {
  cx = int(cx); cy = int(cy); r = int(r);
  if (r < 1) return;
  s.fillStyle = css(col);
  for (let py = cy - r; py < cy + r; py++) {
    const dy = py + 0.5 - cy;
    const half = Math.sqrt(Math.max(0, r * r - dy * dy));
    const x0 = Math.round(cx - half), x1 = Math.round(cx + half);
    if (x1 > x0) s.fillRect(x0, py, x1 - x0, 1);
  }
}

/** filled polygon, edges included (scanline) */
export function polygon(s: Surf, col: RGB, pts: [number, number][]) {
  s.fillStyle = css(col);
  const ys = pts.map((p) => p[1]);
  const y0 = Math.min(...ys), y1 = Math.max(...ys);
  for (let y = y0; y <= y1; y++) {
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[(i + 1) % pts.length];
      if (ay === by) {
        if (ay === y) xs.push(ax, bx);
        continue;
      }
      if (y < Math.min(ay, by) || y > Math.max(ay, by)) continue;
      xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
    }
    if (xs.length) {
      const a = Math.round(Math.min(...xs)), b = Math.round(Math.max(...xs));
      s.fillRect(a, y, b - a + 1, 1);
    }
  }
}

/** surf.blit(img, (x, y), area) where area is the top-left w x h of img */
export function blit(s: Surf, img: Img, x: number, y: number, areaW?: number, areaH?: number) {
  x = int(x); y = int(y);
  if (areaW === undefined || areaH === undefined) {
    s.drawImage(img, x, y);
    return;
  }
  const w = Math.min(areaW, img.width), h = Math.min(areaH, img.height);
  if (w <= 0 || h <= 0) return;
  s.drawImage(img, 0, 0, w, h, x, y, w, h);
}
