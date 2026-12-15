"""Player, weapons, enemies, pickups and particles."""

import math
import random

import pygame

from .assets import EMPTY, PLAT, LADDER, SPIKE, BOG, SOLID
from .config import (TILE, ROWS, GRAVITY, MAX_FALL, JUMP_V, WALK, CLIMB, PAL,
                     THROW_FREEZE, INVULN_FRAMES)

rng = random.Random()
EPS = 1e-3   # edges touching a tile boundary do not count as inside it

# --------------------------------------------------------------------- weapons
# Each weapon trades something away. Shown on the attract screen too.
WEAPONS = {
    "lance": dict(max=2, cool=16, name="LANCE",
                  good="STRAIGHT AND TRUE. GOOD ALL-ROUNDER.",
                  bad="TWO AT A TIME. MEDIUM POWER."),
    "dagger": dict(max=3, cool=7, name="DAGGER",
                   good="FASTEST THROW. RAPID FIRE.",
                   bad="WEAK HITS. SHORT REACH."),
    "axe": dict(max=1, cool=26, name="AXE",
                good="HUGE DAMAGE. PIERCES. HITS HIGH. BREAKS SHOTS.",
                bad="SLOW. ONE AT A TIME. ARCS OVER LOW FOES."),
    "torch": dict(max=1, cool=30, name="TORCH",
                  good="LEAVES FIRE THAT BURNS THE DEAD AS THEY RISE.",
                  bad="LOBBED SHORT. USELESS VS FLIERS AND OVER PITS."),
    "sickle": dict(max=1, cool=10, name="SICKLE",
                   good="RETURNS. HITS TWICE. BREAKS SHOTS.",
                   bad="SHORT RANGE. ONE AT A TIME."),
}
WEAPON_ORDER = ["lance", "dagger", "axe", "torch", "sickle"]


# ------------------------------------------------------------------------ base

class Body:
    def __init__(self, x, y, w, h):
        self.x, self.y, self.w, self.h = float(x), float(y), w, h
        self.vx = self.vy = 0.0
        self.on_ground = False
        self.dead = False
        self.hit_wall = False

    @property
    def rect(self):
        return pygame.Rect(int(self.x), int(self.y), self.w, self.h)

    @property
    def cx(self):
        return self.x + self.w / 2

    @property
    def cy(self):
        return self.y + self.h / 2

    @property
    def bottom(self):
        return self.y + self.h

    def physics(self, world, gravity=GRAVITY, drop_through=False):
        self.vy = min(self.vy + gravity, MAX_FALL)
        # horizontal
        self.hit_wall = False
        self.x += self.vx
        if self.vx:
            top_r = int(self.y // TILE)
            bot_r = int((self.y + self.h - EPS) // TILE)
            col = int((self.x + self.w - EPS) // TILE) if self.vx > 0 else int(self.x // TILE)
            for r in range(top_r, bot_r + 1):
                if world.tile(col, r) in SOLID:
                    if self.vx > 0:
                        self.x = col * TILE - self.w
                    else:
                        self.x = (col + 1) * TILE
                    self.hit_wall = True
                    break
        # vertical
        prev_bottom = self.y + self.h
        self.y += self.vy
        self.on_ground = False
        c0 = int(self.x // TILE)
        c1 = int((self.x + self.w - EPS) // TILE)
        if self.vy > 0:
            row = int((self.y + self.h - EPS) // TILE)
            top = row * TILE
            for c in range(c0, c1 + 1):
                t = world.tile(c, row)
                landed = t in SOLID
                if not landed and not drop_through and prev_bottom <= top + 0.01:
                    if t == PLAT or (t == LADDER and world.tile(c, row - 1) != LADDER):
                        landed = True
                if landed:
                    self.y = top - self.h
                    self.vy = 0
                    self.on_ground = True
                    break
        elif self.vy < 0:
            row = int(self.y // TILE)
            for c in range(c0, c1 + 1):
                if world.tile(c, row) in SOLID:
                    self.y = (row + 1) * TILE
                    self.vy = 0
                    break

    def ledge_ahead(self, world, direction):
        """True if there's no floor one step ahead."""
        fx = self.x + self.w + 1 if direction > 0 else self.x - 1
        row = int((self.y + self.h + 1) // TILE)
        t = world.tile(int(fx // TILE), row)
        return not (t in SOLID or t == PLAT)


# ---------------------------------------------------------------------- player

class Player(Body):
    def __init__(self, x, y):
        super().__init__(x, y, 10, 20)
        self.facing = 1
        self.armor = True
        self.weapon = "lance"
        self.state = "normal"     # normal | climb | hurt | dead
        self.crouch = False
        self.throw_t = 0
        self.freeze = 0
        self.cool = 0
        self.invuln = 0
        self.anim = 0
        self.dead_t = 0
        self.jump_vx = 0.0
        self.mover = None
        self.ladder_col = None

    def hurtbox(self):
        r = self.rect
        if self.crouch:
            r.y += 8
            r.h -= 8
        return r.inflate(-2, -2)

    # -- damage --------------------------------------------------------
    def hurt(self, world, src_x):
        if self.invuln or self.state == "dead":
            return
        if self.armor:
            self.armor = False
            self.state = "hurt"
            self.mover = None
            d = -1 if src_x > self.cx else 1
            self.vx = self.jump_vx = 1.3 * d
            self.vy = -3.0
            self.invuln = INVULN_FRAMES
            self.crouch = False
            world.audio.play("armor")
            for _ in range(14):
                world.particles.append(Particle(self.cx, self.cy, rng.uniform(-2, 2), rng.uniform(-3.5, -1),
                                                rng.choice((PAL["G"], PAL["W"], PAL["g"])), 50, size=2))
        else:
            self.die(world)

    def die(self, world):
        if self.state == "dead":
            return
        self.state = "dead"
        self.dead_t = 0
        self.vx = 0
        self.vy = -2.5
        self.crouch = False
        self.mover = None
        world.audio.play("die")

    # -- update --------------------------------------------------------
    def update(self, world, inp):
        self.anim += 1
        if self.state == "dead":
            self.dead_t += 1
            if self.y < ROWS * TILE + 40:
                self.physics(world)
            return
        if self.invuln:
            self.invuln -= 1
        if self.cool:
            self.cool -= 1
        if self.throw_t:
            self.throw_t -= 1
        if self.freeze:
            self.freeze -= 1

        if self.state == "hurt":
            self.vx = self.jump_vx
            self.physics(world)
            if self.on_ground:
                self.state = "normal"
                self.vx = 0
            self._hazards(world)
            return

        if self.state == "climb":
            self._climb(world, inp)
            self._fire(world, inp)
            return

        dx = inp.dir_x()
        cx_col = int(self.cx // TILE)
        if self.on_ground:
            self.crouch = inp.down("down")
            # grab ladder going down from its top
            if inp.down("down") and world.tile(cx_col, int((self.bottom + 1) // TILE)) == LADDER:
                self._start_climb(cx_col)
                self.y += 4
                return
            # grab ladder going up
            if inp.down("up") and self._ladder_at_body(world) is not None:
                self._start_climb(self._ladder_at_body(world))
                return
            if self.freeze or self.crouch:
                self.vx = 0
                if dx and not self.freeze:
                    self.facing = dx
            else:
                self.vx = dx * WALK
                if dx:
                    self.facing = dx
            if inp.pressed("jump") and not self.crouch:
                self.vy = JUMP_V
                self.jump_vx = self.vx
                self.mover = None
                world.audio.play("jump")
        else:
            self.crouch = False
            self.vx = self.jump_vx   # committed jump: no air control
            if inp.down("up") and self._ladder_at_body(world) is not None and self.vy > -1:
                self._start_climb(self._ladder_at_body(world))
                return

        self._fire(world, inp)

        if self.mover:
            self.x += self.mover.dx
        was_ground = self.on_ground
        self.physics(world)
        self._check_movers(world)
        if was_ground and not self.on_ground and self.vy >= 0:
            # walked off a ledge: fall straight down, GnG style
            self.jump_vx = 0
        self._hazards(world)

    def _ladder_at_body(self, world):
        col = int(self.cx // TILE)
        for py in (self.y + 4, self.y + self.h - 2):
            if world.tile(col, int(py // TILE)) == LADDER:
                return col
        return None

    def _start_climb(self, col):
        self.state = "climb"
        self.ladder_col = col
        self.x = col * TILE + TILE / 2 - self.w / 2
        self.vx = self.vy = 0
        self.crouch = False
        self.mover = None

    def _climb(self, world, inp):
        col = self.ladder_col
        self.vx = 0
        dy = (-CLIMB if inp.down("up") else 0) + (CLIMB if inp.down("down") else 0)
        if inp.dir_x():
            self.facing = inp.dir_x()
        if self.throw_t:
            dy = 0
        self.y += dy
        if dy:
            self.anim += 1
        if dy < 0:
            if world.tile(col, int((self.bottom - 4) // TILE)) != LADDER:
                # stepped off the top
                self.y = (int((self.bottom - 4) // TILE) + 1) * TILE - self.h
                self.state = "normal"
                self.on_ground = True
                self.vy = 0
        elif dy > 0:
            below = world.tile(col, int(self.bottom // TILE))
            if below in SOLID:
                self.y = int(self.bottom // TILE) * TILE - self.h
                self.state = "normal"
                self.on_ground = True
            elif world.tile(col, int((self.bottom - 2) // TILE)) != LADDER and \
                    world.tile(col, int((self.y + 2) // TILE)) != LADDER:
                self.state = "normal"
                self.jump_vx = 0
        if inp.pressed("jump"):
            # let go
            self.state = "normal"
            self.jump_vx = 0
            self.vy = 0

    def _fire(self, world, inp):
        if not inp.pressed("fire") or self.cool:
            return
        wp = WEAPONS[self.weapon]
        mine = [s for s in world.shots if s.weapon == self.weapon and not s.dead]
        if len(mine) >= wp["max"]:
            return
        self.cool = wp["cool"]
        self.throw_t = 12
        if self.on_ground and self.state == "normal":
            self.freeze = THROW_FREEZE
            self.vx = 0
        hy = self.y + (13 if self.crouch else 6)
        hx = self.cx + self.facing * 6
        world.shots.append(make_shot(self.weapon, hx, hy, self.facing, self))
        world.audio.play("throw")

    def _check_movers(self, world):
        if self.vy < 0:
            self.mover = None
            return
        r = self.rect
        if self.mover:
            m = self.mover
            if r.right <= m.x or r.left >= m.x + m.w:
                self.mover = None
            else:
                self.y = m.y - self.h
                self.vy = 0
                self.on_ground = True
                return
        for m in world.movers:
            if r.right > m.x and r.left < m.x + m.w:
                prev_bottom = self.bottom - self.vy
                if prev_bottom <= m.y + 1 and self.bottom >= m.y:
                    self.y = m.y - self.h
                    self.vy = 0
                    self.on_ground = True
                    self.mover = m
                    return

    def _hazards(self, world):
        if self.y > ROWS * TILE + 8:
            self.die(world)
            return
        r = self.rect.inflate(-4, -2)
        for ty in range(r.top // TILE, r.bottom // TILE + 1):
            for tx in range(r.left // TILE, r.right // TILE + 1):
                t = world.tile(tx, ty)
                if t == BOG or (t == SPIKE and r.bottom > ty * TILE + 6):
                    if t == BOG:
                        world.splash(self.cx, ty * TILE)
                    self.die(world)
                    return

    # -- draw ----------------------------------------------------------
    def draw(self, surf, ox, oy, spr):
        if self.state == "dead":
            img = spr.get("dead") if self.dead_t > 20 else spr.get(("k" if self.armor else "u") + "jump", 0, self.facing < 0, flash=self.dead_t % 4 < 2)
            surf.blit(img, (int(self.x) - 3 + ox, int(self.bottom) - 24 + oy))
            return
        if self.invuln and (self.invuln // 3) % 2 and self.state != "hurt":
            return
        p = "k" if self.armor else "u"
        flip = self.facing < 0
        if self.state == "climb":
            img = spr.get(p + "climb", (self.anim // 8) % 2)
        elif self.state == "hurt":
            img = spr.get(p + "jump", 0, flip, flash=(self.anim // 2) % 2 == 0)
        elif not self.on_ground:
            img = spr.get(p + ("jthrow" if self.throw_t else "jump"), 0, flip)
        elif self.crouch:
            img = spr.get(p + ("cthrow" if self.throw_t else "crouch"), 0, flip)
        elif self.throw_t:
            img = spr.get(p + "throw", 0, flip)
        elif self.vx:
            img = spr.get(p + "run", (self.anim // 7) % 4, flip)
        else:
            img = spr.get(p + "stand", 0, flip)
        surf.blit(img, (int(self.x) - 3 + ox, int(self.bottom) - 24 + oy))


# ----------------------------------------------------------------------- shots

class Shot(Body):
    destroys_shots = False
    pierce = False
    dmg = 2

    def __init__(self, weapon, x, y, w, h, facing):
        super().__init__(x - w / 2, y - h / 2, w, h)
        self.weapon = weapon
        self.facing = facing
        self.age = 0
        self.hits = set()

    def update(self, world):
        self.age += 1
        self.x += self.vx
        self.y += self.vy
        if world.solid_px(self.cx, self.cy):
            self.on_solid(world)
        if self.x < world.cam_x - 40 or self.x > world.cam_x + 360 or self.y > ROWS * TILE + 20:
            self.dead = True

    def on_solid(self, world):
        self.dead = True
        world.sparks(self.cx, self.cy)

    def on_hit(self, world, enemy):
        if not self.pierce:
            self.dead = True


class Lance(Shot):
    dmg = 2

    def __init__(self, x, y, facing):
        super().__init__("lance", x, y, 16, 5, facing)
        self.vx = 4.6 * facing

    def draw(self, surf, ox, oy, spr):
        surf.blit(spr.get("lance", 0, self.facing < 0), (int(self.x) + ox, int(self.y) + oy))


class Dagger(Shot):
    dmg = 1

    def __init__(self, x, y, facing):
        super().__init__("dagger", x, y, 10, 3, facing)
        self.vx = 6.5 * facing

    def update(self, world):
        super().update(world)
        if self.age > 22:
            self.dead = True

    def draw(self, surf, ox, oy, spr):
        surf.blit(spr.get("dagger", 0, self.facing < 0), (int(self.x) + ox, int(self.y) + oy))


class Axe(Shot):
    dmg = 4
    pierce = True
    destroys_shots = True

    def __init__(self, x, y, facing):
        super().__init__("axe", x, y, 10, 10, facing)
        self.vx = 2.6 * facing
        self.vy = -4.0

    def update(self, world):
        self.vy += 0.17
        super().update(world)

    def draw(self, surf, ox, oy, spr):
        f = (self.age // 4) % 4
        if self.facing < 0:
            f = (4 - f) % 4
        surf.blit(spr.get("axe", f, self.facing < 0), (int(self.x) - 1 + ox, int(self.y) - 1 + oy))


class Torch(Shot):
    dmg = 2

    def __init__(self, x, y, facing):
        super().__init__("torch", x, y, 8, 8, facing)
        self.vx = 2.3 * facing
        self.vy = -2.4

    def update(self, world):
        self.vy += 0.2
        self.age += 1
        self.x += self.vx
        self.y += self.vy
        if world.solid_px(self.cx, self.cy) or world.solid_px(self.cx, self.bottom) or \
                world.tile(int(self.cx // TILE), int(self.bottom // TILE)) == PLAT and self.vy > 0:
            self.burst(world)
        if self.y > ROWS * TILE + 20:
            self.dead = True

    def burst(self, world):
        if self.dead:
            return
        self.dead = True
        # find ground below
        tx = int(self.cx // TILE)
        ty = int(self.cy // TILE)
        for r in range(ty, ROWS):
            t = world.tile(tx, r)
            if t in SOLID or t == PLAT:
                world.shots.append(Fire(self.cx, r * TILE))
                world.audio.play("burn")
                return

    def on_hit(self, world, enemy):
        self.burst(world)

    def draw(self, surf, ox, oy, spr):
        img = spr.get("torch")
        img = pygame.transform.rotate(img, -(self.age * 20) % 360 * self.facing)
        surf.blit(img, (int(self.cx - img.get_width() / 2) + ox, int(self.cy - img.get_height() / 2) + oy))


class Fire(Shot):
    """Ground fire left by the torch. Multi-hit, does not count as a torch in flight."""
    dmg = 1
    pierce = True

    def __init__(self, x, ground_y):
        super().__init__("fire", x, ground_y - 7, 28, 14, 1)
        self.life = 80
        self.tick = {}

    def update(self, world):
        self.age += 1
        if self.age > self.life:
            self.dead = True

    def can_hit(self, enemy):
        t = self.tick.get(id(enemy), -99)
        if self.age - t >= 12:
            self.tick[id(enemy)] = self.age
            return True
        return False

    def draw(self, surf, ox, oy, spr):
        if self.life - self.age < 20 and self.age % 4 < 2:
            return
        for i, dx in enumerate((-12, -2, 6)):
            img = spr.get("flame", (self.age // 5 + i) % 2, i == 1)
            surf.blit(img, (int(self.cx + dx - 6) + ox, int(self.bottom - 10) + oy))


class Sickle(Shot):
    dmg = 2
    pierce = True
    destroys_shots = True

    def __init__(self, x, y, facing, owner):
        super().__init__("sickle", x, y, 11, 11, facing)
        self.vx = 5.0 * facing
        self.owner = owner
        self.returning = False

    def update(self, world):
        self.age += 1
        if not self.returning:
            self.vx -= 0.19 * self.facing
            if self.vx * self.facing <= 0:
                self.returning = True
                self.hits.clear()
        else:
            dx = self.owner.cx - self.cx
            dy = (self.owner.y + 8) - self.cy
            d = math.hypot(dx, dy) or 1
            sp = min(5.0, 1.5 + self.age * 0.05)
            self.vx = dx / d * sp
            self.vy = dy / d * sp
            if d < 10 or self.owner.state == "dead":
                self.dead = True
        self.x += self.vx
        self.y += self.vy
        if self.age > 240:
            self.dead = True

    def draw(self, surf, ox, oy, spr):
        f = (self.age // 3) % 4
        surf.blit(spr.get("sickle", f, self.facing < 0), (int(self.x) + ox, int(self.y) + oy))


def make_shot(weapon, x, y, facing, owner):
    if weapon == "lance":
        return Lance(x, y, facing)
    if weapon == "dagger":
        return Dagger(x, y, facing)
    if weapon == "axe":
        return Axe(x, y, facing)
    if weapon == "torch":
        return Torch(x, y, facing)
    return Sickle(x, y, facing, owner)


# ----------------------------------------------------------------- enemy shots

class EnemyShot(Body):
    def __init__(self, kind, x, y, vx, vy, gravity=0.0, destructible=True, w=6, h=6):
        super().__init__(x - w / 2, y - h / 2, w, h)
        self.kind = kind
        self.vx, self.vy = vx, vy
        self.gravity = gravity
        self.destructible = destructible
        self.age = 0
        self.harmful = True

    def update(self, world):
        self.age += 1
        self.vy += self.gravity
        self.x += self.vx
        self.y += self.vy
        if self.kind == "skull":
            p = world.player
            dx, dy = p.cx - self.cx, p.cy - self.cy
            d = math.hypot(dx, dy) or 1
            self.vx += dx / d * 0.05
            self.vy += dy / d * 0.05
            sp = math.hypot(self.vx, self.vy)
            if sp > 1.3:
                self.vx *= 1.3 / sp
                self.vy *= 1.3 / sp
            if self.age > 420:
                self.dead = True
        if self.kind in ("seed", "bone") and world.solid_px(self.cx, self.cy):
            self.dead = True
            world.sparks(self.cx, self.cy, PAL["E"] if self.kind == "seed" else PAL["W"])
        if self.kind == "hellfire" and self.y > ROWS * TILE:
            self.dead = True
        if self.y > ROWS * TILE + 30 or self.x < world.cam_x - 80 or self.x > world.cam_x + 400:
            self.dead = True

    def draw(self, surf, ox, oy, spr):
        if self.kind == "bone":
            img = spr.get("bone", self.age // 4)
        else:
            img = spr.get(self.kind)
        surf.blit(img, (int(self.cx - img.get_width() / 2) + ox, int(self.cy - img.get_height() / 2) + oy))


class Warning:
    """A flashing marker followed by a hazard (vines, hellfire)."""

    def __init__(self, x, ground_y, kind, delay=45):
        self.x, self.ground_y = x, ground_y
        self.kind = kind
        self.t = 0
        self.delay = delay
        self.dead = False
        self.active = False
        self.harmful = False
        self.destructible = False

    @property
    def rect(self):
        if self.kind == "vine" and self.active:
            h = min(56, (self.t - self.delay) * 8)
            return pygame.Rect(int(self.x) - 6, int(self.ground_y - h), 12, h)
        return pygame.Rect(-999, -999, 1, 1)

    def update(self, world):
        self.t += 1
        if self.t == self.delay:
            if self.kind == "vine":
                self.active = self.harmful = True
                world.audio.play("vine")
            else:
                world.enemy_shots.append(EnemyShot("hellfire", self.x, -10, 0, 2.6, 0.04, False, 8, 10))
                self.dead = True
        if self.kind == "vine" and self.t > self.delay + 36:
            self.dead = True

    def draw(self, surf, ox, oy, spr):
        if not self.active:
            if (self.t // 3) % 2:
                col = PAL["E"] if self.kind == "vine" else PAL["O"]
                for i in range(3):
                    surf.fill(col, (int(self.x) - 6 + i * 5 + ox, int(self.ground_y) - 2 - (self.t // 2 + i * 3) % 6 + oy, 2, 2))
                if self.kind == "fire":
                    surf.fill(PAL["R"], (int(self.x) - 4 + ox, oy, 8, 3))
            return
        r = self.rect
        r.x += ox
        r.y += oy
        pygame.draw.rect(surf, PAL["K"], r)
        pygame.draw.rect(surf, PAL["e"], r.inflate(-2, 0))
        pygame.draw.line(surf, PAL["E"], (r.x + 4, r.y), (r.x + 4, r.bottom))
        for yy in range(r.y + 2, r.bottom, 7):
            surf.fill(PAL["W"], (r.x - 2, yy, 3, 1))
            surf.fill(PAL["W"], (r.right - 1, yy + 3, 3, 1))
        pygame.draw.polygon(surf, PAL["E"], [(r.x, r.y), (r.centerx, r.y - 6), (r.right, r.y)])


# --------------------------------------------------------------------- enemies

class Enemy(Body):
    hp = 1
    score = 100
    contact = True
    flying = False
    draw_w = 16
    is_boss = False

    def __init__(self, x, y, w, h):
        super().__init__(x, y, w, h)
        self.flash = 0
        self.t = 0
        self.facing = -1

    @property
    def hittable(self):
        return True

    def hitbox(self):
        return self.rect

    def receive(self, world, shot):
        """'hit', 'block' or None for a player shot touching this enemy."""
        if self.hittable and shot.rect.colliderect(self.hitbox()):
            return "hit"
        return None

    def take_hit(self, world, dmg, shot=None):
        if not self.hittable:
            return False
        self.hp -= dmg
        self.flash = 6
        if self.hp <= 0:
            self.kill(world)
        else:
            world.audio.play("hit")
        return True

    def kill(self, world):
        self.dead = True
        world.audio.play("kill")
        world.add_score(self.score, self.cx, self.y)
        world.gore(self.cx, self.cy, self.gore_colors())
        self.drop(world)

    def gore_colors(self):
        return (PAL["R"], PAL["r"], PAL["W"])

    def drop(self, world):
        pass

    def tick(self):
        self.t += 1
        if self.flash:
            self.flash -= 1


class Zombie(Enemy):
    score = 100

    def __init__(self, x, ground_y, ghoul=False, speed_mul=1.0, rise=True):
        super().__init__(x, ground_y - 22, 10, 22)
        self.ghoul = ghoul
        self.hp = 3 if ghoul else 2
        self.speed = (0.65 if ghoul else 0.42) * speed_mul
        self.rise = 0.0 if rise else 1.0
        self.state = "rise" if rise else "walk"
        self.life = rng.randrange(500, 800)
        self.sound_done = False

    @property
    def hittable(self):
        return self.rise > 0.4

    def hitbox(self):
        r = self.rect
        h = int(r.h * self.rise)
        return pygame.Rect(r.x, r.bottom - h, r.w, h)

    @property
    def contact_active(self):
        return self.rise > 0.5

    def update(self, world):
        self.tick()
        p = world.player
        if self.state == "rise":
            if not self.sound_done:
                world.audio.play("rise")
                self.sound_done = True
                self.facing = 1 if p.cx > self.cx else -1
            self.rise = min(1.0, self.rise + 1 / 45)
            if self.t % 6 == 0:
                world.particles.append(Particle(self.cx + rng.uniform(-6, 6), self.bottom - 1, rng.uniform(-0.6, 0.6),
                                                rng.uniform(-1.6, -0.6), PAL["n"], 22))
            if self.rise >= 1:
                self.state = "walk"
            return
        if self.state == "sink":
            self.rise -= 1 / 40
            if self.rise <= 0:
                self.dead = True
            return
        self.vx = self.speed * self.facing
        self.physics(world)
        if self.on_ground and (self.hit_wall or self.ledge_ahead(world, self.facing)):
            self.facing *= -1
        self.life -= 1
        if self.life <= 0 and self.on_ground:
            self.state = "sink"
        if self.y > ROWS * TILE:
            self.dead = True

    def drop(self, world):
        if rng.random() < 0.12:
            world.items.append(Item(self.cx, self.y, world.roll_item(treasure_only=True)))

    def gore_colors(self):
        return (PAL["C"], PAL["g"], PAL["v"]) if self.ghoul else (PAL["Z"], PAL["z"], PAL["P"])

    def draw(self, surf, ox, oy, spr):
        name = "ghoul" if self.ghoul else "zombie"
        img = spr.get(name, (self.t // 12) % 2 if self.state == "walk" else 0, self.facing < 0, flash=self.flash > 0)
        dx = int(self.x) - 3 + ox
        if self.rise < 1:
            h = int(24 * self.rise)
            if h <= 0:
                return
            surf.blit(img, (dx, int(self.bottom) - h + oy), pygame.Rect(0, 0, 16, h))
        else:
            surf.blit(img, (dx, int(self.bottom) - 24 + oy))


class Plant(Enemy):
    hp = 4
    score = 200

    def __init__(self, x, ground_y, volley=1):
        super().__init__(x + 4, ground_y - 22, 16, 22)
        self.cool = rng.randrange(40, 100)
        self.open = 0
        self.volley = volley

    def hitbox(self):
        return self.rect

    def update(self, world):
        self.tick()
        p = world.player
        self.facing = 1 if p.cx > self.cx else -1
        if self.open:
            self.open -= 1
            if self.open == 18:
                self._spit(world, p)
            return
        if self.cool > 0:
            self.cool -= 1
        elif abs(p.cx - self.cx) < 200 and p.state != "dead":
            self.open = 34
            self.cool = int(rng.randrange(100, 170) / world.speed_mul)

    def _spit(self, world, p):
        world.audio.play("spit")
        dx = p.cx - self.cx
        base = max(-2.4, min(2.4, dx / 55))
        spread = [0] if self.volley == 1 else [-0.5, 0, 0.5] if self.volley == 3 else [-0.8, -0.4, 0, 0.4, 0.8]
        for s in spread:
            world.enemy_shots.append(EnemyShot("seed", self.cx + self.facing * 6, self.y + 6,
                                               base + s, -2.8 + abs(s), 0.11))

    def drop(self, world):
        if rng.random() < 0.3:
            world.items.append(Item(self.cx, self.y, world.roll_item()))

    def gore_colors(self):
        return (PAL["E"], PAL["e"], PAL["P"])

    def draw(self, surf, ox, oy, spr):
        img = spr.get("plant", 1 if self.open else 0, self.facing < 0, flash=self.flash > 0)
        surf.blit(img, (int(self.cx) - 12 + ox, int(self.bottom) - 24 + oy))


class Crow(Enemy):
    hp = 1
    score = 100
    flying = True

    def __init__(self, x, ground_y):
        super().__init__(x + 2, ground_y - 12, 12, 10)
        self.state = "perch"

    def update(self, world):
        self.tick()
        p = world.player
        if self.state == "perch":
            self.facing = 1 if p.cx > self.cx else -1
            if abs(p.cx - self.cx) < 120 and p.state != "dead":
                self.state = "fly"
                self.vx = 1.55 * self.facing * world.speed_mul
                self.t = 0
                world.audio.play("caw")
            return
        dy = (p.cy - 4) - self.cy
        self.vy = max(-1.1, min(1.1, dy * 0.035)) + math.sin(self.t * 0.12) * 1.0
        self.x += self.vx
        self.y += self.vy
        if self.x < world.cam_x - 60 or self.x > world.cam_x + 380:
            self.dead = True

    def drop(self, world):
        if rng.random() < 0.15:
            world.items.append(Item(self.cx, self.y, world.roll_item(treasure_only=True)))

    def gore_colors(self):
        return (PAL["K"], PAL["b"], PAL["Y"])

    def draw(self, surf, ox, oy, spr):
        if self.state == "perch":
            img = spr.get("crow_perch", 0, self.facing < 0, flash=self.flash > 0)
        else:
            img = spr.get("crow_fly", (self.t // 6) % 2, self.vx < 0, flash=self.flash > 0)
        surf.blit(img, (int(self.x) - 2 + ox, int(self.bottom) - 12 + oy))


class Bat(Enemy):
    hp = 1
    score = 100
    flying = True

    def __init__(self, x, top_y):
        super().__init__(x + 2, top_y, 12, 8)
        self.state = "hang"

    def update(self, world):
        self.tick()
        p = world.player
        if self.state == "hang":
            if abs(p.cx - self.cx) < 90 and p.state != "dead":
                self.state = "fly"
                self.t = 0
                world.audio.play("bat")
            return
        if self.t > 600:
            self.vy -= 0.08
        else:
            dx, dy = p.cx - self.cx, (p.cy - 6) - self.cy
            d = math.hypot(dx, dy) or 1
            self.vx += dx / d * 0.07 + rng.uniform(-0.15, 0.15)
            self.vy += dy / d * 0.07 + math.sin(self.t * 0.25) * 0.12
        sp = math.hypot(self.vx, self.vy)
        mx = 1.5 * world.speed_mul
        if sp > mx:
            self.vx *= mx / sp
            self.vy *= mx / sp
        self.x += self.vx
        self.y += self.vy
        if self.t % 30 == 0:
            world.audio.play("bat")
        if self.y < -30 or self.x < world.cam_x - 80 or self.x > world.cam_x + 400:
            self.dead = True

    def gore_colors(self):
        return (PAL["P"], PAL["K"], PAL["R"])

    def draw(self, surf, ox, oy, spr):
        if self.state == "hang":
            img = spr.get("bat_hang", 0, False, flash=self.flash > 0)
        else:
            img = spr.get("bat_fly", (self.t // 5) % 2, False, flash=self.flash > 0)
        surf.blit(img, (int(self.x) - 2 + ox, int(self.y) + oy))


class Chest(Enemy):
    hp = 2
    score = 50
    contact = False

    def __init__(self, x, ground_y):
        super().__init__(x, ground_y - 10, 16, 10)

    def update(self, world):
        self.tick()

    def kill(self, world):
        self.dead = True
        world.audio.play("chest")
        world.add_score(self.score, self.cx, self.y)
        world.gore(self.cx, self.cy, (PAL["N"], PAL["n"], PAL["Y"]))
        world.items.append(Item(self.cx, self.y - 4, world.roll_item(chest=True)))

    def draw(self, surf, ox, oy, spr):
        surf.blit(spr.get("chest", 0, False, flash=self.flash > 0), (int(self.x) + ox, int(self.y) + oy))


# ----------------------------------------------------------------- level props

class Mover:
    """Drifting log over the bog. One-way from above."""

    def __init__(self, x, y, x0, x1, speed):
        self.x, self.y = float(x), float(y)
        self.w, self.h = 48, 8
        self.x0, self.x1 = x0, x1
        self.speed = speed
        self.dir = 1
        self.dx = 0.0

    def update(self, world):
        nx = self.x + self.speed * self.dir
        if nx > self.x1:
            nx, self.dir = self.x1, -1
        elif nx < self.x0:
            nx, self.dir = self.x0, 1
        self.dx = nx - self.x
        self.x = nx

    def draw(self, surf, ox, oy, spr):
        x, y = int(self.x) + ox, int(self.y) + oy
        pygame.draw.rect(surf, PAL["K"], (x, y, self.w, self.h))
        pygame.draw.rect(surf, PAL["N"], (x + 1, y + 1, self.w - 2, self.h - 2))
        pygame.draw.line(surf, PAL["T"], (x + 2, y + 1), (x + self.w - 3, y + 1))
        pygame.draw.line(surf, PAL["n"], (x + 2, y + 5), (x + self.w - 3, y + 5))
        for i in range(6, self.w - 4, 11):
            surf.fill(PAL["n"], (x + i, y + 3, 3, 1))
        pygame.draw.circle(surf, PAL["T"], (x + 3, y + 4), 3)
        pygame.draw.circle(surf, PAL["n"], (x + 3, y + 4), 1)


class Flag:
    def __init__(self, x, ground_y):
        self.x, self.y = x + 4, ground_y - 32
        self.active = False
        self.dead = False

    def draw(self, surf, ox, oy, spr):
        surf.blit(spr.get("flag_on" if self.active else "flag_off"), (int(self.x) + ox, int(self.y) + oy))


# ---------------------------------------------------------------------- pickups

class Item(Body):
    def __init__(self, x, y, kind):
        super().__init__(x - 6, y - 6, 12, 10)
        self.kind = kind
        self.vy = -2.5
        self.life = 600

    def update(self, world):
        self.life -= 1
        if self.life <= 0:
            self.dead = True
        self.vx = 0
        self.physics(world)
        if self.y > ROWS * TILE:
            self.dead = True

    def draw(self, surf, ox, oy, spr):
        if self.life < 150 and (self.life // 4) % 2:
            return
        if self.kind.startswith("weapon:"):
            img = spr.get("icon_" + self.kind[7:])
        else:
            img = spr.get(self.kind)
        surf.blit(img, (int(self.cx - img.get_width() / 2) + ox, int(self.bottom - img.get_height()) + oy))


# -------------------------------------------------------------------- particles

class Particle:
    def __init__(self, x, y, vx, vy, color, life, gravity=0.15, size=1):
        self.x, self.y, self.vx, self.vy = x, y, vx, vy
        self.color = color
        self.life = life
        self.gravity = gravity
        self.size = size
        self.dead = False

    def update(self, world):
        self.vy += self.gravity
        self.x += self.vx
        self.y += self.vy
        self.life -= 1
        if self.life <= 0:
            self.dead = True

    def draw(self, surf, ox, oy, spr):
        surf.fill(self.color, (int(self.x) + ox, int(self.y) + oy, self.size, self.size))


class Popup:
    def __init__(self, x, y, text, color=(255, 255, 255)):
        self.x, self.y, self.text, self.color = x, y, text, color
        self.life = 50
        self.dead = False

    def update(self, world):
        self.y -= 0.5
        self.life -= 1
        if self.life <= 0:
            self.dead = True


class Explosion:
    def __init__(self, x, y, big=False):
        self.x, self.y = x, y
        self.t = 0
        self.r = 14 if big else 8
        self.dead = False

    def update(self, world):
        self.t += 1
        if self.t > 18:
            self.dead = True

    def draw(self, surf, ox, oy, spr):
        f = self.t / 18
        r = int(self.r * (0.4 + f))
        col = PAL["W"] if f < 0.2 else PAL["Y"] if f < 0.45 else PAL["O"] if f < 0.7 else PAL["r"]
        c = (int(self.x) + ox, int(self.y) + oy)
        pygame.draw.circle(surf, col, c, r)
        if f > 0.3:
            pygame.draw.circle(surf, PAL["K"], c, max(1, int(r * (f - 0.3) * 1.4)))
