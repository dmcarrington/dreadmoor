/** Small helpers that mirror Python / pygame semantics the game logic relies on. */
import type { RGB } from "./config.js";

/** Python's % (result has the sign of the divisor). */
export function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

/** Python's // */
export const fdiv = (a: number, b: number) => Math.floor(a / b);
/** Python's int() on a float */
export const int = Math.trunc;

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// ---- random ---------------------------------------------------------------
// Game logic must be exactly repeatable so the score server can replay a run
// from its seed and inputs: everything that affects play draws from `rng`,
// which is re-seeded at the start of every credit. Purely visual randomness
// (screen shake) uses `fx` so drawing never disturbs the game's sequence.

function makeRng(next: () => number) {
  return {
    random: () => next(),
    uniform: (a: number, b: number) => a + (b - a) * next(),
    /** integer in [a, b) */
    randrange: (a: number, b: number) => a + Math.floor(next() * (b - a)),
    /** integer in [a, b] */
    randint: (a: number, b: number) => a + Math.floor(next() * (b - a + 1)),
    choice<T>(xs: readonly T[]): T {
      return xs[Math.floor(next() * xs.length)];
    },
  };
}

let state = (Math.random() * 4294967296) >>> 0;
function mulberry32() {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export const rng = Object.assign(makeRng(mulberry32), {
  seed(s: number) {
    state = s >>> 0;
  },
});

export const fx = makeRng(Math.random);

/** sin() from + - * / only, so every JS engine gets bit-identical results
(Math.sin is not specified that tightly). Error < 3e-12. */
export function dsin(x: number): number {
  const TAU = 6.283185307179586, PI = 3.141592653589793, HALF = 1.5707963267948966;
  let r = x - Math.round(x / TAU) * TAU;
  if (r > HALF) r = PI - r;
  else if (r < -HALF) r = -PI - r;
  const r2 = r * r;
  // Taylor series to x^15
  let term = r, sum = r;
  for (let n = 1; n <= 7; n++) {
    term = (-term * r2) / ((2 * n) * (2 * n + 1));
    sum += term;
  }
  return sum;
}

/** hypot() via sqrt, which IEEE 754 requires to be correctly rounded */
export const dhypot = (x: number, y: number) => Math.sqrt(x * x + y * y);

/** Seeded generator (mulberry32) for anything that must be repeatable. */
export function seeded(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { random: next, uniform: (a: number, b: number) => a + (b - a) * next() };
}

/** pygame.Rect with integer fields. */
export class Rect {
  constructor(public x: number, public y: number, public w: number, public h: number) {
    this.x = int(x);
    this.y = int(y);
    this.w = int(w);
    this.h = int(h);
  }
  get left() { return this.x; }
  get top() { return this.y; }
  get right() { return this.x + this.w; }
  get bottom() { return this.y + this.h; }
  get centerx() { return this.x + Math.floor(this.w / 2); }
  get centery() { return this.y + Math.floor(this.h / 2); }
  colliderect(o: Rect): boolean {
    if (this.w <= 0 || this.h <= 0 || o.w <= 0 || o.h <= 0) return false;
    return this.x < o.x + o.w && o.x < this.x + this.w && this.y < o.y + o.h && o.y < this.y + this.h;
  }
  inflate(dx: number, dy: number): Rect {
    // pygame: x -= dx / 2 with C integer division
    return new Rect(this.x - Math.trunc(dx / 2), this.y - Math.trunc(dy / 2), this.w + dx, this.h + dy);
  }
}

const cssCache = new Map<string, string>();
export function css(c: RGB | readonly number[], alpha?: number): string {
  const key = c.join(",") + (alpha === undefined ? "" : "/" + alpha);
  let s = cssCache.get(key);
  if (!s) {
    s = alpha === undefined ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
    cssCache.set(key, s);
  }
  return s;
}
