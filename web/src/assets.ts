/** Sprites, tiles, backdrops and the bitmap font, baked by tools/export_web.py. */
import data from "./generated/gamedata.js";
import type { RGB } from "./config.js";
import { canvas, type Img, type Surf } from "./gfx.js";

type RectArr = [number, number, number, number];
const RECTS = data.rects as unknown as Record<string, RectArr>;
const SPRITES = data.sprites as Record<string, string[]>;
const TILES = data.tiles as Record<string, Record<string, string>>;
const BGS = data.backgrounds as Record<string, { src: string; factor: number }[]>;
const FONT = data.font as Record<string, string>;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, fail) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => fail(new Error("failed to load " + src));
    im.src = src;
  });
}

function cut(atlas: HTMLImageElement, key: string): Img {
  const [x, y, w, h] = RECTS[key];
  const [c, ctx] = canvas(w, h);
  ctx.drawImage(atlas, x, y, w, h, 0, 0, w, h);
  return c;
}

function flipped(src: Img): Img {
  const [c, ctx] = canvas(src.width, src.height);
  ctx.translate(src.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(src, 0, 0);
  return c;
}

function silhouette(src: Img, col = "#fff"): Img {
  const [c, ctx] = canvas(src.width, src.height);
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = col;
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

const PALETTE = data.pal as unknown as Record<string, RGB>;

/** armour colour sets (palette letter -> palette letter) for the armoured knight */
export const SKINS: Record<string, Record<string, string>> = {
  "skin:gold": { G: "Y", g: "O", W: "W" },
  "skin:emerald": { G: "E", g: "e", R: "Y" },
  "skin:shadow": { W: "P", G: "p", g: "v", R: "R" },
};

function recolor(src: Img, map: Record<string, string>): Img {
  const [c, ctx] = canvas(src.width, src.height);
  ctx.drawImage(src, 0, 0);
  const im = ctx.getImageData(0, 0, c.width, c.height);
  const swaps = Object.entries(map).map(([a, b]) => [PALETTE[a], PALETTE[b]] as const);
  const d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    for (const [from, to] of swaps) {
      if (d[i] === from[0] && d[i + 1] === from[1] && d[i + 2] === from[2]) {
        d[i] = to[0];
        d[i + 1] = to[1];
        d[i + 2] = to[2];
        break;
      }
    }
  }
  ctx.putImageData(im, 0, 0);
  return c;
}

export class Sprites {
  frames = new Map<string, Img[]>();
  private base = new Map<string, Img[]>();
  private flipC = new Map<string, Img>();
  private flashC = new Map<string, Img>();
  skin = "";

  constructor(atlas: HTMLImageElement) {
    for (const [name, keys] of Object.entries(SPRITES)) {
      const fr = keys.map((k) => cut(atlas, k));
      this.frames.set(name, fr);
      this.base.set(name, fr);
    }
  }

  /** dress the armoured knight ("k..." sprites) in a skin; "" for plain steel */
  setSkin(id: string) {
    const map = SKINS[id];
    this.skin = map ? id : "";
    for (const [name, fr] of this.base) {
      if (name[0] !== "k") continue;
      this.frames.set(name, map ? fr.map((f) => recolor(f, map)) : fr);
    }
    this.flipC.clear();
    this.flashC.clear();
  }

  get(name: string, i = 0, flip = false, flash = false): Img {
    const fr = this.frames.get(name);
    if (!fr) throw new Error("no sprite " + name);
    const idx = ((i % fr.length) + fr.length) % fr.length;
    const s = fr[idx];
    if (flash) {
      const key = `${name}|${idx}|${flip}`;
      let f = this.flashC.get(key);
      if (!f) {
        f = silhouette(s);
        if (flip) f = flipped(f);
        this.flashC.set(key, f);
      }
      return f;
    }
    if (flip) {
      const key = `${name}|${idx}`;
      let f = this.flipC.get(key);
      if (!f) {
        f = flipped(s);
        this.flipC.set(key, f);
      }
      return f;
    }
    return s;
  }
}

export class Font {
  static CW = 6;
  static CH = 8;
  private masks = new Map<string, Img>();
  private cache = new Map<string, Img>();

  constructor() {
    for (const [ch, rowsStr] of Object.entries(FONT)) {
      const rows = rowsStr.split(" ");
      const [c, ctx] = canvas(5, 7);
      ctx.fillStyle = "#fff";
      rows.forEach((r, y) => {
        for (let x = 0; x < r.length; x++) if (r[x] === "X") ctx.fillRect(x, y, 1, 1);
      });
      this.masks.set(ch, c);
    }
  }

  glyph(ch: string, color: RGB): Img {
    const key = ch + "|" + color.join(",");
    let g = this.cache.get(key);
    if (!g) {
      const base = this.masks.get(ch) ?? this.masks.get("?")!;
      g = silhouette(base, `rgb(${color[0]},${color[1]},${color[2]})`);
      this.cache.set(key, g);
    }
    return g;
  }

  width(text: string, scale = 1) {
    return text.length * Font.CW * scale;
  }

  has(ch: string) {
    return this.masks.has(ch);
  }

  draw(s: Surf, text: string, x: number, y: number, color: RGB = [255, 255, 255],
       shadow = true, scale = 1, center = false) {
    text = text.toUpperCase();
    if (center) x = x - Math.floor(this.width(text, scale) / 2);
    x = Math.trunc(x);
    y = Math.trunc(y);
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const gx = x + i * Font.CW * scale;
      if (shadow) s.drawImage(this.glyph(ch, [0, 0, 0]), gx + scale, y + scale, 5 * scale, 7 * scale);
      s.drawImage(this.glyph(ch, color), gx, y, 5 * scale, 7 * scale);
    }
  }
}

export type TileSet = Map<string, Img>; // "tileId:var" -> image
export type Backdrop = { img: HTMLImageElement; factor: number }[];

export class Assets {
  spr!: Sprites;
  font = new Font();
  logo!: Img;
  private tiles = new Map<string, TileSet>();
  private bgs = new Map<string, Backdrop>();

  async load(base: string) {
    const atlas = await loadImage(base + "assets/atlas.png");
    this.spr = new Sprites(atlas);
    this.logo = cut(atlas, "logo");
    for (const [theme, map] of Object.entries(TILES)) {
      const t: TileSet = new Map();
      for (const [k, key] of Object.entries(map)) t.set(k, cut(atlas, key));
      this.tiles.set(theme, t);
    }
    for (const [theme, layers] of Object.entries(BGS)) {
      const imgs = await Promise.all(layers.map((l) => loadImage(base + l.src)));
      this.bgs.set(theme, imgs.map((img, i) => ({ img, factor: layers[i].factor })));
    }
  }

  tilesFor(theme: string): TileSet {
    return this.tiles.get(theme)!;
  }

  bgFor(theme: string): Backdrop {
    return this.bgs.get(theme)!;
  }
}
