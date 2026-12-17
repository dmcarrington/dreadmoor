/** Attract mode, stage intro, game over, initials entry, continue, ending. */
import { GRAVE, DIRT, PAL, SCREEN_H, SCREEN_W, TILE, type RGB } from "./config.js";
import { WEAPONS, WEAPON_ORDER } from "./entities.js";
import { blit, circle, fill, fillAll, type Surf } from "./gfx.js";
import type { Game } from "./game.js";
import { Input, type Action, type Bind, type PadMap } from "./input.js";
import { makeLevel, type Level } from "./levels.js";
import { fdiv, int, mod } from "./util.js";
import type { World } from "./world.js";

const INITIALS_KEY = "dreadmoor.initials";
export const ORDINALS = ["1ST", "2ND", "3RD", "4TH", "5TH", "6TH", "7TH", "8TH", "9TH", "10TH"];
export const RAINBOW: RGB[] = [PAL.R, PAL.O, PAL.Y, PAL.E, PAL.C, PAL.B, PAL.P];
const pad = (n: number, w: number) => String(n).padStart(w, "0");

export class Screen {
  t = 0;
  constructor(public game: Game) {}

  update(_inp: Input) {
    this.t += 1;
  }

  draw(_surf: Surf) {}

  /** shared attract-mode backdrop */
  backdrop(surf: Surf, speed = 0.4, dim = true, skyShift = 0) {
    const layers = this.game.assets.bgFor("grave");
    const cam = this.t * speed;
    for (const { img, factor } of layers) {
      const off = mod(-int(cam * factor) + (factor === 0 ? skyShift : 0), SCREEN_W);
      surf.drawImage(img, off - SCREEN_W, 8);
      surf.drawImage(img, off, 8);
    }
    fill(surf, PAL.K, 0, 0, SCREEN_W, 8);
    const tiles = this.game.assets.tilesFor("grave");
    const off = mod(-int(cam), TILE);
    const top = tiles.get(`${DIRT}:top`)!;
    for (let i = 0; i < fdiv(SCREEN_W, TILE) + 2; i++) blit(surf, top, i * TILE + off - TILE, SCREEN_H - 16);
    if (dim) fillAll(surf, [0, 0, 0], 120 / 255);
  }

  text(surf: Surf, s: string, y: number, col?: RGB, scale = 1, x?: number) {
    const f = this.game.assets.font;
    if (x === undefined) f.draw(surf, s, fdiv(SCREEN_W, 2), y, col ?? PAL.W, true, scale, true);
    else f.draw(surf, s, x, y, col ?? PAL.W, true, scale);
  }

  startPressed(inp: Input) {
    return inp.pressed("start") || inp.pressed("fire") || inp.pressed("jump");
  }
}

/** does nothing: the starting screen of a headless (replay) game */
export class Screen0 extends Screen {}

// ----------------------------------------------------------------- attract

export class Title extends Screen {
  constructor(game: Game) {
    super(game);
    game.audio.music("title");
  }

  update(inp: Input) {
    super.update(inp);
    const pad = inp.pads()[0];
    const shop = this.game.online?.shopOpen() && (inp.keyTapped("KeyS") || inp.pressed("back"));
    if (pad && inp.keyTapped("KeyC")) {
      this.game.change(new PadSetup(this.game, pad));
    } else if (shop) {
      this.game.audio.play("select");
      this.game.change(this.game.online!.shopScreen(this.game, () => this.game.toTitle())!);
    } else if (this.startPressed(inp) && this.t > 10) {
      this.game.audio.play("coin");
      this.game.newGame();
    } else if (this.t > 720) {
      this.game.change(new HiScoreScreen(this.game, true));
    }
  }

  draw(surf: Surf) {
    this.backdrop(surf, 0.3, false, 60);
    const spr = this.game.assets.spr;
    const logo = this.game.assets.logo;
    const bob = int(Math.sin(this.t * 0.04) * 2);
    blit(surf, logo, fdiv(SCREEN_W - logo.width, 2), 22 + bob);
    this.text(surf, "A TALE OF STEEL AND BONE", 72, PAL.C);
    if (fdiv(this.t, 30) % 2 === 0) this.text(surf, "PRESS START", 112, PAL.Y);
    const pads = this.game.inp.padNames();
    const padLine = pads.length
      ? "PAD: " + this.game.fontSafe(pads[0]).slice(0, 30)
      : "KEYBOARD  -  PRESS A PAD BUTTON TO USE IT";
    this.text(surf, padLine, pads.length ? 126 : 130, PAL.g);
    if (pads.length) this.text(surf, "C - SET UP PAD BUTTONS", 136, PAL.g);
    const ground = SCREEN_H - 16;
    // knight, a rising zombie, a crow on a grave
    blit(surf, spr.get("kstand"), 60, ground - 24);
    const phase = this.t % 300;
    const rise = Math.min(1.0, phase / 60);
    if (phase < 240) {
      const img = spr.get("zombie", rise >= 1 ? fdiv(this.t, 14) % 2 : 0, true);
      const h = int(24 * rise);
      blit(surf, img, 226, ground - h, 16, h);
    }
    const tiles = this.game.assets.tilesFor("grave");
    blit(surf, tiles.get(`${GRAVE}:top`)!, 270, ground - 16);
    blit(surf, spr.get("crow_perch", 0, true), 270, ground - 28);
    this.text(surf, "(C) 2026 GRAVESIDE SOFTWORKS", 146, PAL.G);
    if (this.game.online?.shopOpen()) {
      this.text(surf, this.game.inp.pads().length ? "S / BACK - SHOP" : "S - SHOP", 158, PAL.Y);
    }
  }
}

export class HiScoreScreen extends Screen {
  constructor(game: Game, public attract = false, public highlight: number | null = null,
              public then: (() => void) | null = null) {
    super(game);
  }

  update(inp: Input) {
    super.update(inp);
    if (this.attract) {
      if (this.startPressed(inp)) {
        this.game.audio.play("coin");
        this.game.newGame();
      } else if (inp.pressed("back")) {
        this.game.toTitle();
      } else if (this.t > 540) {
        this.game.change(this.game.online ? this.game.online.boardScreen(this.game) : new HowTo(this.game));
      }
    } else if ((this.startPressed(inp) && this.t > 40) || this.t > 420) {
      this.then?.();
    }
  }

  draw(surf: Surf) {
    this.backdrop(surf, 0.5);
    this.text(surf, "HALL OF THE FALLEN", 14, RAINBOW[fdiv(this.t, 6) % RAINBOW.length], 2);
    this.text(surf, "RANK   SCORE   NAME  STAGE", 40, PAL.G);
    this.game.scores.table.forEach(([name, score, stage], i) => {
      const y = 54 + i * 12;
      let col = i < 3 ? RAINBOW[(i + fdiv(this.t, 8)) % RAINBOW.length] : PAL.W;
      if (this.highlight === i) col = fdiv(this.t, 8) % 2 ? PAL.Y : PAL.R;
      const line = `${ORDINALS[i].padEnd(4)}  ${String(score).padStart(7)}    ${name.padEnd(3)}   ${stage}`;
      this.text(surf, line, y, col);
    });
    if (this.attract && fdiv(this.t, 30) % 2 === 0) this.text(surf, "PRESS START", SCREEN_H - 12, PAL.Y);
  }
}

export class HowTo extends Screen {
  update(inp: Input) {
    super.update(inp);
    if (this.startPressed(inp)) {
      this.game.audio.play("coin");
      this.game.newGame();
    } else if (inp.pressed("back") || this.t > 900) {
      this.game.toTitle();
    }
  }

  draw(surf: Surf) {
    fillAll(surf, [0, 0, 0]);
    const spr = this.game.assets.spr;
    this.text(surf, "THE ARMOURY", 4, PAL.Y, 2);
    let y = 24;
    for (const w of WEAPON_ORDER) {
      const d = WEAPONS[w];
      blit(surf, spr.get("icon_" + w), 4, y);
      this.text(surf, d.name, y, PAL.W, 1, 28);
      this.text(surf, "+ " + d.good, y + 8, PAL.E, 1, 28);
      this.text(surf, "- " + d.bad, y + 16, PAL.R, 1, 28);
      y += 27;
    }
    y += 2;
    this.text(surf, "MOVE: ARROWS / D-PAD / STICK", y, PAL.C);
    this.text(surf, "JUMP: Z / A     FIRE: X / B     START: ENTER", y + 9, PAL.C);
    this.text(surf, "ONE HIT TAKES YOUR ARMOUR. TWO HITS, YOUR LIFE.", y + 20, PAL.O);
  }
}

// ------------------------------------------------------------------ stages

export class StageIntro extends Screen {
  level: Level;

  constructor(game: Game) {
    super(game);
    game.audio.music("start", false);
    this.level = makeLevel(game.session.stage);
  }

  update(inp: Input) {
    super.update(inp);
    if (this.t > 170 || (this.t > 50 && inp.pressed("start"))) this.game.startPlay();
  }

  draw(surf: Surf) {
    fillAll(surf, [0, 0, 0]);
    const s = this.game.session;
    const L = this.level;
    this.text(surf, L.name, 34, PAL.R, 2);
    this.text(surf, L.subtitle, 58, PAL.Y);
    // route map
    const names = ["GRAVES", "MIRE", "CHAPEL"];
    const xs = [70, 160, 250];
    for (let i = 0; i < xs.length - 1; i++) {
      for (let x = xs[i]; x < xs[i + 1]; x += 6) fill(surf, PAL.N, x, 101, 3, 2);
    }
    xs.forEach((x, i) => {
      const col = i === s.stage ? PAL.R : i > s.stage ? PAL.g : PAL.n;
      circle(surf, PAL.K, x, 102, 7);
      circle(surf, col, x, 102, 6);
      this.text(surf, names[i], 114, i === s.stage ? PAL.W : PAL.g, 1, x - names[i].length * 3);
    });
    if (fdiv(this.t, 10) % 2) blit(surf, this.game.assets.spr.get("kstand"), xs[s.stage] - 8, 74);
    this.text(surf, "KNIGHTS LEFT  " + s.lives, 140, PAL.W);
    if (s.checkpoint) this.text(surf, "FROM THE CHECKPOINT", 152, PAL.C);
    if (s.loop) this.text(surf, "CURSE LEVEL " + (s.loop + 1), 164, PAL.P);
    if (this.t > 60 && fdiv(this.t, 15) % 2 === 0) this.text(surf, "GET READY!", 182, PAL.Y);
  }
}

export class Play extends Screen {
  constructor(game: Game, public world: World) {
    super(game);
  }

  update(inp: Input) {
    this.world.update(inp);
  }

  draw(surf: Surf) {
    this.world.draw(surf);
  }
}

// ---------------------------------------------------------------- game over

export class GameOver extends Screen {
  constructor(game: Game) {
    super(game);
    game.audio.music("gameover", false);
  }

  update(inp: Input) {
    super.update(inp);
    if (this.t > 260 || (this.t > 90 && this.startPressed(inp))) {
      const g = this.game;
      // initials for the local table, or for the online board when it's there to post to
      const canPost = !!g.online && !!g.lastRun && g.session.score > 0;
      if (canPost || g.scores.qualifies(g.session.score)) g.change(new NameEntry(g));
      else g.change(g.continueOffer());
    }
  }

  draw(surf: Surf) {
    fillAll(surf, [0, 0, 0]);
    const r = Math.min(1.0, this.t / 60);
    this.text(surf, "GAME OVER", int(60 * r) + 10, PAL.R, 3);
    if (this.t > 60) {
      this.text(surf, "SCORE " + pad(this.game.session.score, 7), 120, PAL.W);
      blit(surf, this.game.assets.spr.get("dead"), 152, 140);
    }
  }
}

export class NameEntry extends Screen {
  static CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ.-! ";
  letters = [0, 0, 0];
  pos = 0;
  hold = 0;
  done = false;

  constructor(game: Game) {
    super(game);
    game.audio.music("hiscore");
    // start from the initials used last time
    let last = "";
    try {
      last = localStorage.getItem(INITIALS_KEY) || "";
    } catch { /* no storage */ }
    if (last.length === 3) {
      this.letters = Array.from(last, (c) => Math.max(0, NameEntry.CHARS.indexOf(c)));
    }
  }

  update(inp: Input) {
    super.update(inp);
    if (this.done) return;
    const CH = NameEntry.CHARS;
    let d = 0;
    if (inp.down("up") || inp.down("down")) {
      this.hold += 1;
      if (this.hold === 1 || (this.hold > 18 && this.hold % 5 === 0)) d = inp.down("up") ? 1 : -1;
    } else {
      this.hold = 0;
    }
    if (d) {
      this.letters[this.pos] = mod(this.letters[this.pos] + d, CH.length);
      this.game.audio.play("move");
    }
    if (inp.pressed("right") && this.pos < 2) {
      this.pos += 1;
      this.game.audio.play("move");
    }
    if ((inp.pressed("left") || inp.pressed("back")) && this.pos > 0) {
      this.pos -= 1;
      this.game.audio.play("move");
    }
    if (inp.pressed("fire") || inp.pressed("jump") || inp.pressed("start")) {
      this.game.audio.play("select");
      if (this.pos < 2 && !inp.pressed("start")) this.pos += 1;
      else this.finish();
    }
    if (this.t > 60 * 30) this.finish();
  }

  finish() {
    if (this.done) return;
    this.done = true;
    const g = this.game;
    const name = (this.letters.map((i) => NameEntry.CHARS[i]).join("").trimEnd() || "???").padEnd(3);
    try {
      localStorage.setItem(INITIALS_KEY, name);
    } catch { /* no storage */ }
    const score = g.session.score;
    const idx = g.scores.qualifies(score) ? g.scores.insert(name, score, g.session.stageLabel()) : null;
    const next = () => {
      if (idx !== null) g.change(new HiScoreScreen(g, false, idx, () => g.change(g.continueOffer())));
      else g.change(g.continueOffer());
    };
    if (g.online && g.lastRun && score > 0) g.change(g.online.postScreen(g, name, g.lastRun, next));
    else next();
  }

  draw(surf: Surf) {
    fillAll(surf, [0, 0, 0]);
    this.text(surf, "A WORTHY KNIGHT!", 20, RAINBOW[fdiv(this.t, 5) % RAINBOW.length], 2);
    this.text(surf, "SCORE " + pad(this.game.session.score, 7), 48, PAL.W);
    this.text(surf, "ENTER YOUR INITIALS", 66, PAL.C);
    this.letters.forEach((li, i) => {
      const x = fdiv(SCREEN_W, 2) - 42 + i * 30;
      const ch = NameEntry.CHARS[li];
      const col = i === this.pos ? PAL.Y : PAL.W;
      this.game.assets.font.draw(surf, ch !== " " ? ch : "_", x, 90, col, true, 3);
      if (i === this.pos && fdiv(this.t, 8) % 2) fill(surf, PAL.R, x - 1, 115, 17, 2);
    });
    this.text(surf, "UP/DOWN: LETTER   FIRE: NEXT   START: DONE", 140, PAL.g);
    const secs = Math.max(0, 30 - fdiv(this.t, 60));
    this.text(surf, "TIME " + pad(secs, 2), 160, PAL.O);
  }
}

export class Continue extends Screen {
  count = 9;

  constructor(game: Game) {
    super(game);
    game.audio.stopMusic();
  }

  update(inp: Input) {
    super.update(inp);
    if (this.t % 60 === 0) {
      this.count -= 1;
      if (this.count < 0) {
        this.game.change(new HiScoreScreen(this.game, true));
        this.game.audio.music("title");
        return;
      }
      this.game.audio.play("beep");
    }
    if (this.t > 20 && (inp.pressed("start") || inp.pressed("fire") || inp.pressed("jump"))) {
      this.game.audio.play("coin");
      this.game.continueGame();
    }
  }

  draw(surf: Surf) {
    fillAll(surf, [0, 0, 0]);
    this.text(surf, "CONTINUE?", 50, PAL.Y, 2);
    this.text(surf, String(Math.max(0, this.count)), 82, PAL.R, 5);
    this.text(surf, "PRESS START", 132, fdiv(this.t, 20) % 2 ? PAL.W : PAL.g);
    this.text(surf, "SCORE RESETS - THE STAGE DOES NOT", 150, PAL.g);
  }
}

export class Ending extends Screen {
  static LINES = [
    "THE PALE ABBOT IS DUST.",
    "",
    "DAWN CREEPS OVER DREADMOOR",
    "AND THE BELLS FALL SILENT.",
    "",
    "BUT THE DEAD ARE PATIENT...",
    "",
    "THE CURSE STIRS ONCE MORE.",
    "RETURN TO THE GRAVES, KNIGHT,",
    "AND FACE THEM AGAIN - STRONGER.",
  ];

  constructor(game: Game) {
    super(game);
    game.audio.music("victory", false);
  }

  update(inp: Input) {
    super.update(inp);
    const n = Ending.LINES.length;
    if ((this.t > 30 * n + 60 && this.startPressed(inp)) || this.t > 1200) this.game.nextLoop();
  }

  draw(surf: Surf) {
    this.backdrop(surf, 0.2);
    this.text(surf, "VICTORY", 10, PAL.Y, 2);
    Ending.LINES.forEach((l, i) => {
      if (this.t > i * 30) this.text(surf, l, 40 + i * 11, i < 4 ? PAL.W : PAL.C);
    });
    if (this.t > 30 * Ending.LINES.length) {
      this.text(surf, "LOOP BONUS 10000", 160, PAL.Y);
      if (fdiv(this.t, 20) % 2) this.text(surf, "PRESS START", 176, PAL.W);
    }
  }
}

// ------------------------------------------------------------- first visit

/** Browsers keep sound off until the page gets a click or key press, so the
first screen asks for one. A pad button also gets you in, but without sound. */
export class Boot extends Screen {
  update(inp: Input) {
    super.update(inp);
    const padButton = inp.pads().some((p) => p.buttons.some((b) => b.pressed));
    if (!this.game.audio.suspended || padButton) this.game.toTitle();
  }

  draw(surf: Surf) {
    this.backdrop(surf, 0.3, true, 60);
    const logo = this.game.assets.logo;
    blit(surf, logo, fdiv(SCREEN_W - logo.width, 2), 40);
    if (fdiv(this.t, 30) % 2 === 0) this.text(surf, "CLICK OR PRESS ANY KEY", 104, PAL.Y);
  }
}

// ---------------------------------------------------------------- pad setup

const SETUP_STEPS: [Action, string][] = [
  ["up", "D-PAD UP"], ["down", "D-PAD DOWN"], ["left", "D-PAD LEFT"], ["right", "D-PAD RIGHT"],
  ["jump", "JUMP  (A)"], ["fire", "FIRE  (B)"], ["start", "START"], ["back", "BACK / SELECT"],
];

function describe(b: Bind | undefined) {
  if (!b) return "-";
  if (b.t === "b") return "BUTTON " + b.i;
  if (b.t === "h") return "HAT " + b.i;
  return `AXIS ${b.i}${b.dir > 0 ? "+" : "-"}`;
}

/** Press each control in turn; the layout is saved for this pad. */
export class PadSetup extends Screen {
  padId: string;
  name: string;
  map: PadMap = {};
  step = 0;
  phase: "settle" | "listen" | "done" = "settle";
  still = 0;
  rest: number[] | null = null;
  last: number[] = [];
  used = new Set<string>();
  stepT = 0;

  constructor(game: Game, pad: Gamepad) {
    super(game);
    this.padId = pad.id;
    this.name = game.fontSafe(Input.padName(pad)).slice(0, 40);
    game.inp.padsEnabled = false;
  }

  private pad(): Gamepad | null {
    return this.game.inp.pads().find((p) => p.id === this.padId) ?? null;
  }

  private leave(save: boolean) {
    const g = this.game;
    const pad = this.pad();
    if (save && pad) g.inp.setMap(pad, this.map);
    g.inp.padsEnabled = true;
    g.toTitle();
  }

  private next() {
    this.step += 1;
    this.stepT = 0;
    this.phase = this.step >= SETUP_STEPS.length ? "done" : "settle";
  }

  update(inp: Input) {
    super.update(inp);
    const p = this.pad();
    if (!p) return this.leave(false); // unplugged
    if (this.phase === "done") {
      this.stepT += 1;
      if (this.stepT > 100) this.leave(true);
      return;
    }
    if (inp.keyTapped("Escape") || inp.keyTapped("Backspace")) {
      this.game.audio.play("move");
      this.next();
      return;
    }
    const axes = Array.from(p.axes);
    const anyButton = p.buttons.some((b) => b.pressed || b.value > 0.5);
    if (this.phase === "settle") {
      // wait until everything is let go and the axes sit still
      const moved = axes.some((v, i) => Math.abs(v - (this.last[i] ?? v)) > 0.02);
      const nearRest = !this.rest || axes.every((v, i) => Math.abs(v - this.rest![i]) < 0.3);
      this.still = !anyButton && !moved && nearRest ? this.still + 1 : 0;
      this.last = axes;
      if (this.still >= 12) {
        if (!this.rest) this.rest = axes;
        this.phase = "listen";
        this.stepT = 0;
      }
      return;
    }
    this.stepT += 1;
    const [action] = SETUP_STEPS[this.step];
    let bind: Bind | null = null;
    let key = "";
    const bi = p.buttons.findIndex((b, i) => (b.pressed || b.value > 0.5) && !this.used.has("b" + i));
    if (bi >= 0) {
      bind = { t: "b", i: bi };
      key = "b" + bi;
    } else {
      for (let i = 0; i < axes.length; i++) {
        const rest = this.rest![i];
        const d = axes[i] - rest;
        if (Math.abs(d) < 0.6) continue;
        if (Math.abs(rest) > 1.05) {
          // one-axis hat switch: each direction is a distinct value
          const v = Math.round(axes[i] * 100) / 100;
          bind = { t: "h", i, v };
          key = `h${i}:${v}`;
        } else {
          const dir = d > 0 ? 1 : -1;
          bind = { t: "a", i, dir, rest };
          key = `a${i}:${dir}`;
        }
        if (this.used.has(key)) bind = null;
        else break;
      }
    }
    if (bind) {
      this.map[action] = [bind];
      this.used.add(key);
      this.game.audio.play("select");
      this.next();
    } else if (action === "back" && this.stepT > 480) {
      this.next(); // optional: skips itself
    }
  }

  draw(surf: Surf) {
    fillAll(surf, [0, 0, 0]);
    this.text(surf, "PAD SETUP", 6, PAL.Y, 2);
    this.text(surf, this.name, 26, PAL.C);
    SETUP_STEPS.forEach(([action, label], i) => {
      const y = 44 + i * 11;
      const current = i === this.step && this.phase !== "done";
      const col = current ? (fdiv(this.t, 8) % 2 ? PAL.Y : PAL.W) : i < this.step ? PAL.W : PAL.g;
      this.text(surf, (current ? "> " : "  ") + label, y, col, 1, 60);
      this.text(surf, i < this.step || this.phase === "done" ? describe(this.map[action]?.[0]) : "", y, PAL.E, 1, 190);
    });
    let msg = "";
    if (this.phase === "done") msg = "ALL SET - SAVED FOR THIS PAD";
    else if (this.phase === "settle") msg = this.step === 0 ? "LET GO OF EVERYTHING..." : "";
    else msg = "PRESS " + SETUP_STEPS[this.step][1].replace(/ +\(.*\)/, "");
    this.text(surf, msg, 140, PAL.O);
    this.text(surf, "ESC: SKIP THIS ONE   (THE STICK ALWAYS MOVES)", 166, PAL.g);
    this.text(surf, "C ON THE TITLE SCREEN: SET UP AGAIN", 178, PAL.g);
  }
}
