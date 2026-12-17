/** A stage in play: spawning, collisions, camera, HUD, checkpoint, timer, boss. */
import type { AudioPort } from "./audio.js";
import type { Backdrop, Font, Sprites, TileSet } from "./assets.js";
import { BOSSES, type Boss } from "./bosses.js";
import {
  BOG, DIRT, EMPTY, GRAVE, HUD_H, LEVEL_TIME, PAL, ROWS, SCREEN_H, SCREEN_W, SOLID, STONE, TILE,
  VIEW_Y, type RGB,
} from "./config.js";
import {
  Bat, Chest, Crow, Enemy, Fire, Flag, Item, Mover, Particle, Plant, Player, Popup, WEAPONS, Zombie,
  type Drawable, type Hazard, type Shot,
} from "./entities.js";
import { blit, fill, fillAll, line, rectOutline, type Surf } from "./gfx.js";
import type { Game } from "./game.js";
import type { Input } from "./input.js";
import { makeLevel, type Level } from "./levels.js";
import { fdiv, fx, int, mod, Rect, rng } from "./util.js";

const ITEM_SCORE: Record<string, number> = { coin: 200, bag: 500, chalice: 1000 };

const pad = (n: number, w: number) => String(n).padStart(w, "0");

export class World {
  audio: AudioPort;
  spr: Sprites;
  font: Font;
  L: Level;
  tileImgs: TileSet;
  bg: Backdrop;
  loop: number;
  speedMul: number;
  bossMul: number;
  arenaL: number;
  arenaR: number;

  shots: Shot[] = [];
  enemyShots: Hazard[] = [];
  enemies: Enemy[] = [];
  items: Item[] = [];
  particles: Particle[] = [];
  fx: Drawable[] = [];
  popups: Popup[] = [];
  movers: Mover[] = [];
  flags: Flag[] = [];
  spawned: boolean[] = [];
  player!: Player;
  camX = 0;
  frame = 0;
  timeLeft = 0;
  checkpoint = false;
  boss: Boss | null = null;
  bossStarted = false;
  bossTimer = 0;
  locked = false;
  clearT = 0;
  bonus = 0;
  doneT = 0;
  zombieT = 90;
  shakeT = 0;
  lightning = 0;
  thunderAt = 0;
  nextFlash = 0;
  paused = false;

  constructor(public game: Game, atCheckpoint = false) {
    this.audio = game.audio;
    this.spr = game.assets.spr;
    this.font = game.assets.font;
    const s = game.session;
    this.L = makeLevel(s.stage);
    this.tileImgs = game.assets.tilesFor(this.L.theme);
    this.bg = game.assets.bgFor(this.L.theme);
    this.loop = s.loop;
    this.speedMul = 1.0 + 0.25 * this.loop;
    this.bossMul = 1.0 + 0.3 * this.loop;
    this.arenaL = this.L.arena_x * TILE;
    this.arenaR = this.arenaL + SCREEN_W;
    this.reset(atCheckpoint);
  }

  // ------------------------------------------------------------- setup
  reset(atCheckpoint: boolean) {
    const L = this.L;
    this.shots = [];
    this.enemyShots = [];
    this.enemies = [];
    this.items = [];
    this.particles = [];
    this.fx = [];
    this.popups = [];
    this.movers = [];
    this.flags = [];
    this.spawned = L.spawns.map(() => false);
    L.spawns.forEach(([kind, px, py, ex], i) => {
      if (kind === "mover") {
        this.movers.push(new Mover(px, py + TILE - 8, ex.x0, ex.x1, ex.speed * this.speedMul));
        this.spawned[i] = true;
      } else if (kind === "flag") {
        const f = new Flag(px, py + TILE);
        f.active = atCheckpoint;
        this.flags.push(f);
        this.spawned[i] = true;
      }
    });
    const px = atCheckpoint ? L.checkpoint_x : L.start_x;
    const gy = this.surfaceBelow(fdiv(px, TILE), 0) || 9 * TILE;
    this.player = new Player(px, gy - 20);
    if (this.game.session.boosts.includes("boost:dagger")) this.player.weapon = "dagger";
    this.camX = Math.max(0, Math.min(L.w * TILE - SCREEN_W, px - 120));
    this.frame = 0;
    this.timeLeft = LEVEL_TIME * 60;
    this.checkpoint = atCheckpoint;
    this.boss = null;
    this.bossStarted = false;
    this.bossTimer = 0;
    this.locked = false;
    this.clearT = 0;
    this.bonus = 0;
    this.doneT = 0;
    this.zombieT = 90;
    this.shakeT = 0;
    this.lightning = 0;
    this.thunderAt = 0;
    this.nextFlash = rng.randrange(240, 600);
    this.paused = false;
    this.audio.music(L.music);
  }

  surfaceBelow(col: number, fromRow: number): number | null {
    for (let r = Math.max(1, fromRow); r < ROWS; r++) {
      if (SOLID.has(this.tile(col, r)) && !SOLID.has(this.tile(col, r - 1))) return r * TILE;
    }
    return null;
  }

  // ------------------------------------------------------------- queries
  tile(tx: number, ty: number): number {
    if (ty < 0) return tx >= 0 && tx < this.L.w ? EMPTY : STONE;
    if (ty >= ROWS) return EMPTY;
    if (tx < 0 || tx >= this.L.w) return STONE;
    return this.L.tiles[ty][tx];
  }

  solidPx(px: number, py: number) {
    return SOLID.has(this.tile(fdiv(px, TILE), fdiv(py, TILE)));
  }

  // ------------------------------------------------------------- effects
  addScore(pts: number, x?: number, y?: number) {
    if (x !== undefined && y !== undefined) this.popups.push(new Popup(x, y, String(pts)));
    if (this.game.session.add(pts)) {
      this.audio.play("checkpoint");
      this.popups.push(new Popup(this.player.cx, this.player.y - 10, "1UP", PAL.Y));
    }
  }

  shake(n: number) {
    this.shakeT = Math.max(this.shakeT, n);
  }

  sparks(x: number, y: number, color?: RGB) {
    for (let i = 0; i < 5; i++) {
      this.particles.push(new Particle(x, y, rng.uniform(-1.5, 1.5), rng.uniform(-2, 0.5),
        color ?? PAL.Y, rng.randrange(8, 16), 0.1));
    }
  }

  gore(x: number, y: number, colors: RGB[], n = 16) {
    for (let i = 0; i < n; i++) {
      this.particles.push(new Particle(x, y, rng.uniform(-2, 2), rng.uniform(-3.5, -0.5),
        rng.choice(colors), rng.randrange(20, 45), 0.18, rng.choice([1, 1, 2])));
    }
  }

  splash(x: number, y: number) {
    for (let i = 0; i < 12; i++) {
      this.particles.push(new Particle(x, y, rng.uniform(-1.5, 1.5), rng.uniform(-3, -1),
        this.L.theme !== "chapel" ? PAL.E : PAL.R, 30, 0.15, 2));
    }
  }

  rollItem(treasureOnly = false, chest = false): string {
    const p = this.player;
    if (chest && !p.armor && rng.random() < 0.6) return "armor";
    if (!treasureOnly && rng.random() < (chest ? 0.5 : 0.45)) {
      return "weapon:" + rng.choice(Object.keys(WEAPONS).filter((w) => w !== p.weapon));
    }
    return rng.choice(chest ? ["coin", "coin", "bag", "chalice"] : ["coin", "coin", "bag"]);
  }

  bossDying() {
    this.enemyShots.length = 0;
    for (const e of this.enemies) if (!e.isBoss) e.dead = true;
    this.audio.stopMusic();
  }

  // ------------------------------------------------------------- update
  update(inp: Input) {
    if (inp.pressed("start") && !this.clearT && this.player.state !== "dead") {
      this.paused = !this.paused;
      this.audio.play("select");
    }
    if (this.paused) {
      if (inp.pressed("back")) this.game.toTitle();
      return;
    }
    this.frame += 1;
    const p = this.player;
    const L = this.L;

    for (const m of this.movers) m.update();
    p.updatePlayer(this, inp);

    // level bounds / arena lock
    if (this.locked) {
      p.x = Math.max(this.arenaL, Math.min(this.arenaR - p.w, p.x));
      if (this.boss && this.boss.rooted && this.boss.state !== "dying") {
        // no hiding behind a rooted boss
        p.x = Math.min(p.x, this.boss.x + 20 - p.w);
      }
    }
    p.x = Math.max(0, Math.min(L.w * TILE - p.w, p.x));

    this.spawn();
    this.zombies();
    this.bossLogic();

    for (const e of this.enemies) e.update(this);
    for (const o of this.shots) o.update(this);
    for (const o of this.enemyShots) o.update(this);
    for (const o of this.items) o.update(this);
    for (const o of this.particles) o.update();
    for (const o of this.fx) o.update?.(this);
    for (const o of this.popups) o.update();
    this.collide();
    const alive = <T extends { dead: boolean }>(xs: T[]) => xs.filter((o) => !o.dead);
    this.enemies = alive(this.enemies);
    this.shots = alive(this.shots);
    this.enemyShots = alive(this.enemyShots);
    this.items = alive(this.items);
    this.particles = alive(this.particles);
    this.fx = alive(this.fx);
    this.popups = alive(this.popups);
    // cull far-away non-boss enemies
    this.enemies = this.enemies.filter((e) => e.isBoss || (this.camX - 200 < e.x && e.x < this.camX + SCREEN_W + 200));

    // checkpoint
    if (!this.checkpoint && p.x >= L.checkpoint_x && p.state !== "dead") {
      this.checkpoint = true;
      this.game.session.checkpoint = true;
      for (const f of this.flags) f.active = true;
      this.audio.play("checkpoint");
      this.popups.push(new Popup(p.cx, p.y - 12, "CHECKPOINT", PAL.Y));
    }

    // timer
    if (p.state !== "dead" && !this.clearT) {
      this.timeLeft -= 1;
      if (this.timeLeft <= 20 * 60 && this.timeLeft % 60 === 0) this.audio.play("beep");
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        p.die(this);
      }
    }

    this.camera();
    this.weather();
    if (this.shakeT) this.shakeT -= 1;

    if (p.state === "dead" && p.deadT > 150) {
      this.game.playerDied();
      return;
    }
    if (this.clearT) this.clearSequence();
  }

  private spawn() {
    const lo = this.camX - 24, hi = this.camX + SCREEN_W + 24;
    this.L.spawns.forEach(([kind, px, py], i) => {
      if (this.spawned[i] || !(lo <= px && px <= hi)) return;
      this.spawned[i] = true;
      const ground = py + TILE;
      let e: Enemy;
      if (kind === "zombie") e = new Zombie(px + 3, ground, this.L.theme === "chapel", this.speedMul, false);
      else if (kind === "plant") {
        const volley = 1 + 2 * Math.min(2, this.loop + (this.L.theme === "forest" ? 1 : 0));
        e = new Plant(px, ground, Math.min(5, volley));
      } else if (kind === "crow") e = new Crow(px, ground);
      else if (kind === "bat") e = new Bat(px, py);
      else if (kind === "chest") e = new Chest(px, ground);
      else return;
      this.enemies.push(e);
    });
  }

  private zombies() {
    const p = this.player;
    if (this.bossStarted || p.state === "dead") return;
    if (!this.L.zombie_zones.some(([a, b]) => a <= p.x && p.x <= b)) return;
    this.zombieT -= 1;
    if (this.zombieT > 0) return;
    this.zombieT = int(rng.randrange(80, 160) / this.speedMul);
    if (this.enemies.filter((e) => e instanceof Zombie).length >= 3 + this.loop) return;
    for (let k = 0; k < 6; k++) {
      const x = p.cx + rng.choice([-1, 1]) * rng.uniform(36, 140);
      if (!(this.camX + 8 < x && x < this.camX + SCREEN_W - 16)) continue;
      const col = fdiv(x, TILE);
      let best: number | null = null;
      for (let r = 1; r < ROWS; r++) {
        const t = this.tile(col, r);
        if ((t === DIRT || t === STONE) && this.tile(col, r - 1) === EMPTY) {
          if (best === null || Math.abs(r * TILE - p.bottom) < Math.abs(best - p.bottom)) best = r * TILE;
        }
      }
      if (best === null) continue;
      // need floor under the full body width too
      const under = this.tile(fdiv(x + 10, TILE), fdiv(best, TILE));
      if (under !== DIRT && under !== STONE) continue;
      this.enemies.push(new Zombie(x - 5, best, this.L.theme === "chapel", this.speedMul));
      return;
    }
  }

  private bossLogic() {
    const p = this.player;
    if (!this.bossStarted && p.x > this.arenaL + 40 && p.state !== "dead") {
      this.bossStarted = true;
      this.locked = true;
      this.bossTimer = 70;
      this.audio.stopMusic();
      for (const e of this.enemies) if (e.x < this.arenaL) e.dead = true;
    }
    if (this.bossStarted && this.boss === null && this.bossTimer) {
      this.bossTimer -= 1;
      if (this.bossTimer === 0) {
        const cls = BOSSES[this.L.boss];
        const b = this.L.boss === "abbot"
          ? new cls(this.arenaL + SCREEN_W / 2 - 15, 9 * TILE, this)
          : new cls(this.arenaR - 90, 9 * TILE, this);
        this.boss = b;
        this.enemies.push(b);
        this.audio.music("boss");
      }
    }
    if (this.boss && this.boss.dead && !this.clearT) {
      this.clearT = 1;
      this.audio.music("clear", false);
    }
  }

  private clearSequence() {
    this.clearT += 1;
    const t = this.clearT;
    if (t < 200) return;
    if (this.timeLeft >= 60) {
      // tally one second of remaining time per frame
      this.timeLeft -= 60;
      this.bonus += 50;
      this.addScore(50);
      if (t % 2 === 0) this.audio.play("move");
    } else {
      this.timeLeft = 0;
      if (!this.doneT) this.doneT = t;
      else if (t - this.doneT > 90) this.game.stageCleared();
    }
  }

  private collide() {
    const p = this.player;
    // player shots -> enemies
    for (const s of this.shots) {
      if (s.dead) continue;
      for (const e of this.enemies) {
        if (e.dead || s.dead) continue;
        const res = e.receive(this, s);
        if (res === null) continue;
        if (res === "block") {
          if (!(s instanceof Fire)) {
            this.audio.play("tink");
            this.sparks(s.cx, s.cy, PAL.W);
            s.dead = true;
          }
          continue;
        }
        if (s instanceof Fire) {
          if (!s.canHit(e)) continue;
        } else if (s.pierce) {
          if (s.hits.has(e)) continue;
          s.hits.add(e);
        }
        if (e.takeHit(this, s.dmg, s)) {
          this.sparks(s.cx, s.cy);
          s.onHit(this, e);
        }
      }
    }
    // shot-breaking weapons
    for (const s of this.shots) {
      if (!s.destroysShots || s.dead) continue;
      for (const es of this.enemyShots) {
        if (es.destructible && !es.dead && s.rect.colliderect(es.rect)) {
          es.dead = true;
          this.audio.play("tink");
          const r = es.rect;
          this.sparks(es.cx ?? r.centerx, es.cy ?? r.centery, PAL.W);
        }
      }
    }
    // hazards -> player
    if ((p.state === "normal" || p.state === "climb" || p.state === "hurt") && !p.invuln) {
      const hb = p.hurtbox();
      let touched = false;
      for (const e of this.enemies) {
        if (e.dead || !e.contact || !e.contactActive) continue;
        if (e.hitbox().colliderect(hb)) {
          p.hurt(this, e.cx);
          touched = true;
          break;
        }
      }
      if (!touched) {
        for (const es of this.enemyShots) {
          const r = es.rect;
          if (es.harmful && !es.dead && r.colliderect(hb)) {
            p.hurt(this, r.centerx);
            if (es.destructible || es.kind === "hellfire") es.dead = true;
            break;
          }
        }
      }
    }
    // pickups
    if (p.state !== "dead") {
      const pr = p.rect;
      for (const it of this.items) {
        if (!it.dead && it.rect.colliderect(pr)) {
          it.dead = true;
          this.collect(it);
        }
      }
    }
  }

  private collect(it: Item) {
    const p = this.player;
    const k = it.kind;
    if (k.startsWith("weapon:")) {
      p.weapon = k.slice(7);
      this.audio.play("weapon");
      this.popups.push(new Popup(p.cx, p.y - 10, WEAPONS[p.weapon].name, PAL.Y));
    } else if (k === "armor") {
      if (p.armor) this.addScore(1000, p.cx, p.y - 10);
      else {
        p.armor = true;
        this.popups.push(new Popup(p.cx, p.y - 10, "ARMOUR", PAL.C));
      }
      this.audio.play("pickup");
    } else {
      this.addScore(ITEM_SCORE[k], it.cx, it.y);
      this.audio.play("treasure");
    }
  }

  private camera() {
    const p = this.player;
    const maxc = this.L.w * TILE - SCREEN_W;
    let target: number;
    if (this.locked) target = this.arenaL;
    else target = Math.min(p.cx - 130 - p.facing * 10, this.arenaL);
    target = Math.max(0, Math.min(maxc, target));
    this.camX += (target - this.camX) * 0.12;
    if (Math.abs(target - this.camX) < 0.5) this.camX = target;
  }

  private weather() {
    if (this.L.theme === "grave") {
      this.nextFlash -= 1;
      if (this.nextFlash <= 0) {
        this.lightning = 8;
        this.thunderAt = this.frame + 25;
        this.nextFlash = rng.randrange(400, 900);
      }
      if (this.lightning) this.lightning -= 1;
      if (this.frame === this.thunderAt) this.audio.play("thunder");
      if (this.frame % 2 === 0) {
        // drizzle
        const x = this.camX + rng.uniform(0, SCREEN_W + 60);
        this.particles.push(new Particle(x, -4, -1.2, 4.5, [110, 110, 160], 45, 0));
      }
    } else if (this.L.theme === "forest") {
      if (this.frame % 20 === 0) {
        const x = this.camX + rng.uniform(0, SCREEN_W);
        this.particles.push(new Particle(x, rng.uniform(40, 150), rng.uniform(-0.3, 0.3),
          rng.uniform(-0.3, 0.1), [200, 255, 120], 120, 0));
      }
    } else if (this.frame % 30 === 0) {
      const x = this.camX + rng.uniform(0, SCREEN_W);
      this.particles.push(new Particle(x, 18, 0, 0.4, [120, 100, 90], 300, 0.0));
    }
  }

  // ------------------------------------------------------------- draw
  draw(surf: Surf) {
    let sx = 0, sy = 0;
    if (this.shakeT) {
      sx = fx.randint(-2, 2);
      sy = fx.randint(-2, 2);
    }
    const cam = int(this.camX) - sx;
    const ox = -cam, oy = VIEW_Y + sy;
    surf.save();
    surf.beginPath();
    surf.rect(0, VIEW_Y, SCREEN_W, SCREEN_H - VIEW_Y);
    surf.clip();
    for (const { img, factor } of this.bg) {
      const off = mod(-int(cam * factor), SCREEN_W);
      surf.drawImage(img, off - SCREEN_W, oy);
      surf.drawImage(img, off, oy);
    }
    if (this.lightning && this.lightning % 3 !== 1) fillAll(surf, [220, 220, 255], 110 / 255);
    this.drawTiles(surf, cam, oy);
    const spr = this.spr;
    for (const o of this.flags) o.draw(surf, ox, oy, spr);
    for (const o of this.movers) o.draw(surf, ox, oy);
    for (const o of this.items) o.draw(surf, ox, oy, spr);
    for (const e of this.enemies) if (!e.isBoss) e.draw(surf, ox, oy, spr);
    if (this.boss) this.boss.draw(surf, ox, oy, spr);
    this.player.draw(surf, ox, oy, spr);
    for (const o of this.shots) o.draw(surf, ox, oy, spr);
    for (const o of this.enemyShots) o.draw(surf, ox, oy, spr);
    for (const o of this.fx) o.draw(surf, ox, oy, spr);
    for (const o of this.particles) o.draw(surf, ox, oy);
    for (const pp of this.popups) this.font.draw(surf, pp.text, int(pp.x) + ox, int(pp.y) + oy, pp.color, true, 1, true);
    surf.restore();
    this.drawHud(surf);
    if (this.paused) this.centerBox(surf, ["PAUSED", "", "START - RESUME", "ESC/BACK - QUIT"]);
    if (this.clearT > 60) {
      this.centerBox(surf, [this.L.name + " CLEAR!", "", "TIME BONUS  " + String(this.bonus).padStart(6, " ")]);
    }
  }

  private drawTiles(surf: Surf, cam: number, oy: number) {
    const imgs = this.tileImgs;
    const c0 = Math.max(0, fdiv(cam, TILE));
    const c1 = Math.min(this.L.w - 1, c0 + fdiv(SCREEN_W, TILE) + 1);
    const bogOff = fdiv(this.frame, 10) % 2;
    const tiles = this.L.tiles;
    for (let r = 0; r < ROWS; r++) {
      const row = tiles[r];
      const above = r ? tiles[r - 1] : null;
      const y = r * TILE + oy;
      for (let c = c0; c <= c1; c++) {
        const t = row[c];
        if (t === EMPTY) continue;
        let v: string;
        if (t === DIRT || t === STONE) {
          v = above === null || !(above[c] === DIRT || above[c] === STONE || above[c] === GRAVE) ? "top" : "in";
        } else if (t === BOG) {
          v = above === null || above[c] !== BOG ? "top" : "in";
        } else v = "top";
        const img = imgs.get(`${t}:${v}`)!;
        const x = c * TILE - cam;
        if (t === BOG && v === "top") {
          blit(surf, img, x, y + bogOff);
          blit(surf, imgs.get(`${t}:in`)!, x, y + TILE - 1 + bogOff, TILE, 1);
        } else {
          blit(surf, img, x, y);
        }
      }
    }
  }

  private drawHud(surf: Surf) {
    const s = this.game.session;
    const f = this.font;
    fill(surf, PAL.K, 0, 0, SCREEN_W, HUD_H);
    f.draw(surf, "1UP", 2, 0, PAL.R, false);
    f.draw(surf, pad(s.score, 7), 22, 0, PAL.W, false);
    f.draw(surf, "HI", 72, 0, PAL.R, false);
    f.draw(surf, pad(Math.max(s.score, this.game.scores.top()), 7), 86, 0, PAL.W, false);
    const secs = fdiv(Math.max(0, this.timeLeft), 60);
    const tcol = secs <= 20 && fdiv(this.frame, 15) % 2 ? PAL.R : PAL.Y;
    f.draw(surf, `TIME ${fdiv(secs, 60)}:${pad(secs % 60, 2)}`, 138, 0, tcol, false);
    f.draw(surf, "#X" + Math.max(0, s.lives - 1), 202, 0, PAL.R, false);
    const icon = this.spr.get(this.player.weapon);
    if (icon.height > 8) {
      const w = int((icon.width * 7) / icon.height);
      surf.drawImage(icon, 232, fdiv(HUD_H - 7, 2), w, 7);
    } else {
      blit(surf, icon, 232, fdiv(HUD_H - icon.height, 2));
    }
    f.draw(surf, this.player.armor ? "ARM" : "---", 254, 0, this.player.armor ? PAL.C : PAL.g, false);
    if (this.loop) f.draw(surf, "L" + (this.loop + 1), 300, 0, PAL.P, false);
    if (this.boss && this.boss.state !== "intro") {
      const b = this.boss;
      const y = SCREEN_H - 12;
      f.draw(surf, b.name, 6, y - 1, PAL.W);
      const bx = 6 + f.width(b.name) + 6;
      const w = SCREEN_W - bx - 8;
      const hw = int(w * b.hpFrac);
      fill(surf, PAL.K, bx - 1, y - 1, w + 2, 8);
      fill(surf, PAL.r, bx, y, w, 6);
      fill(surf, PAL.R, bx, y, hw, 6);
      if (hw > 0) line(surf, PAL.O, bx, y, bx + hw - 1, y);
    }
  }

  centerBox(surf: Surf, lines: string[]) {
    const f = this.font;
    const w = Math.max(...lines.map((l) => f.width(l))) + 16;
    const h = lines.length * 10 + 10;
    const r = new Rect(fdiv(SCREEN_W - w, 2), fdiv(SCREEN_H - h, 2), w, h);
    fill(surf, PAL.K, r.x, r.y, r.w, r.h);
    rectOutline(surf, PAL.R, r.x, r.y, r.w, r.h);
    lines.forEach((l, i) => f.draw(surf, l, fdiv(SCREEN_W, 2), r.y + 6 + i * 10, i === 0 ? PAL.Y : PAL.W, true, 1, true));
  }
}
