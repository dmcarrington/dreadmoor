/** Player, weapons, enemies, pickups and particles. Port of entities.py. */
import data from "./generated/gamedata.js";
import type { Sprites } from "./assets.js";
import {
  CLIMB, GRAVITY, INVULN_FRAMES, JUMP_V, LADDER, MAX_FALL, PAL, PLAT, ROWS, SOLID, SPIKE, BOG,
  THROW_FREEZE, TILE, WALK, type RGB,
} from "./config.js";
import { blit, circle, fill, line, polygon, type Surf } from "./gfx.js";
import type { Input } from "./input.js";
import { dhypot, dsin, fdiv, int, mod, Rect, rng } from "./util.js";
import type { World } from "./world.js";

const EPS = 1e-3; // edges touching a tile boundary do not count as inside it

// --------------------------------------------------------------------- weapons
export type WeaponInfo = { max: number; cool: number; name: string; good: string; bad: string };
export const WEAPONS = data.weapons as Record<string, WeaponInfo>;
export const WEAPON_ORDER = data.weapon_order as string[];

export interface Drawable {
  dead: boolean;
  update?(world: World): void;
  draw(surf: Surf, ox: number, oy: number, spr: Sprites): void;
}

// ------------------------------------------------------------------------ base

export class Body {
  vx = 0;
  vy = 0;
  onGround = false;
  dead = false;
  hitWall = false;

  constructor(public x: number, public y: number, public w: number, public h: number) {}

  get rect() {
    return new Rect(int(this.x), int(this.y), this.w, this.h);
  }
  get cx() {
    return this.x + this.w / 2;
  }
  get cy() {
    return this.y + this.h / 2;
  }
  get bottom() {
    return this.y + this.h;
  }

  physics(world: World, gravity = GRAVITY, dropThrough = false) {
    this.vy = Math.min(this.vy + gravity, MAX_FALL);
    // horizontal
    this.hitWall = false;
    this.x += this.vx;
    if (this.vx) {
      const topR = fdiv(this.y, TILE);
      const botR = fdiv(this.y + this.h - EPS, TILE);
      const col = this.vx > 0 ? fdiv(this.x + this.w - EPS, TILE) : fdiv(this.x, TILE);
      for (let r = topR; r <= botR; r++) {
        if (SOLID.has(world.tile(col, r))) {
          this.x = this.vx > 0 ? col * TILE - this.w : (col + 1) * TILE;
          this.hitWall = true;
          break;
        }
      }
    }
    // vertical
    const prevBottom = this.y + this.h;
    this.y += this.vy;
    this.onGround = false;
    const c0 = fdiv(this.x, TILE);
    const c1 = fdiv(this.x + this.w - EPS, TILE);
    if (this.vy > 0) {
      const row = fdiv(this.y + this.h - EPS, TILE);
      const top = row * TILE;
      for (let c = c0; c <= c1; c++) {
        const t = world.tile(c, row);
        let landed = SOLID.has(t);
        if (!landed && !dropThrough && prevBottom <= top + 0.01) {
          if (t === PLAT || (t === LADDER && world.tile(c, row - 1) !== LADDER)) landed = true;
        }
        if (landed) {
          this.y = top - this.h;
          this.vy = 0;
          this.onGround = true;
          break;
        }
      }
    } else if (this.vy < 0) {
      const row = fdiv(this.y, TILE);
      for (let c = c0; c <= c1; c++) {
        if (SOLID.has(world.tile(c, row))) {
          this.y = (row + 1) * TILE;
          this.vy = 0;
          break;
        }
      }
    }
  }

  /** True if there's no floor one step ahead. */
  ledgeAhead(world: World, direction: number) {
    const fx = direction > 0 ? this.x + this.w + 1 : this.x - 1;
    const row = fdiv(this.y + this.h + 1, TILE);
    const t = world.tile(fdiv(fx, TILE), row);
    return !(SOLID.has(t) || t === PLAT);
  }
}

// ---------------------------------------------------------------------- player

export class Player extends Body {
  facing = 1;
  armor = true;
  weapon = "lance";
  state: "normal" | "climb" | "hurt" | "dead" = "normal";
  crouch = false;
  throwT = 0;
  freeze = 0;
  cool = 0;
  invuln = 0;
  anim = 0;
  deadT = 0;
  jumpVx = 0;
  mover: Mover | null = null;
  ladderCol: number | null = null;

  constructor(x: number, y: number) {
    super(x, y, 10, 20);
  }

  hurtbox() {
    const r = this.rect;
    if (this.crouch) {
      r.y += 8;
      r.h -= 8;
    }
    return r.inflate(-2, -2);
  }

  // -- damage --------------------------------------------------------
  hurt(world: World, srcX: number) {
    if (this.invuln || this.state === "dead") return;
    if (this.armor) {
      this.armor = false;
      this.state = "hurt";
      this.mover = null;
      const d = srcX > this.cx ? -1 : 1;
      this.vx = this.jumpVx = 1.3 * d;
      this.vy = -3.0;
      this.invuln = INVULN_FRAMES;
      this.crouch = false;
      world.audio.play("armor");
      for (let i = 0; i < 14; i++) {
        world.particles.push(new Particle(this.cx, this.cy, rng.uniform(-2, 2), rng.uniform(-3.5, -1),
          rng.choice([PAL.G, PAL.W, PAL.g]), 50, 0.15, 2));
      }
    } else {
      this.die(world);
    }
  }

  die(world: World) {
    if (this.state === "dead") return;
    this.state = "dead";
    this.deadT = 0;
    this.vx = 0;
    this.vy = -2.5;
    this.crouch = false;
    this.mover = null;
    world.audio.play("die");
  }

  // -- update --------------------------------------------------------
  updatePlayer(world: World, inp: Input) {
    this.anim += 1;
    if (this.state === "dead") {
      this.deadT += 1;
      if (this.y < ROWS * TILE + 40) this.physics(world);
      return;
    }
    if (this.invuln) this.invuln -= 1;
    if (this.cool) this.cool -= 1;
    if (this.throwT) this.throwT -= 1;
    if (this.freeze) this.freeze -= 1;

    if (this.state === "hurt") {
      this.vx = this.jumpVx;
      this.physics(world);
      if (this.onGround) {
        this.state = "normal";
        this.vx = 0;
      }
      this.hazards(world);
      return;
    }

    if (this.state === "climb") {
      this.climb(world, inp);
      this.fire(world, inp);
      return;
    }

    const dx = inp.dirX();
    const cxCol = fdiv(this.cx, TILE);
    if (this.onGround) {
      this.crouch = inp.down("down");
      // grab ladder going down from its top
      if (inp.down("down") && world.tile(cxCol, fdiv(this.bottom + 1, TILE)) === LADDER) {
        this.startClimb(cxCol);
        this.y += 4;
        return;
      }
      // grab ladder going up
      if (inp.down("up") && this.ladderAtBody(world) !== null) {
        this.startClimb(this.ladderAtBody(world)!);
        return;
      }
      if (this.freeze || this.crouch) {
        this.vx = 0;
        if (dx && !this.freeze) this.facing = dx;
      } else {
        this.vx = dx * WALK;
        if (dx) this.facing = dx;
      }
      if (inp.pressed("jump") && !this.crouch) {
        this.vy = JUMP_V;
        this.jumpVx = this.vx;
        this.mover = null;
        world.audio.play("jump");
      }
    } else {
      this.crouch = false;
      this.vx = this.jumpVx; // committed jump: no air control
      if (inp.down("up") && this.ladderAtBody(world) !== null && this.vy > -1) {
        this.startClimb(this.ladderAtBody(world)!);
        return;
      }
    }

    this.fire(world, inp);

    if (this.mover) this.x += this.mover.dx;
    const wasGround = this.onGround;
    this.physics(world);
    this.checkMovers(world);
    if (wasGround && !this.onGround && this.vy >= 0) {
      // walked off a ledge: fall straight down
      this.jumpVx = 0;
    }
    this.hazards(world);
  }

  private ladderAtBody(world: World): number | null {
    const col = fdiv(this.cx, TILE);
    for (const py of [this.y + 4, this.y + this.h - 2]) {
      if (world.tile(col, fdiv(py, TILE)) === LADDER) return col;
    }
    return null;
  }

  private startClimb(col: number) {
    this.state = "climb";
    this.ladderCol = col;
    this.x = col * TILE + TILE / 2 - this.w / 2;
    this.vx = this.vy = 0;
    this.crouch = false;
    this.mover = null;
  }

  private climb(world: World, inp: Input) {
    const col = this.ladderCol!;
    this.vx = 0;
    let dy = (inp.down("up") ? -CLIMB : 0) + (inp.down("down") ? CLIMB : 0);
    if (inp.dirX()) this.facing = inp.dirX();
    if (this.throwT) dy = 0;
    this.y += dy;
    if (dy) this.anim += 1;
    if (dy < 0) {
      if (world.tile(col, fdiv(this.bottom - 4, TILE)) !== LADDER) {
        // stepped off the top
        this.y = (fdiv(this.bottom - 4, TILE) + 1) * TILE - this.h;
        this.state = "normal";
        this.onGround = true;
        this.vy = 0;
      }
    } else if (dy > 0) {
      const below = world.tile(col, fdiv(this.bottom, TILE));
      if (SOLID.has(below)) {
        this.y = fdiv(this.bottom, TILE) * TILE - this.h;
        this.state = "normal";
        this.onGround = true;
      } else if (world.tile(col, fdiv(this.bottom - 2, TILE)) !== LADDER &&
                 world.tile(col, fdiv(this.y + 2, TILE)) !== LADDER) {
        this.state = "normal";
        this.jumpVx = 0;
      }
    }
    if (inp.pressed("jump")) {
      // let go
      this.state = "normal";
      this.jumpVx = 0;
      this.vy = 0;
    }
  }

  private fire(world: World, inp: Input) {
    if (!inp.pressed("fire") || this.cool) return;
    const wp = WEAPONS[this.weapon];
    const mine = world.shots.filter((s) => s.weapon === this.weapon && !s.dead);
    if (mine.length >= wp.max) return;
    this.cool = wp.cool;
    this.throwT = 12;
    if (this.onGround && this.state === "normal") {
      this.freeze = THROW_FREEZE;
      this.vx = 0;
    }
    const hy = this.y + (this.crouch ? 13 : 6);
    const hx = this.cx + this.facing * 6;
    world.shots.push(makeShot(this.weapon, hx, hy, this.facing, this));
    world.audio.play("throw");
  }

  private checkMovers(world: World) {
    if (this.vy < 0) {
      this.mover = null;
      return;
    }
    const r = this.rect;
    if (this.mover) {
      const m = this.mover;
      if (r.right <= m.x || r.left >= m.x + m.w) {
        this.mover = null;
      } else {
        this.y = m.y - this.h;
        this.vy = 0;
        this.onGround = true;
        return;
      }
    }
    for (const m of world.movers) {
      if (r.right > m.x && r.left < m.x + m.w) {
        const prevBottom = this.bottom - this.vy;
        if (prevBottom <= m.y + 1 && this.bottom >= m.y) {
          this.y = m.y - this.h;
          this.vy = 0;
          this.onGround = true;
          this.mover = m;
          return;
        }
      }
    }
  }

  private hazards(world: World) {
    if (this.y > ROWS * TILE + 8) {
      this.die(world);
      return;
    }
    const r = this.rect.inflate(-4, -2);
    for (let ty = fdiv(r.top, TILE); ty <= fdiv(r.bottom, TILE); ty++) {
      for (let tx = fdiv(r.left, TILE); tx <= fdiv(r.right, TILE); tx++) {
        const t = world.tile(tx, ty);
        if (t === BOG || (t === SPIKE && r.bottom > ty * TILE + 6)) {
          if (t === BOG) world.splash(this.cx, ty * TILE);
          this.die(world);
          return;
        }
      }
    }
  }

  // -- draw ----------------------------------------------------------
  draw(surf: Surf, ox: number, oy: number, spr: Sprites) {
    const x = int(this.x) - 3 + ox, y = int(this.bottom) - 24 + oy;
    if (this.state === "dead") {
      const img = this.deadT > 20
        ? spr.get("dead")
        : spr.get((this.armor ? "k" : "u") + "jump", 0, this.facing < 0, this.deadT % 4 < 2);
      blit(surf, img, x, y);
      return;
    }
    if (this.invuln && fdiv(this.invuln, 3) % 2 && this.state !== "hurt") return;
    const p = this.armor ? "k" : "u";
    const flip = this.facing < 0;
    let img;
    if (this.state === "climb") img = spr.get(p + "climb", fdiv(this.anim, 8) % 2);
    else if (this.state === "hurt") img = spr.get(p + "jump", 0, flip, fdiv(this.anim, 2) % 2 === 0);
    else if (!this.onGround) img = spr.get(p + (this.throwT ? "jthrow" : "jump"), 0, flip);
    else if (this.crouch) img = spr.get(p + (this.throwT ? "cthrow" : "crouch"), 0, flip);
    else if (this.throwT) img = spr.get(p + "throw", 0, flip);
    else if (this.vx) img = spr.get(p + "run", fdiv(this.anim, 7) % 4, flip);
    else img = spr.get(p + "stand", 0, flip);
    blit(surf, img, x, y);
  }
}

// ----------------------------------------------------------------------- shots

export class Shot extends Body {
  destroysShots = false;
  pierce = false;
  dmg = 2;
  age = 0;
  hits = new Set<object>();

  constructor(public weapon: string, x: number, y: number, w: number, h: number, public facing: number) {
    super(x - w / 2, y - h / 2, w, h);
  }

  update(world: World) {
    this.age += 1;
    this.x += this.vx;
    this.y += this.vy;
    if (world.solidPx(this.cx, this.cy)) this.onSolid(world);
    if (this.x < world.camX - 40 || this.x > world.camX + 360 || this.y > ROWS * TILE + 20) this.dead = true;
  }

  onSolid(world: World) {
    this.dead = true;
    world.sparks(this.cx, this.cy);
  }

  onHit(_world: World, _enemy: Enemy) {
    if (!this.pierce) this.dead = true;
  }

  draw(_surf: Surf, _ox: number, _oy: number, _spr: Sprites) {}
}

class Lance extends Shot {
  constructor(x: number, y: number, facing: number) {
    super("lance", x, y, 16, 5, facing);
    this.dmg = 2;
    this.vx = 4.6 * facing;
  }
  draw(surf: Surf, ox: number, oy: number, spr: Sprites) {
    blit(surf, spr.get("lance", 0, this.facing < 0), int(this.x) + ox, int(this.y) + oy);
  }
}

class Dagger extends Shot {
  constructor(x: number, y: number, facing: number) {
    super("dagger", x, y, 10, 3, facing);
    this.dmg = 1;
    this.vx = 6.5 * facing;
  }
  update(world: World) {
    super.update(world);
    if (this.age > 22) this.dead = true;
  }
  draw(surf: Surf, ox: number, oy: number, spr: Sprites) {
    blit(surf, spr.get("dagger", 0, this.facing < 0), int(this.x) + ox, int(this.y) + oy);
  }
}

class Axe extends Shot {
  constructor(x: number, y: number, facing: number) {
    super("axe", x, y, 10, 10, facing);
    this.dmg = 4;
    this.pierce = true;
    this.destroysShots = true;
    this.vx = 2.6 * facing;
    this.vy = -4.0;
  }
  update(world: World) {
    this.vy += 0.17;
    super.update(world);
  }
  draw(surf: Surf, ox: number, oy: number, spr: Sprites) {
    let f = fdiv(this.age, 4) % 4;
    if (this.facing < 0) f = mod(4 - f, 4);
    blit(surf, spr.get("axe", f, this.facing < 0), int(this.x) - 1 + ox, int(this.y) - 1 + oy);
  }
}

class Torch extends Shot {
  constructor(x: number, y: number, facing: number) {
    super("torch", x, y, 8, 8, facing);
    this.dmg = 2;
    this.vx = 2.3 * facing;
    this.vy = -2.4;
  }
  update(world: World) {
    this.vy += 0.2;
    this.age += 1;
    this.x += this.vx;
    this.y += this.vy;
    if (world.solidPx(this.cx, this.cy) || world.solidPx(this.cx, this.bottom) ||
        (world.tile(fdiv(this.cx, TILE), fdiv(this.bottom, TILE)) === PLAT && this.vy > 0)) {
      this.burst(world);
    }
    if (this.y > ROWS * TILE + 20) this.dead = true;
  }
  burst(world: World) {
    if (this.dead) return;
    this.dead = true;
    // find ground below
    const tx = fdiv(this.cx, TILE);
    const ty = fdiv(this.cy, TILE);
    for (let r = ty; r < ROWS; r++) {
      const t = world.tile(tx, r);
      if (SOLID.has(t) || t === PLAT) {
        world.shots.push(new Fire(this.cx, r * TILE));
        world.audio.play("burn");
        return;
      }
    }
  }
  onHit(world: World) {
    this.burst(world);
  }
  draw(surf: Surf, ox: number, oy: number, spr: Sprites) {
    const img = spr.get("torch");
    const deg = mod(-(this.age * 20), 360) * this.facing; // pygame: counter-clockwise
    surf.save();
    surf.translate(int(this.cx) + ox, int(this.cy) + oy);
    surf.rotate((-deg * Math.PI) / 180);
    surf.drawImage(img, -img.width / 2, -img.height / 2);
    surf.restore();
  }
}

/** Ground fire left by the torch. Multi-hit, does not count as a torch in flight. */
export class Fire extends Shot {
  life = 80;
  tick = new Map<object, number>();
  constructor(x: number, groundY: number) {
    super("fire", x, groundY - 7, 28, 14, 1);
    this.dmg = 1;
    this.pierce = true;
  }
  update() {
    this.age += 1;
    if (this.age > this.life) this.dead = true;
  }
  canHit(enemy: object) {
    const t = this.tick.get(enemy) ?? -99;
    if (this.age - t >= 12) {
      this.tick.set(enemy, this.age);
      return true;
    }
    return false;
  }
  draw(surf: Surf, ox: number, oy: number, spr: Sprites) {
    if (this.life - this.age < 20 && this.age % 4 < 2) return;
    [-12, -2, 6].forEach((dx, i) => {
      const img = spr.get("flame", (fdiv(this.age, 5) + i) % 2, i === 1);
      blit(surf, img, int(this.cx + dx - 6) + ox, int(this.bottom - 10) + oy);
    });
  }
}

class Sickle extends Shot {
  returning = false;
  constructor(x: number, y: number, facing: number, public owner: Player) {
    super("sickle", x, y, 11, 11, facing);
    this.dmg = 2;
    this.pierce = true;
    this.destroysShots = true;
    this.vx = 5.0 * facing;
  }
  update() {
    this.age += 1;
    if (!this.returning) {
      this.vx -= 0.19 * this.facing;
      if (this.vx * this.facing <= 0) {
        this.returning = true;
        this.hits.clear();
      }
    } else {
      const dx = this.owner.cx - this.cx;
      const dy = this.owner.y + 8 - this.cy;
      const d = dhypot(dx, dy) || 1;
      const sp = Math.min(5.0, 1.5 + this.age * 0.05);
      this.vx = (dx / d) * sp;
      this.vy = (dy / d) * sp;
      if (d < 10 || this.owner.state === "dead") this.dead = true;
    }
    this.x += this.vx;
    this.y += this.vy;
    if (this.age > 240) this.dead = true;
  }
  draw(surf: Surf, ox: number, oy: number, spr: Sprites) {
    const f = fdiv(this.age, 3) % 4;
    blit(surf, spr.get("sickle", f, this.facing < 0), int(this.x) + ox, int(this.y) + oy);
  }
}

export function makeShot(weapon: string, x: number, y: number, facing: number, owner: Player): Shot {
  if (weapon === "lance") return new Lance(x, y, facing);
  if (weapon === "dagger") return new Dagger(x, y, facing);
  if (weapon === "axe") return new Axe(x, y, facing);
  if (weapon === "torch") return new Torch(x, y, facing);
  return new Sickle(x, y, facing, owner);
}

// ----------------------------------------------------------------- enemy shots

export interface Hazard extends Drawable {
  readonly rect: Rect;
  harmful: boolean;
  destructible: boolean;
  kind: string;
  update(world: World): void;
  readonly cx?: number;
  readonly cy?: number;
}

export class EnemyShot extends Body implements Hazard {
  age = 0;
  harmful = true;
  constructor(public kind: string, x: number, y: number, vx: number, vy: number,
              public gravity = 0.0, public destructible = true, w = 6, h = 6) {
    super(x - w / 2, y - h / 2, w, h);
    this.vx = vx;
    this.vy = vy;
  }

  update(world: World) {
    this.age += 1;
    this.vy += this.gravity;
    this.x += this.vx;
    this.y += this.vy;
    if (this.kind === "skull") {
      const p = world.player;
      const dx = p.cx - this.cx, dy = p.cy - this.cy;
      const d = dhypot(dx, dy) || 1;
      this.vx += (dx / d) * 0.05;
      this.vy += (dy / d) * 0.05;
      const sp = dhypot(this.vx, this.vy);
      if (sp > 1.3) {
        this.vx *= 1.3 / sp;
        this.vy *= 1.3 / sp;
      }
      if (this.age > 420) this.dead = true;
    }
    if ((this.kind === "seed" || this.kind === "bone") && world.solidPx(this.cx, this.cy)) {
      this.dead = true;
      world.sparks(this.cx, this.cy, this.kind === "seed" ? PAL.E : PAL.W);
    }
    if (this.kind === "hellfire" && this.y > ROWS * TILE) this.dead = true;
    if (this.y > ROWS * TILE + 30 || this.x < world.camX - 80 || this.x > world.camX + 400) this.dead = true;
  }

  draw(surf: Surf, ox: number, oy: number, spr: Sprites) {
    const img = this.kind === "bone" ? spr.get("bone", fdiv(this.age, 4)) : spr.get(this.kind);
    blit(surf, img, int(this.cx - img.width / 2) + ox, int(this.cy - img.height / 2) + oy);
  }
}

/** A flashing marker followed by a hazard (vines, hellfire). */
export class Warning implements Hazard {
  t = 0;
  dead = false;
  active = false;
  harmful = false;
  destructible = false;

  constructor(public x: number, public groundY: number, public kind: string, public delay = 45) {}

  get rect() {
    if (this.kind === "vine" && this.active) {
      const h = Math.min(56, (this.t - this.delay) * 8);
      return new Rect(int(this.x) - 6, int(this.groundY - h), 12, h);
    }
    return new Rect(-999, -999, 1, 1);
  }

  update(world: World) {
    this.t += 1;
    if (this.t === this.delay) {
      if (this.kind === "vine") {
        this.active = this.harmful = true;
        world.audio.play("vine");
      } else {
        world.enemyShots.push(new EnemyShot("hellfire", this.x, -10, 0, 2.6, 0.04, false, 8, 10));
        this.dead = true;
      }
    }
    if (this.kind === "vine" && this.t > this.delay + 36) this.dead = true;
  }

  draw(surf: Surf, ox: number, oy: number) {
    if (!this.active) {
      if (fdiv(this.t, 3) % 2) {
        const col = this.kind === "vine" ? PAL.E : PAL.O;
        for (let i = 0; i < 3; i++) {
          fill(surf, col, int(this.x) - 6 + i * 5 + ox, int(this.groundY) - 2 - ((fdiv(this.t, 2) + i * 3) % 6) + oy, 2, 2);
        }
        if (this.kind === "fire") fill(surf, PAL.R, int(this.x) - 4 + ox, oy, 8, 3);
      }
      return;
    }
    const r = this.rect;
    r.x += ox;
    r.y += oy;
    fill(surf, PAL.K, r.x, r.y, r.w, r.h);
    const ir = r.inflate(-2, 0);
    fill(surf, PAL.e, ir.x, ir.y, ir.w, ir.h);
    line(surf, PAL.E, r.x + 4, r.y, r.x + 4, r.bottom);
    for (let yy = r.y + 2; yy < r.bottom; yy += 7) {
      fill(surf, PAL.W, r.x - 2, yy, 3, 1);
      fill(surf, PAL.W, r.right - 1, yy + 3, 3, 1);
    }
    polygon(surf, PAL.E, [[r.x, r.y], [r.centerx, r.y - 6], [r.right, r.y]]);
  }
}

// --------------------------------------------------------------------- enemies

export type Hit = "hit" | "block" | null;

export class Enemy extends Body {
  hp = 1;
  score = 100;
  contact = true;
  flying = false;
  isBoss = false;
  flash = 0;
  t = 0;
  facing = -1;

  get hittable() {
    return true;
  }
  get contactActive() {
    return true;
  }

  hitbox(): Rect {
    return this.rect;
  }

  /** 'hit', 'block' or null for a player shot touching this enemy. */
  receive(_world: World, shot: Shot): Hit {
    if (this.hittable && shot.rect.colliderect(this.hitbox())) return "hit";
    return null;
  }

  takeHit(world: World, dmg: number, _shot?: Shot): boolean {
    if (!this.hittable) return false;
    this.hp -= dmg;
    this.flash = 6;
    if (this.hp <= 0) this.kill(world);
    else world.audio.play("hit");
    return true;
  }

  kill(world: World) {
    this.dead = true;
    world.audio.play("kill");
    world.addScore(this.score, this.cx, this.y);
    world.gore(this.cx, this.cy, this.goreColors());
    this.drop(world);
  }

  goreColors(): RGB[] {
    return [PAL.R, PAL.r, PAL.W];
  }

  drop(_world: World) {}

  tickT() {
    this.t += 1;
    if (this.flash) this.flash -= 1;
  }

  update(_world: World) {}
  draw(_surf: Surf, _ox: number, _oy: number, _spr: Sprites) {}
}

export class Zombie extends Enemy {
  speed: number;
  rise: number;
  state: "rise" | "walk" | "sink";
  life = rng.randrange(500, 800);
  soundDone = false;

  constructor(x: number, groundY: number, public ghoul = false, speedMul = 1.0, rise = true) {
    super(x, groundY - 22, 10, 22);
    this.score = 100;
    this.hp = ghoul ? 3 : 2;
    this.speed = (ghoul ? 0.65 : 0.42) * speedMul;
    this.rise = rise ? 0.0 : 1.0;
    this.state = rise ? "rise" : "walk";
  }

  get hittable() {
    return this.rise > 0.4;
  }
  get contactActive() {
    return this.rise > 0.5;
  }

  hitbox() {
    const r = this.rect;
    const h = int(r.h * this.rise);
    return new Rect(r.x, r.bottom - h, r.w, h);
  }

  update(world: World) {
    this.tickT();
    const p = world.player;
    if (this.state === "rise") {
      if (!this.soundDone) {
        world.audio.play("rise");
        this.soundDone = true;
        this.facing = p.cx > this.cx ? 1 : -1;
      }
      this.rise = Math.min(1.0, this.rise + 1 / 45);
      if (this.t % 6 === 0) {
        world.particles.push(new Particle(this.cx + rng.uniform(-6, 6), this.bottom - 1, rng.uniform(-0.6, 0.6),
          rng.uniform(-1.6, -0.6), PAL.n, 22));
      }
      if (this.rise >= 1) this.state = "walk";
      return;
    }
    if (this.state === "sink") {
      this.rise -= 1 / 40;
      if (this.rise <= 0) this.dead = true;
      return;
    }
    this.vx = this.speed * this.facing;
    this.physics(world);
    if (this.onGround && (this.hitWall || this.ledgeAhead(world, this.facing))) this.facing *= -1;
    this.life -= 1;
    if (this.life <= 0 && this.onGround) this.state = "sink";
    if (this.y > ROWS * TILE) this.dead = true;
  }

  drop(world: World) {
    if (rng.random() < 0.12) world.items.push(new Item(this.cx, this.y, world.rollItem(true)));
  }

  goreColors(): RGB[] {
    return this.ghoul ? [PAL.C, PAL.g, PAL.v] : [PAL.Z, PAL.z, PAL.P];
  }

  draw(surf: Surf, ox: number, oy: number, spr: Sprites) {
    const name = this.ghoul ? "ghoul" : "zombie";
    const img = spr.get(name, this.state === "walk" ? fdiv(this.t, 12) % 2 : 0, this.facing < 0, this.flash > 0);
    const dx = int(this.x) - 3 + ox;
    if (this.rise < 1) {
      const h = int(24 * this.rise);
      if (h <= 0) return;
      blit(surf, img, dx, int(this.bottom) - h + oy, 16, h);
    } else {
      blit(surf, img, dx, int(this.bottom) - 24 + oy);
    }
  }
}

export class Plant extends Enemy {
  cool = rng.randrange(40, 100);
  open = 0;

  constructor(x: number, groundY: number, public volley = 1) {
    super(x + 4, groundY - 22, 16, 22);
    this.hp = 4;
    this.score = 200;
  }

  update(world: World) {
    this.tickT();
    const p = world.player;
    this.facing = p.cx > this.cx ? 1 : -1;
    if (this.open) {
      this.open -= 1;
      if (this.open === 18) this.spit(world, p);
      return;
    }
    if (this.cool > 0) this.cool -= 1;
    else if (Math.abs(p.cx - this.cx) < 200 && p.state !== "dead") {
      this.open = 34;
      this.cool = int(rng.randrange(100, 170) / world.speedMul);
    }
  }

  private spit(world: World, p: Player) {
    world.audio.play("spit");
    const dx = p.cx - this.cx;
    const base = Math.max(-2.4, Math.min(2.4, dx / 55));
    const spread = this.volley === 1 ? [0] : this.volley === 3 ? [-0.5, 0, 0.5] : [-0.8, -0.4, 0, 0.4, 0.8];
    for (const s of spread) {
      world.enemyShots.push(new EnemyShot("seed", this.cx + this.facing * 6, this.y + 6, base + s, -2.8 + Math.abs(s), 0.11));
    }
  }

  drop(world: World) {
    if (rng.random() < 0.3) world.items.push(new Item(this.cx, this.y, world.rollItem()));
  }

  goreColors(): RGB[] {
    return [PAL.E, PAL.e, PAL.P];
  }

  draw(surf: Surf, ox: number, oy: number, spr: Sprites) {
    const img = spr.get("plant", this.open ? 1 : 0, this.facing < 0, this.flash > 0);
    blit(surf, img, int(this.cx) - 12 + ox, int(this.bottom) - 24 + oy);
  }
}

export class Crow extends Enemy {
  state: "perch" | "fly" = "perch";

  constructor(x: number, groundY: number) {
    super(x + 2, groundY - 12, 12, 10);
    this.hp = 1;
    this.score = 100;
    this.flying = true;
  }

  update(world: World) {
    this.tickT();
    const p = world.player;
    if (this.state === "perch") {
      this.facing = p.cx > this.cx ? 1 : -1;
      if (Math.abs(p.cx - this.cx) < 120 && p.state !== "dead") {
        this.state = "fly";
        this.vx = 1.55 * this.facing * world.speedMul;
        this.t = 0;
        world.audio.play("caw");
      }
      return;
    }
    const dy = p.cy - 4 - this.cy;
    this.vy = Math.max(-1.1, Math.min(1.1, dy * 0.035)) + dsin(this.t * 0.12) * 1.0;
    this.x += this.vx;
    this.y += this.vy;
    if (this.x < world.camX - 60 || this.x > world.camX + 380) this.dead = true;
  }

  drop(world: World) {
    if (rng.random() < 0.15) world.items.push(new Item(this.cx, this.y, world.rollItem(true)));
  }

  goreColors(): RGB[] {
    return [PAL.K, PAL.b, PAL.Y];
  }

  draw(surf: Surf, ox: number, oy: number, spr: Sprites) {
    const img = this.state === "perch"
      ? spr.get("crow_perch", 0, this.facing < 0, this.flash > 0)
      : spr.get("crow_fly", fdiv(this.t, 6) % 2, this.vx < 0, this.flash > 0);
    blit(surf, img, int(this.x) - 2 + ox, int(this.bottom) - 12 + oy);
  }
}

export class Bat extends Enemy {
  state: "hang" | "fly" = "hang";

  constructor(x: number, topY: number) {
    super(x + 2, topY, 12, 8);
    this.hp = 1;
    this.score = 100;
    this.flying = true;
  }

  update(world: World) {
    this.tickT();
    const p = world.player;
    if (this.state === "hang") {
      if (Math.abs(p.cx - this.cx) < 90 && p.state !== "dead") {
        this.state = "fly";
        this.t = 0;
        world.audio.play("bat");
      }
      return;
    }
    if (this.t > 600) {
      this.vy -= 0.08;
    } else {
      const dx = p.cx - this.cx, dy = p.cy - 6 - this.cy;
      const d = dhypot(dx, dy) || 1;
      this.vx += (dx / d) * 0.07 + rng.uniform(-0.15, 0.15);
      this.vy += (dy / d) * 0.07 + dsin(this.t * 0.25) * 0.12;
    }
    const sp = dhypot(this.vx, this.vy);
    const mx = 1.5 * world.speedMul;
    if (sp > mx) {
      this.vx *= mx / sp;
      this.vy *= mx / sp;
    }
    this.x += this.vx;
    this.y += this.vy;
    if (this.t % 30 === 0) world.audio.play("bat");
    if (this.y < -30 || this.x < world.camX - 80 || this.x > world.camX + 400) this.dead = true;
  }

  goreColors(): RGB[] {
    return [PAL.P, PAL.K, PAL.R];
  }

  draw(surf: Surf, ox: number, oy: number, spr: Sprites) {
    const img = this.state === "hang"
      ? spr.get("bat_hang", 0, false, this.flash > 0)
      : spr.get("bat_fly", fdiv(this.t, 5) % 2, false, this.flash > 0);
    blit(surf, img, int(this.x) - 2 + ox, int(this.y) + oy);
  }
}

export class Chest extends Enemy {
  constructor(x: number, groundY: number) {
    super(x, groundY - 10, 16, 10);
    this.hp = 2;
    this.score = 50;
    this.contact = false;
  }

  update() {
    this.tickT();
  }

  kill(world: World) {
    this.dead = true;
    world.audio.play("chest");
    world.addScore(this.score, this.cx, this.y);
    world.gore(this.cx, this.cy, [PAL.N, PAL.n, PAL.Y]);
    world.items.push(new Item(this.cx, this.y - 4, world.rollItem(false, true)));
  }

  draw(surf: Surf, ox: number, oy: number, spr: Sprites) {
    blit(surf, spr.get("chest", 0, false, this.flash > 0), int(this.x) + ox, int(this.y) + oy);
  }
}

// ----------------------------------------------------------------- level props

/** Drifting log over the bog. One-way from above. */
export class Mover {
  w = 48;
  h = 8;
  dir = 1;
  dx = 0;
  dead = false;

  constructor(public x: number, public y: number, public x0: number, public x1: number, public speed: number) {}

  update() {
    let nx = this.x + this.speed * this.dir;
    if (nx > this.x1) {
      nx = this.x1;
      this.dir = -1;
    } else if (nx < this.x0) {
      nx = this.x0;
      this.dir = 1;
    }
    this.dx = nx - this.x;
    this.x = nx;
  }

  draw(surf: Surf, ox: number, oy: number) {
    const x = int(this.x) + ox, y = int(this.y) + oy;
    fill(surf, PAL.K, x, y, this.w, this.h);
    fill(surf, PAL.N, x + 1, y + 1, this.w - 2, this.h - 2);
    line(surf, PAL.T, x + 2, y + 1, x + this.w - 3, y + 1);
    line(surf, PAL.n, x + 2, y + 5, x + this.w - 3, y + 5);
    for (let i = 6; i < this.w - 4; i += 11) fill(surf, PAL.n, x + i, y + 3, 3, 1);
    circle(surf, PAL.T, x + 3, y + 4, 3);
    circle(surf, PAL.n, x + 3, y + 4, 1);
  }
}

export class Flag {
  x: number;
  y: number;
  active = false;
  dead = false;
  constructor(x: number, groundY: number) {
    this.x = x + 4;
    this.y = groundY - 32;
  }
  draw(surf: Surf, ox: number, oy: number, spr: Sprites) {
    blit(surf, spr.get(this.active ? "flag_on" : "flag_off"), int(this.x) + ox, int(this.y) + oy);
  }
}

// ---------------------------------------------------------------------- pickups

export class Item extends Body {
  life = 600;
  constructor(x: number, y: number, public kind: string) {
    super(x - 6, y - 6, 12, 10);
    this.vy = -2.5;
  }

  update(world: World) {
    this.life -= 1;
    if (this.life <= 0) this.dead = true;
    this.vx = 0;
    this.physics(world);
    if (this.y > ROWS * TILE) this.dead = true;
  }

  draw(surf: Surf, ox: number, oy: number, spr: Sprites) {
    if (this.life < 150 && fdiv(this.life, 4) % 2) return;
    const img = this.kind.startsWith("weapon:") ? spr.get("icon_" + this.kind.slice(7)) : spr.get(this.kind);
    blit(surf, img, int(this.cx - img.width / 2) + ox, int(this.bottom - img.height) + oy);
  }
}

// -------------------------------------------------------------------- particles

export class Particle {
  dead = false;
  constructor(public x: number, public y: number, public vx: number, public vy: number,
              public color: RGB, public life: number, public gravity = 0.15, public size = 1) {}

  update() {
    this.vy += this.gravity;
    this.x += this.vx;
    this.y += this.vy;
    this.life -= 1;
    if (this.life <= 0) this.dead = true;
  }

  draw(surf: Surf, ox: number, oy: number) {
    fill(surf, this.color, int(this.x) + ox, int(this.y) + oy, this.size, this.size);
  }
}

export class Popup {
  life = 50;
  dead = false;
  constructor(public x: number, public y: number, public text: string, public color: RGB = [255, 255, 255]) {}

  update() {
    this.y -= 0.5;
    this.life -= 1;
    if (this.life <= 0) this.dead = true;
  }
}

export class Explosion {
  t = 0;
  r: number;
  dead = false;
  constructor(public x: number, public y: number, big = false) {
    this.r = big ? 14 : 8;
  }

  update() {
    this.t += 1;
    if (this.t > 18) this.dead = true;
  }

  draw(surf: Surf, ox: number, oy: number) {
    const f = this.t / 18;
    const r = int(this.r * (0.4 + f));
    const col = f < 0.2 ? PAL.W : f < 0.45 ? PAL.Y : f < 0.7 ? PAL.O : PAL.r;
    const cx = int(this.x) + ox, cy = int(this.y) + oy;
    circle(surf, col, cx, cy, r);
    if (f > 0.3) circle(surf, PAL.K, cx, cy, Math.max(1, int(r * (f - 0.3) * 1.4)));
  }
}
