/** The three stage bosses. Port of bosses.py. */
import type { Sprites } from "./assets.js";
import { PAL } from "./config.js";
import { Enemy, EnemyShot, Explosion, Particle, Warning, type Hit, type Shot } from "./entities.js";
import { blit, fill, type Surf } from "./gfx.js";
import { dsin, int, Rect, rng } from "./util.js";
import type { World } from "./world.js";

export abstract class Boss extends Enemy {
  maxHp: number;
  state = "intro";
  st = 0;
  rooted = false;
  abstract name: string;

  constructor(x: number, y: number, w: number, h: number, hp: number, public world: World) {
    super(x, y, w, h);
    this.isBoss = true;
    this.contact = true;
    this.hp = this.maxHp = int(hp * world.bossMul);
  }

  get hittable() {
    return this.state !== "intro" && this.state !== "dying";
  }
  get contactActive() {
    return this.state !== "intro" && this.state !== "dying";
  }

  set(state: string) {
    this.state = state;
    this.st = 0;
  }

  takeHit(world: World, dmg: number) {
    if (!this.hittable) return false;
    this.hp -= dmg;
    this.flash = 5;
    world.audio.play("bosshit");
    if (this.hp <= 0) {
      this.hp = 0;
      this.kill(world);
    }
    return true;
  }

  kill(world: World) {
    this.set("dying");
    world.audio.play("roar");
    world.bossDying();
  }

  updateDying(world: World) {
    this.st += 1;
    const r = this.hitbox();
    if (this.st % 5 === 0) {
      world.fx.push(new Explosion(rng.uniform(r.left, r.right), rng.uniform(r.top, r.bottom), true));
    }
    if (this.st % 12 === 0) {
      world.audio.play("explode");
      world.shake(6);
    }
    if (this.st > 150) {
      world.gore(this.cx, this.cy, [PAL.W, PAL.R, PAL.Y], 60);
      world.addScore(this.score, this.cx, this.y);
      this.dead = true;
    }
  }

  clampArena(world: World) {
    const lo = world.arenaL + 4;
    const hi = world.arenaR - this.w - 4;
    this.x = Math.max(lo, Math.min(hi, this.x));
  }

  get hpFrac() {
    return this.hp / this.maxHp;
  }
}

// ----------------------------------------------------------------- bone warden

class Warden extends Boss {
  name = "THE BONE WARDEN";
  rise = 0.0;
  cycle = 0;

  constructor(x: number, groundY: number, world: World) {
    super(x, groundY - 60, 34, 60, 40, world);
    this.score = 3000;
  }

  hitbox() {
    const r = this.rect;
    const h = int(r.h * this.rise);
    return new Rect(r.x, r.bottom - h, r.w, h);
  }

  update(world: World) {
    this.tickT();
    if (this.state === "dying") return this.updateDying(world);
    this.st += 1;
    const p = world.player;
    const spd = world.speedMul * (this.hpFrac < 0.5 ? 1.3 : 1.0);
    if (this.state === "intro") {
      if (this.st === 1) world.audio.play("roar");
      this.rise = Math.min(1.0, this.st / 90);
      if (this.st % 4 === 0) {
        world.shake(2);
        world.particles.push(new Particle(this.cx + rng.uniform(-20, 20), this.bottom - 1,
          rng.uniform(-1, 1), rng.uniform(-2.5, -1), PAL.n, 30));
      }
      if (this.st >= 100) this.set("walk");
      return;
    }
    if (this.state === "walk") {
      this.facing = p.cx > this.cx ? 1 : -1;
      this.vx = 0.55 * this.facing * spd;
      this.physics(world);
      if (this.st > 80 / spd) {
        this.cycle += 1;
        this.set(this.cycle % 3 === 0 ? "leap" : "throw");
      }
    } else if (this.state === "throw") {
      this.vx = 0;
      this.physics(world);
      if (this.st === 14) {
        const dx = p.cx - this.cx;
        const vx = Math.max(-3.2, Math.min(3.2, dx / 48));
        const hx = this.cx + this.facing * 14, hy = this.y + 4;
        world.enemyShots.push(new EnemyShot("bone", hx, hy, vx, -4.2, 0.16, true, 8, 8));
        if (this.hpFrac < 0.6) world.enemyShots.push(new EnemyShot("bone", hx, hy, vx * 0.55, -5.0, 0.16, true, 8, 8));
        world.audio.play("throw");
      }
      if (this.st >= 32) this.set("walk");
    } else if (this.state === "leap") {
      if (this.st === 1) {
        this.vy = -5.4;
        this.vx = Math.max(-2.6, Math.min(2.6, (p.cx - this.cx) / 42));
      }
      this.physics(world);
      if (this.onGround && this.st > 5) {
        world.audio.play("slam");
        world.shake(14);
        for (const d of [-1, 1]) {
          world.enemyShots.push(new EnemyShot("bone", this.cx + d * 18, this.bottom - 6, 2.4 * d, -1.5, 0.1, true, 8, 8));
        }
        this.set("walk");
      }
    }
    this.clampArena(world);
  }

  draw(surf: Surf, ox: number, oy: number, spr: Sprites) {
    const frame = this.state === "throw" && this.st < 22 ? 1 : 0;
    const img = spr.get("warden", frame, this.facing < 0,
      this.flash > 0 || (this.state === "dying" && this.st % 6 < 3));
    const x = int(this.cx) - 24 + ox;
    if (this.rise < 1) {
      const h = int(64 * this.rise);
      blit(surf, img, x, int(this.bottom) - h + oy, 48, h);
    } else {
      blit(surf, img, x, int(this.bottom) - 64 + oy);
    }
  }
}

// ------------------------------------------------------------------ mother maw

class Maw extends Boss {
  name = "MOTHER MAW";
  rise = 0.0;
  cycle = 0;
  groundY: number;

  constructor(x: number, groundY: number, world: World) {
    super(x, groundY - 80, 64, 80, 48, world);
    this.score = 4000;
    this.rooted = true;
    this.groundY = groundY;
  }

  head() {
    return new Rect(int(this.x) + 8, int(this.y) + 4, 44, 24);
  }

  hitbox() {
    const h = int(80 * this.rise);
    return new Rect(int(this.x) + 12, int(this.bottom) - h, 40, h);
  }

  receive(_world: World, shot: Shot): Hit {
    if (!this.hittable) return null;
    const sr = shot.rect;
    if (this.state === "open" && sr.colliderect(this.head())) return "hit";
    if (sr.colliderect(this.hitbox()) || sr.colliderect(this.head())) return "block";
    return null;
  }

  update(world: World) {
    this.tickT();
    if (this.state === "dying") return this.updateDying(world);
    this.st += 1;
    const p = world.player;
    const angry = this.hpFrac < 0.5;
    if (this.state === "intro") {
      if (this.st === 1) world.audio.play("roar");
      this.rise = Math.min(1.0, this.st / 100);
      if (this.st % 4 === 0) world.shake(2);
      if (this.st >= 110) this.set("closed");
      return;
    }
    if (this.state === "closed") {
      if (this.st >= (angry ? 55 : 85) / world.speedMul) {
        this.cycle += 1;
        this.set(this.cycle % 3 === 0 ? "vines" : "open");
      }
    } else if (this.state === "open") {
      if (this.st === 14 || this.st === 36 || this.st === 58) {
        world.audio.play("spit");
        const spread = angry ? [-1.2, -0.6, 0, 0.6] : [-0.9, -0.3, 0.3];
        for (const s of spread) {
          const vx = -1.6 + s + (p.cx - this.cx) / 160;
          world.enemyShots.push(new EnemyShot("seed", this.x + 10, this.y + 18, vx, -3.0 - Math.abs(s), 0.12));
        }
      }
      if (this.st >= 74) this.set("closed");
    } else if (this.state === "vines") {
      if (this.st === 1) {
        world.audio.play("roar");
        const xs = [p.cx, p.cx - 44, p.cx + 44, ...(angry ? [p.cx - 88] : [])];
        xs.forEach((x, i) => {
          x = Math.max(world.arenaL + 8, Math.min(this.x - 4, x));
          world.enemyShots.push(new Warning(x, this.groundY, "vine", 45 + i * 8));
        });
      }
      if (this.st >= 100) this.set("closed");
    }
  }

  draw(surf: Surf, ox: number, oy: number, spr: Sprites) {
    const frame = this.state === "open" ? 1 : 0;
    const img = spr.get("maw", frame, false, this.flash > 0 || (this.state === "dying" && this.st % 6 < 3));
    const x = int(this.x) + ox;
    if (this.rise < 1) {
      const h = int(80 * this.rise);
      blit(surf, img, x, int(this.bottom) - h + oy, 64, h);
    } else {
      blit(surf, img, x, int(this.y) + oy);
    }
    if (this.state === "open" && this.t % 8 < 4) {
      const hr = this.head();
      fill(surf, PAL.Y, hr.centerx - 1 + ox, hr.y - 6 + oy, 2, 3);
    }
  }
}

// ------------------------------------------------------------------ pale abbot

class Abbot extends Boss {
  name = "THE PALE ABBOT";
  alpha = 0;
  baseY = 50.0;
  castKind = 0;
  castT = 0;

  constructor(x: number, _groundY: number, world: World) {
    super(x, 50, 30, 52, 56, world);
    this.score = 6000;
  }

  get hittable() {
    return this.state === "visible" || ((this.state === "fadein" || this.state === "fadeout") && this.alpha > 140);
  }
  get contactActive() {
    return this.state === "visible";
  }

  hitbox() {
    return this.rect;
  }

  private spots(world: World): [number, number][] {
    const L = world.arenaL, R = world.arenaR;
    return [[L + 30, 40], [R - 60, 40], [(L + R) / 2 - 15, 24], [L + 50, 76], [R - 80, 76]];
  }

  update(world: World) {
    this.tickT();
    if (this.state === "dying") {
      this.alpha = 255;
      return this.updateDying(world);
    }
    this.st += 1;
    const p = world.player;
    const angry = this.hpFrac < 0.5;
    if (this.castT) this.castT -= 1;
    if (this.state === "intro") {
      if (this.st === 1) world.audio.play("teleport");
      this.alpha = Math.min(255, this.st * 3);
      if (this.st >= 100) this.set("visible");
    } else if (this.state === "visible") {
      this.alpha = 255;
      this.facing = p.cx > this.cx ? 1 : -1;
      this.y = this.baseY + dsin(this.t * 0.05) * 6;
      const period = angry ? 50 : 70;
      if (this.st % period === 0) this.cast(world, angry);
      if (this.st >= (angry ? 150 : 190)) {
        this.set("fadeout");
        world.audio.play("teleport");
      }
    } else if (this.state === "fadeout") {
      this.alpha = Math.max(0, 255 - this.st * 9);
      if (this.st >= 30) this.set("hidden");
    } else if (this.state === "hidden") {
      this.alpha = 0;
      if (this.st >= (angry ? 25 : 45)) {
        const spots = this.spots(world);
        const far = spots.filter((s) => Math.abs(s[0] + 15 - p.cx) > 50);
        [this.x, this.baseY] = rng.choice(far.length ? far : spots);
        this.y = this.baseY;
        this.set("fadein");
        world.audio.play("teleport");
      }
    } else if (this.state === "fadein") {
      this.alpha = Math.min(255, this.st * 9);
      if (this.st >= 30) this.set("visible");
    }
  }

  private cast(world: World, angry: boolean) {
    this.castT = 24;
    const p = world.player;
    if (this.castKind % 2 === 0) {
      const n = angry ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const vx = (i - (n - 1) / 2) * 1.0;
        world.enemyShots.push(new EnemyShot("skull", this.cx, this.y + 30, vx, -0.8, 0.0, true, 10, 9));
      }
      world.audio.play("caw");
    } else {
      const n = angry ? 6 : 4;
      const xs = [p.cx];
      for (let i = 0; i < n - 1; i++) xs.push(rng.uniform(world.arenaL + 10, world.arenaR - 10));
      xs.forEach((x, i) => world.enemyShots.push(new Warning(x, 0, "fire", 40 + i * 6)));
      world.audio.play("burn");
    }
    this.castKind += 1;
  }

  draw(surf: Surf, ox: number, oy: number, spr: Sprites) {
    if (this.alpha <= 0) return;
    const img = spr.get("abbot", this.castT ? 1 : 0, this.facing < 0,
      this.flash > 0 || (this.state === "dying" && this.st % 6 < 3));
    surf.globalAlpha = Math.min(255, this.alpha) / 255;
    blit(surf, img, int(this.cx) - 24 + ox, int(this.y) - 4 + oy);
    surf.globalAlpha = 1;
    if (this.state === "visible" && this.t % 10 < 5) {
      // glowing hands
      fill(surf, PAL.C, int(this.cx) - 22 + ox, int(this.y) + 28 + oy, 2, 2);
      fill(surf, PAL.C, int(this.cx) + 20 + ox, int(this.y) + 28 + oy, 2, 2);
    }
  }
}

export const BOSSES: Record<string, new (x: number, groundY: number, world: World) => Boss> = {
  warden: Warden,
  maw: Maw,
  abbot: Abbot,
};
