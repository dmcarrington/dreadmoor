"""The three stage bosses."""

import math
import random

import pygame

from .config import PAL
from .entities import Enemy, EnemyShot, Warning, Explosion, Particle

rng = random.Random()


class Boss(Enemy):
    is_boss = True
    contact = True

    def __init__(self, x, y, w, h, hp, world):
        super().__init__(x, y, w, h)
        self.hp = self.max_hp = int(hp * world.boss_mul)
        self.state = "intro"
        self.st = 0
        self.world = world

    @property
    def hittable(self):
        return self.state not in ("intro", "dying")

    @property
    def contact_active(self):
        return self.state not in ("intro", "dying")

    def set(self, state):
        self.state = state
        self.st = 0

    def take_hit(self, world, dmg, shot=None):
        if not self.hittable:
            return False
        self.hp -= dmg
        self.flash = 5
        world.audio.play("bosshit")
        if self.hp <= 0:
            self.hp = 0
            self.kill(world)
        return True

    def kill(self, world):
        self.set("dying")
        world.audio.play("roar")
        world.boss_dying(self)

    def update_dying(self, world):
        self.st += 1
        r = self.hitbox()
        if self.st % 5 == 0:
            world.fx.append(Explosion(rng.uniform(r.left, r.right), rng.uniform(r.top, r.bottom), big=True))
        if self.st % 12 == 0:
            world.audio.play("explode")
            world.shake(6)
        if self.st > 150:
            world.gore(self.cx, self.cy, (PAL["W"], PAL["R"], PAL["Y"]), n=60)
            world.add_score(self.score, self.cx, self.y)
            self.dead = True

    def clamp_arena(self, world):
        lo = world.arena_l + 4
        hi = world.arena_r - self.w - 4
        self.x = max(lo, min(hi, self.x))

    @property
    def hp_frac(self):
        return self.hp / self.max_hp


# ----------------------------------------------------------------- bone warden

class Warden(Boss):
    score = 3000
    name = "THE BONE WARDEN"

    def __init__(self, x, ground_y, world):
        super().__init__(x, ground_y - 60, 34, 60, 40, world)
        self.rise = 0.0
        self.cycle = 0

    def hitbox(self):
        r = self.rect
        h = int(r.h * self.rise)
        return pygame.Rect(r.x, r.bottom - h, r.w, h)

    def update(self, world):
        self.tick()
        if self.state == "dying":
            return self.update_dying(world)
        self.st += 1
        p = world.player
        spd = world.speed_mul * (1.3 if self.hp_frac < 0.5 else 1.0)
        if self.state == "intro":
            if self.st == 1:
                world.audio.play("roar")
            self.rise = min(1.0, self.st / 90)
            if self.st % 4 == 0:
                world.shake(2)
                world.particles.append(Particle(self.cx + rng.uniform(-20, 20), self.bottom - 1,
                                                rng.uniform(-1, 1), rng.uniform(-2.5, -1), PAL["n"], 30))
            if self.st >= 100:
                self.set("walk")
            return
        if self.state == "walk":
            self.facing = 1 if p.cx > self.cx else -1
            self.vx = 0.55 * self.facing * spd
            self.physics(world)
            if self.st > 80 / spd:
                self.cycle += 1
                self.set("leap" if self.cycle % 3 == 0 else "throw")
        elif self.state == "throw":
            self.vx = 0
            self.physics(world)
            if self.st == 14:
                dx = p.cx - self.cx
                vx = max(-3.2, min(3.2, dx / 48))
                hand = (self.cx + self.facing * 14, self.y + 4)
                world.enemy_shots.append(EnemyShot("bone", *hand, vx, -4.2, 0.16, True, 8, 8))
                if self.hp_frac < 0.6:
                    world.enemy_shots.append(EnemyShot("bone", *hand, vx * 0.55, -5.0, 0.16, True, 8, 8))
                world.audio.play("throw")
            if self.st >= 32:
                self.set("walk")
        elif self.state == "leap":
            if self.st == 1:
                self.vy = -5.4
                self.vx = max(-2.6, min(2.6, (p.cx - self.cx) / 42))
            self.physics(world)
            if self.on_ground and self.st > 5:
                world.audio.play("slam")
                world.shake(14)
                for d in (-1, 1):
                    world.enemy_shots.append(EnemyShot("bone", self.cx + d * 18, self.bottom - 6,
                                                       2.4 * d, -1.5, 0.1, True, 8, 8))
                self.set("walk")
        self.clamp_arena(world)

    def draw(self, surf, ox, oy, spr):
        frame = 1 if self.state == "throw" and self.st < 22 else 0
        img = spr.get("warden", frame, self.facing < 0, flash=self.flash > 0 or
                      (self.state == "dying" and self.st % 6 < 3))
        x = int(self.cx) - 24 + ox
        if self.rise < 1:
            h = int(64 * self.rise)
            surf.blit(img, (x, int(self.bottom) - h + oy), pygame.Rect(0, 0, 48, h))
        else:
            surf.blit(img, (x, int(self.bottom) - 64 + oy))


# ------------------------------------------------------------------ mother maw

class Maw(Boss):
    score = 4000
    name = "MOTHER MAW"
    rooted = True

    def __init__(self, x, ground_y, world):
        super().__init__(x, ground_y - 80, 64, 80, 48, world)
        self.rise = 0.0
        self.cycle = 0
        self.ground_y = ground_y

    def head(self):
        return pygame.Rect(int(self.x) + 8, int(self.y) + 4, 44, 24)

    def hitbox(self):
        h = int(80 * self.rise)
        return pygame.Rect(int(self.x) + 12, int(self.bottom) - h, 40, h)

    def receive(self, world, shot):
        if not self.hittable:
            return None
        sr = shot.rect
        if self.state == "open" and sr.colliderect(self.head()):
            return "hit"
        if sr.colliderect(self.hitbox()) or sr.colliderect(self.head()):
            return "block"
        return None

    def update(self, world):
        self.tick()
        if self.state == "dying":
            return self.update_dying(world)
        self.st += 1
        p = world.player
        angry = self.hp_frac < 0.5
        if self.state == "intro":
            if self.st == 1:
                world.audio.play("roar")
            self.rise = min(1.0, self.st / 100)
            if self.st % 4 == 0:
                world.shake(2)
            if self.st >= 110:
                self.set("closed")
            return
        if self.state == "closed":
            if self.st >= (55 if angry else 85) / world.speed_mul:
                self.cycle += 1
                self.set("vines" if self.cycle % 3 == 0 else "open")
        elif self.state == "open":
            if self.st in (14, 36, 58):
                world.audio.play("spit")
                spread = (-1.2, -0.6, 0, 0.6) if angry else (-0.9, -0.3, 0.3)
                for s in spread:
                    vx = -1.6 + s + (p.cx - self.cx) / 160
                    world.enemy_shots.append(EnemyShot("seed", self.x + 10, self.y + 18, vx, -3.0 - abs(s), 0.12))
            if self.st >= 74:
                self.set("closed")
        elif self.state == "vines":
            if self.st == 1:
                world.audio.play("roar")
                xs = [p.cx, p.cx - 44, p.cx + 44] + ([p.cx - 88] if angry else [])
                for i, x in enumerate(xs):
                    x = max(world.arena_l + 8, min(self.x - 4, x))
                    world.enemy_shots.append(Warning(x, self.ground_y, "vine", 45 + i * 8))
            if self.st >= 100:
                self.set("closed")

    def draw(self, surf, ox, oy, spr):
        frame = 1 if self.state == "open" else 0
        img = spr.get("maw", frame, False, flash=self.flash > 0 or (self.state == "dying" and self.st % 6 < 3))
        x = int(self.x) + ox
        if self.rise < 1:
            h = int(80 * self.rise)
            surf.blit(img, (x, int(self.bottom) - h + oy), pygame.Rect(0, 0, 64, h))
        else:
            surf.blit(img, (x, int(self.y) + oy))
        if self.state == "open" and self.t % 8 < 4:
            hr = self.head()
            surf.fill(PAL["Y"], (hr.centerx - 1 + ox, hr.y - 6 + oy, 2, 3))


# ------------------------------------------------------------------ pale abbot

class Abbot(Boss):
    score = 6000
    name = "THE PALE ABBOT"

    def __init__(self, x, ground_y, world):
        super().__init__(x, 50, 30, 52, 56, world)
        self.alpha = 0
        self.base_y = 50.0
        self.cast_kind = 0
        self.cast_t = 0
        self.spots = None

    @property
    def hittable(self):
        return self.state == "visible" or (self.state in ("fadein", "fadeout") and self.alpha > 140)

    @property
    def contact_active(self):
        return self.state == "visible"

    def hitbox(self):
        return self.rect

    def _spots(self, world):
        L, R = world.arena_l, world.arena_r
        return [(L + 30, 40), (R - 60, 40), ((L + R) / 2 - 15, 24), (L + 50, 76), (R - 80, 76)]

    def update(self, world):
        self.tick()
        if self.state == "dying":
            self.alpha = 255
            return self.update_dying(world)
        self.st += 1
        p = world.player
        angry = self.hp_frac < 0.5
        if self.cast_t:
            self.cast_t -= 1
        if self.state == "intro":
            if self.st == 1:
                world.audio.play("teleport")
            self.alpha = min(255, self.st * 3)
            if self.st >= 100:
                self.set("visible")
        elif self.state == "visible":
            self.alpha = 255
            self.facing = 1 if p.cx > self.cx else -1
            self.y = self.base_y + math.sin(self.t * 0.05) * 6
            period = 50 if angry else 70
            if self.st % period == 0:
                self._cast(world, angry)
            if self.st >= (150 if angry else 190):
                self.set("fadeout")
                world.audio.play("teleport")
        elif self.state == "fadeout":
            self.alpha = max(0, 255 - self.st * 9)
            if self.st >= 30:
                self.set("hidden")
        elif self.state == "hidden":
            self.alpha = 0
            if self.st >= (25 if angry else 45):
                spots = self._spots(world)
                choices = [s for s in spots if abs(s[0] + 15 - p.cx) > 50] or spots
                self.x, self.base_y = rng.choice(choices)
                self.y = self.base_y
                self.set("fadein")
                world.audio.play("teleport")
        elif self.state == "fadein":
            self.alpha = min(255, self.st * 9)
            if self.st >= 30:
                self.set("visible")

    def _cast(self, world, angry):
        self.cast_t = 24
        p = world.player
        if self.cast_kind % 2 == 0:
            n = 3 if angry else 2
            for i in range(n):
                vx = (i - (n - 1) / 2) * 1.0
                world.enemy_shots.append(EnemyShot("skull", self.cx, self.y + 30, vx, -0.8, 0.0, True, 10, 9))
            world.audio.play("caw")
        else:
            n = 6 if angry else 4
            xs = [p.cx] + [rng.uniform(world.arena_l + 10, world.arena_r - 10) for _ in range(n - 1)]
            for i, x in enumerate(xs):
                world.enemy_shots.append(Warning(x, 0, "fire", 40 + i * 6))
            world.audio.play("burn")
        self.cast_kind += 1

    def draw(self, surf, ox, oy, spr):
        if self.alpha <= 0:
            return
        img = spr.get("abbot", 1 if self.cast_t else 0, self.facing < 0,
                      flash=self.flash > 0 or (self.state == "dying" and self.st % 6 < 3))
        if self.alpha < 255:
            img = img.copy()
            img.set_alpha(self.alpha)
        surf.blit(img, (int(self.cx) - 24 + ox, int(self.y) - 4 + oy))
        if self.state == "visible" and self.t % 10 < 5:
            # glowing hands
            surf.fill(PAL["C"], (int(self.cx) - 22 + ox, int(self.y) + 28 + oy, 2, 2))
            surf.fill(PAL["C"], (int(self.cx) + 20 + ox, int(self.y) + 28 + oy, 2, 2))


BOSSES = {"warden": Warden, "maw": Maw, "abbot": Abbot}
