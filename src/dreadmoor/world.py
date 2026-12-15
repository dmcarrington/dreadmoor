"""A stage in play: spawning, collisions, camera, HUD, checkpoint, timer, boss."""

import random

import pygame

from .assets import EMPTY, DIRT, STONE, PLAT, LADDER, SPIKE, BOG, GRAVE, SOLID
from .bosses import BOSSES
from .config import SCREEN_W, SCREEN_H, TILE, ROWS, VIEW_Y, HUD_H, LEVEL_TIME, PAL
from .entities import (Player, Zombie, Plant, Crow, Bat, Chest, Mover, Flag, Item,
                       Particle, Popup, Fire, WEAPONS)
from .levels import LEVELS

rng = random.Random()

ITEM_SCORE = {"coin": 200, "bag": 500, "chalice": 1000}


class World:
    def __init__(self, game, at_checkpoint=False):
        self.game = game
        self.audio = game.audio
        self.spr = game.spr
        self.font = game.font
        s = game.session
        self.L = LEVELS[s.stage]()
        self.tile_imgs = game.tiles_for(self.L.theme)
        self.bg = game.bg_for(self.L.theme)
        self.loop = s.loop
        self.speed_mul = 1.0 + 0.25 * self.loop
        self.boss_mul = 1.0 + 0.3 * self.loop
        self.arena_l = self.L.arena_x * TILE
        self.arena_r = self.arena_l + SCREEN_W
        self.reset(at_checkpoint)

    # ------------------------------------------------------------- setup
    def reset(self, at_checkpoint):
        L = self.L
        self.shots, self.enemy_shots, self.enemies = [], [], []
        self.items, self.particles, self.fx, self.popups = [], [], [], []
        self.movers, self.flags = [], []
        self.spawned = [False] * len(L.spawns)
        for i, (kind, px, py, ex) in enumerate(L.spawns):
            if kind == "mover":
                self.movers.append(Mover(px, py + TILE - 8, ex["x0"], ex["x1"], ex["speed"] * self.speed_mul))
                self.spawned[i] = True
            elif kind == "flag":
                f = Flag(px, py + TILE)
                f.active = at_checkpoint
                self.flags.append(f)
                self.spawned[i] = True
        px = L.checkpoint_x if at_checkpoint else L.start_x
        gy = self.surface_below(int(px // TILE) , 0) or 9 * TILE
        self.player = Player(px, gy - 20)
        self.cam_x = float(max(0, min(L.w * TILE - SCREEN_W, px - 120)))
        self.frame = 0
        self.time_left = LEVEL_TIME * 60
        self.checkpoint = at_checkpoint
        self.boss = None
        self.boss_started = False
        self.boss_timer = 0
        self.locked = False
        self.clear_t = 0
        self.bonus = 0
        self.done_t = 0
        self.zombie_t = 90
        self.shake_t = 0
        self.lightning = 0
        self.thunder_at = 0
        self.next_flash = rng.randrange(240, 600)
        self.paused = False
        self.audio.music(L.music)

    def surface_below(self, col, from_row):
        for r in range(max(1, from_row), ROWS):
            if self.tile(col, r) in SOLID and self.tile(col, r - 1) not in SOLID:
                return r * TILE
        return None

    # ------------------------------------------------------------- queries
    def tile(self, tx, ty):
        if ty < 0:
            return EMPTY if tx >= 0 and tx < self.L.w else STONE
        if ty >= ROWS:
            return EMPTY
        if tx < 0 or tx >= self.L.w:
            return STONE
        return self.L.tiles[ty][tx]

    def solid_px(self, px, py):
        return self.tile(int(px // TILE), int(py // TILE)) in SOLID

    # ------------------------------------------------------------- effects
    def add_score(self, pts, x=None, y=None):
        if x is not None:
            self.popups.append(Popup(x, y, str(pts)))
        if self.game.session.add(pts):
            self.audio.play("checkpoint")
            self.popups.append(Popup(self.player.cx, self.player.y - 10, "1UP", PAL["Y"]))

    def shake(self, n):
        self.shake_t = max(self.shake_t, n)

    def sparks(self, x, y, color=None):
        for _ in range(5):
            self.particles.append(Particle(x, y, rng.uniform(-1.5, 1.5), rng.uniform(-2, 0.5),
                                           color or PAL["Y"], rng.randrange(8, 16), 0.1))

    def gore(self, x, y, colors, n=16):
        for _ in range(n):
            self.particles.append(Particle(x, y, rng.uniform(-2, 2), rng.uniform(-3.5, -0.5),
                                           rng.choice(colors), rng.randrange(20, 45), 0.18,
                                           size=rng.choice((1, 1, 2))))

    def splash(self, x, y):
        for _ in range(12):
            self.particles.append(Particle(x, y, rng.uniform(-1.5, 1.5), rng.uniform(-3, -1),
                                           PAL["E"] if self.L.theme != "chapel" else PAL["R"], 30, 0.15, 2))

    def roll_item(self, treasure_only=False, chest=False):
        p = self.player
        if chest and not p.armor and rng.random() < 0.6:
            return "armor"
        if not treasure_only and rng.random() < (0.5 if chest else 0.45):
            return "weapon:" + rng.choice([w for w in WEAPONS if w != p.weapon])
        return rng.choice(["coin", "coin", "bag", "chalice"] if chest else ["coin", "coin", "bag"])

    def boss_dying(self, boss):
        self.enemy_shots.clear()
        for e in self.enemies:
            if not e.is_boss:
                e.dead = True
        self.audio.stop_music()

    # ------------------------------------------------------------- update
    def update(self, inp):
        if inp.pressed("start") and not self.clear_t and self.player.state != "dead":
            self.paused = not self.paused
            self.audio.play("select")
        if self.paused:
            if inp.pressed("back"):
                self.game.to_title()
            return
        self.frame += 1
        p = self.player
        L = self.L

        for m in self.movers:
            m.update(self)
        p.update(self, inp)

        # level bounds / arena lock
        if self.locked:
            p.x = max(self.arena_l, min(self.arena_r - p.w, p.x))
            if self.boss and getattr(self.boss, "rooted", False) and self.boss.state != "dying":
                # no hiding behind a rooted boss
                p.x = min(p.x, self.boss.x + 20 - p.w)
        p.x = max(0, min(L.w * TILE - p.w, p.x))

        self._spawn()
        self._zombies()
        self._boss_logic()

        for group in (self.enemies, self.shots, self.enemy_shots, self.items,
                      self.particles, self.fx, self.popups):
            for o in group:
                o.update(self)
        self._collide()
        for name in ("enemies", "shots", "enemy_shots", "items", "particles", "fx", "popups"):
            setattr(self, name, [o for o in getattr(self, name) if not o.dead])
        # cull far-away non-boss enemies
        self.enemies = [e for e in self.enemies
                        if e.is_boss or self.cam_x - 200 < e.x < self.cam_x + SCREEN_W + 200]

        # checkpoint
        if not self.checkpoint and p.x >= L.checkpoint_x and p.state != "dead":
            self.checkpoint = True
            self.game.session.checkpoint = True
            for f in self.flags:
                f.active = True
            self.audio.play("checkpoint")
            self.popups.append(Popup(p.cx, p.y - 12, "CHECKPOINT", PAL["Y"]))

        # timer
        if p.state != "dead" and not self.clear_t:
            self.time_left -= 1
            if self.time_left <= 20 * 60 and self.time_left % 60 == 0:
                self.audio.play("beep")
            if self.time_left <= 0:
                self.time_left = 0
                p.die(self)

        self._camera()
        self._weather()
        if self.shake_t:
            self.shake_t -= 1

        if p.state == "dead" and p.dead_t > 150:
            self.game.player_died()
            return
        if self.clear_t:
            self._clear_sequence()

    def _spawn(self):
        lo, hi = self.cam_x - 24, self.cam_x + SCREEN_W + 24
        for i, (kind, px, py, ex) in enumerate(self.L.spawns):
            if self.spawned[i] or not (lo <= px <= hi):
                continue
            self.spawned[i] = True
            ground = py + TILE
            if kind == "zombie":
                e = Zombie(px + 3, ground, self.L.theme == "chapel", self.speed_mul, rise=False)
            elif kind == "plant":
                volley = 1 + 2 * min(2, self.loop + (1 if self.L.theme == "forest" else 0))
                e = Plant(px, ground, min(5, volley))
            elif kind == "crow":
                e = Crow(px, ground)
            elif kind == "bat":
                e = Bat(px, py)
            elif kind == "chest":
                e = Chest(px, ground)
            else:
                continue
            self.enemies.append(e)

    def _zombies(self):
        p = self.player
        if self.boss_started or p.state == "dead":
            return
        if not any(a <= p.x <= b for a, b in self.L.zombie_zones):
            return
        self.zombie_t -= 1
        if self.zombie_t > 0:
            return
        self.zombie_t = int(rng.randrange(80, 160) / self.speed_mul)
        if sum(1 for e in self.enemies if isinstance(e, Zombie)) >= 3 + self.loop:
            return
        for _ in range(6):
            x = p.cx + rng.choice((-1, 1)) * rng.uniform(36, 140)
            if not (self.cam_x + 8 < x < self.cam_x + SCREEN_W - 16):
                continue
            col = int(x // TILE)
            best = None
            for r in range(1, ROWS):
                if self.tile(col, r) in (DIRT, STONE) and self.tile(col, r - 1) == EMPTY:
                    if best is None or abs(r * TILE - p.bottom) < abs(best - p.bottom):
                        best = r * TILE
            if best is None:
                continue
            # need floor under the full body width too
            if self.tile(int((x + 10) // TILE), best // TILE) not in (DIRT, STONE):
                continue
            self.enemies.append(Zombie(x - 5, best, self.L.theme == "chapel", self.speed_mul))
            return

    def _boss_logic(self):
        p = self.player
        if not self.boss_started and p.x > self.arena_l + 40 and p.state != "dead":
            self.boss_started = True
            self.locked = True
            self.boss_timer = 70
            self.audio.stop_music()
            for e in self.enemies:
                if e.x < self.arena_l:
                    e.dead = True
        if self.boss_started and self.boss is None and self.boss_timer:
            self.boss_timer -= 1
            if self.boss_timer == 0:
                cls = BOSSES[self.L.boss]
                if self.L.boss == "abbot":
                    b = cls(self.arena_l + SCREEN_W / 2 - 15, 9 * TILE, self)
                else:
                    b = cls(self.arena_r - 90, 9 * TILE, self)
                self.boss = b
                self.enemies.append(b)
                self.audio.music("boss")
        if self.boss and self.boss.dead and not self.clear_t:
            self.clear_t = 1
            self.audio.music("clear", loop=False)

    def _clear_sequence(self):
        self.clear_t += 1
        t = self.clear_t
        if t < 200:
            return
        if self.time_left >= 60:
            # tally one second of remaining time per frame
            self.time_left -= 60
            self.bonus += 50
            self.add_score(50)
            if t % 2 == 0:
                self.audio.play("move")
        else:
            self.time_left = 0
            if not self.done_t:
                self.done_t = t
            elif t - self.done_t > 90:
                self.game.stage_cleared()

    def _collide(self):
        p = self.player
        # player shots -> enemies
        for s in self.shots:
            if s.dead:
                continue
            for e in self.enemies:
                if e.dead or s.dead:
                    continue
                res = e.receive(self, s)
                if res is None:
                    continue
                if res == "block":
                    if not isinstance(s, Fire):
                        self.audio.play("tink")
                        self.sparks(s.cx, s.cy, PAL["W"])
                        s.dead = True
                    continue
                if isinstance(s, Fire):
                    if not s.can_hit(e):
                        continue
                elif s.pierce:
                    if id(e) in s.hits:
                        continue
                    s.hits.add(id(e))
                if e.take_hit(self, s.dmg, s):
                    self.sparks(s.cx, s.cy)
                    s.on_hit(self, e)
        # shot-breaking weapons
        for s in self.shots:
            if s.destroys_shots and not s.dead:
                for es in self.enemy_shots:
                    if es.destructible and not es.dead and s.rect.colliderect(es.rect):
                        es.dead = True
                        self.audio.play("tink")
                        self.sparks(es.cx, es.cy, PAL["W"])
        # hazards -> player
        if p.state in ("normal", "climb", "hurt") and not p.invuln:
            hb = p.hurtbox()
            for e in self.enemies:
                if e.dead or not e.contact or not getattr(e, "contact_active", True):
                    continue
                if e.hitbox().colliderect(hb):
                    p.hurt(self, e.cx)
                    break
            else:
                for es in self.enemy_shots:
                    if es.harmful and not es.dead and es.rect.colliderect(hb):
                        p.hurt(self, es.rect.centerx)
                        if getattr(es, "destructible", False) or getattr(es, "kind", "") == "hellfire":
                            es.dead = True
                        break
        # pickups
        if p.state != "dead":
            pr = p.rect
            for it in self.items:
                if not it.dead and it.rect.colliderect(pr):
                    it.dead = True
                    self._collect(it)

    def _collect(self, it):
        p = self.player
        k = it.kind
        if k.startswith("weapon:"):
            p.weapon = k[7:]
            self.audio.play("weapon")
            self.popups.append(Popup(p.cx, p.y - 10, WEAPONS[p.weapon]["name"], PAL["Y"]))
        elif k == "armor":
            if p.armor:
                self.add_score(1000, p.cx, p.y - 10)
            else:
                p.armor = True
                self.popups.append(Popup(p.cx, p.y - 10, "ARMOUR", PAL["C"]))
            self.audio.play("pickup")
        else:
            self.add_score(ITEM_SCORE[k], it.cx, it.y)
            self.audio.play("treasure")

    def _camera(self):
        p = self.player
        maxc = self.L.w * TILE - SCREEN_W
        if self.locked:
            target = self.arena_l
        else:
            target = p.cx - 130 - p.facing * 10
            target = min(target, self.arena_l)
        target = max(0, min(maxc, target))
        self.cam_x += (target - self.cam_x) * 0.12
        if abs(target - self.cam_x) < 0.5:
            self.cam_x = target

    def _weather(self):
        if self.L.theme == "grave":
            self.next_flash -= 1
            if self.next_flash <= 0:
                self.lightning = 8
                self.thunder_at = self.frame + 25
                self.next_flash = rng.randrange(400, 900)
            if self.lightning:
                self.lightning -= 1
            if self.frame == self.thunder_at:
                self.audio.play("thunder")
            if self.frame % 2 == 0:
                # drizzle
                x = self.cam_x + rng.uniform(0, SCREEN_W + 60)
                self.particles.append(Particle(x, -4, -1.2, 4.5, (110, 110, 160), 45, 0))
        elif self.L.theme == "forest":
            if self.frame % 20 == 0:
                x = self.cam_x + rng.uniform(0, SCREEN_W)
                self.particles.append(Particle(x, rng.uniform(40, 150), rng.uniform(-0.3, 0.3),
                                               rng.uniform(-0.3, 0.1), (200, 255, 120), 120, 0))
        else:
            if self.frame % 30 == 0:
                x = self.cam_x + rng.uniform(0, SCREEN_W)
                self.particles.append(Particle(x, 18, 0, 0.4, (120, 100, 90), 300, 0.0))

    # ------------------------------------------------------------- draw
    def draw(self, surf):
        sx = sy = 0
        if self.shake_t:
            sx, sy = rng.randint(-2, 2), rng.randint(-2, 2)
        cam = int(self.cam_x) - sx
        ox, oy = -cam, VIEW_Y + sy
        play = pygame.Rect(0, VIEW_Y, SCREEN_W, SCREEN_H - VIEW_Y)
        surf.set_clip(play)
        for layer, f in self.bg:
            off = -int(cam * f) % SCREEN_W
            surf.blit(layer, (off - SCREEN_W, oy))
            surf.blit(layer, (off, oy))
        if self.lightning and self.lightning % 3 != 1:
            flash = pygame.Surface((SCREEN_W, SCREEN_H), pygame.SRCALPHA)
            flash.fill((220, 220, 255, 110))
            surf.blit(flash, (0, 0))
        self._draw_tiles(surf, cam, oy)
        spr = self.spr
        for group in (self.flags, self.movers, self.items):
            for o in group:
                o.draw(surf, ox, oy, spr)
        for e in self.enemies:
            if not e.is_boss:
                e.draw(surf, ox, oy, spr)
        if self.boss:
            self.boss.draw(surf, ox, oy, spr)
        self.player.draw(surf, ox, oy, spr)
        for group in (self.shots, self.enemy_shots, self.fx, self.particles):
            for o in group:
                o.draw(surf, ox, oy, spr)
        for pp in self.popups:
            self.font.draw(surf, pp.text, int(pp.x) + ox, int(pp.y) + oy, pp.color, center=True)
        surf.set_clip(None)
        self._draw_hud(surf)
        if self.paused:
            self._center_box(surf, ["PAUSED", "", "START - RESUME", "ESC/BACK - QUIT"])
        if self.clear_t > 60:
            self._center_box(surf, [self.L.name + " CLEAR!", "", "TIME BONUS  %6d" % self.bonus])

    def _draw_tiles(self, surf, cam, oy):
        imgs = self.tile_imgs
        c0 = max(0, cam // TILE)
        c1 = min(self.L.w - 1, c0 + SCREEN_W // TILE + 1)
        bog_off = (self.frame // 10) % 2
        tiles = self.L.tiles
        for r in range(ROWS):
            row = tiles[r]
            above = tiles[r - 1] if r else None
            y = r * TILE + oy
            for c in range(c0, c1 + 1):
                t = row[c]
                if t == EMPTY:
                    continue
                if t in (DIRT, STONE):
                    var = "top" if (above is None or above[c] not in (DIRT, STONE, GRAVE)) else "in"
                elif t == BOG:
                    var = "top" if (above is None or above[c] != BOG) else "in"
                else:
                    var = "top"
                img = imgs[(t, var)]
                x = c * TILE - cam
                if t == BOG and var == "top":
                    surf.blit(img, (x, y + bog_off))
                    surf.blit(imgs[(t, "in")], (x, y + TILE - 1 + bog_off), (0, 0, TILE, 1))
                else:
                    surf.blit(img, (x, y))

    def _draw_hud(self, surf):
        s = self.game.session
        f = self.font
        surf.fill((0, 0, 0), (0, 0, SCREEN_W, HUD_H))
        f.draw(surf, "1UP", 2, 0, PAL["R"], shadow=False)
        f.draw(surf, "%07d" % s.score, 22, 0, PAL["W"], shadow=False)
        f.draw(surf, "HI", 72, 0, PAL["R"], shadow=False)
        f.draw(surf, "%07d" % max(s.score, self.game.scores.top()), 86, 0, PAL["W"], shadow=False)
        secs = max(0, self.time_left) // 60
        tcol = PAL["R"] if secs <= 20 and (self.frame // 15) % 2 else PAL["Y"]
        f.draw(surf, "TIME %d:%02d" % (secs // 60, secs % 60), 138, 0, tcol, shadow=False)
        f.draw(surf, "#X%d" % max(0, s.lives - 1), 202, 0, PAL["R"], shadow=False)
        icon = self.spr.get(self.player.weapon)
        if icon.get_height() > 8:
            icon = pygame.transform.scale(icon, (int(icon.get_width() * 7 / icon.get_height()), 7))
        surf.blit(icon, (232, (HUD_H - icon.get_height()) // 2))
        f.draw(surf, "ARM" if self.player.armor else "---", 254, 0, PAL["C"] if self.player.armor else PAL["g"], shadow=False)
        if self.loop:
            f.draw(surf, "L%d" % (self.loop + 1), 300, 0, PAL["P"], shadow=False)
        if self.boss and self.boss.state != "intro":
            b = self.boss
            y = SCREEN_H - 12
            f.draw(surf, b.name, 6, y - 1, PAL["W"])
            bx = 6 + f.width(b.name) + 6
            w = SCREEN_W - bx - 8
            pygame.draw.rect(surf, PAL["K"], (bx - 1, y - 1, w + 2, 8))
            pygame.draw.rect(surf, PAL["r"], (bx, y, w, 6))
            pygame.draw.rect(surf, PAL["R"], (bx, y, int(w * b.hp_frac), 6))
            pygame.draw.line(surf, PAL["O"], (bx, y), (bx + int(w * b.hp_frac) - 1, y))

    def _center_box(self, surf, lines):
        f = self.font
        w = max(f.width(l) for l in lines) + 16
        h = len(lines) * 10 + 10
        r = pygame.Rect((SCREEN_W - w) // 2, (SCREEN_H - h) // 2, w, h)
        pygame.draw.rect(surf, PAL["K"], r)
        pygame.draw.rect(surf, PAL["R"], r, 1)
        for i, l in enumerate(lines):
            f.draw(surf, l, SCREEN_W // 2, r.y + 6 + i * 10, PAL["Y"] if i == 0 else PAL["W"], center=True)
