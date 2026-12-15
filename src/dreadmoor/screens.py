"""Attract mode, stage intro, game over, initials entry, continue, ending."""

import math
import random

import pygame

from .assets import DIRT, GRAVE
from .config import SCREEN_W, SCREEN_H, PAL, TITLE, TILE
from .entities import WEAPONS, WEAPON_ORDER
from .levels import LEVELS

ORDINALS = ["1ST", "2ND", "3RD", "4TH", "5TH", "6TH", "7TH", "8TH", "9TH", "10TH"]
RAINBOW = [PAL["R"], PAL["O"], PAL["Y"], PAL["E"], PAL["C"], PAL["B"], PAL["P"]]


def make_logo(font):
    scale = 4
    w = font.width(TITLE, scale) + 6
    h = 7 * scale + 18
    s = pygame.Surface((w, h), pygame.SRCALPHA)
    for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1), (2, 2), (3, 3)):
        font.draw(s, TITLE, 2 + dx, 2 + dy, PAL["K"], shadow=False, scale=scale)
    font.draw(s, TITLE, 2, 2, PAL["R"], shadow=False, scale=scale)
    red = s.map_rgb(PAL["R"])
    px = pygame.PixelArray(s)
    for x in range(w):
        for y in range(2, 2 + scale):
            if px[x, y] == red:
                px[x, y] = PAL["O"]
        for y in range(2 + scale, 2 + scale * 2):
            if px[x, y] == red and (x + y) % 2 == 0:
                px[x, y] = PAL["O"]
    del px
    rng = random.Random(13)
    for x in range(w):
        bottom = None
        for y in range(h - 1, -1, -1):
            if s.get_at((x, y))[:3] == PAL["R"]:
                bottom = y
                break
        if bottom and bottom > h - 20 and rng.random() < 0.16:
            ln = rng.randrange(3, 14)
            pygame.draw.line(s, PAL["r"], (x, bottom), (x, bottom + ln))
            s.fill(PAL["R"], (x - 1 + (ln % 2), bottom + ln, 2, 2))
    return s


class Screen:
    def __init__(self, game):
        self.game = game
        self.t = 0

    def update(self, inp):
        self.t += 1

    def draw(self, surf):
        pass

    # shared attract-mode backdrop
    def backdrop(self, surf, speed=0.4, dim=True, sky_shift=0):
        layers = self.game.bg_for("grave")
        cam = self.t * speed
        for layer, f in layers:
            off = (-int(cam * f) + (sky_shift if f == 0 else 0)) % SCREEN_W
            surf.blit(layer, (off - SCREEN_W, 8))
            surf.blit(layer, (off, 8))
        surf.fill((0, 0, 0), (0, 0, SCREEN_W, 8))
        tiles = self.game.tiles_for("grave")
        off = -int(cam) % TILE
        for i in range(SCREEN_W // TILE + 2):
            surf.blit(tiles[(DIRT, "top")], (i * TILE + off - TILE, SCREEN_H - 16))
        if dim:
            shade = pygame.Surface((SCREEN_W, SCREEN_H), pygame.SRCALPHA)
            shade.fill((0, 0, 0, 120))
            surf.blit(shade, (0, 0))

    def text(self, surf, s, y, col=None, scale=1, x=None):
        f = self.game.font
        if x is None:
            f.draw(surf, s, SCREEN_W // 2, y, col or PAL["W"], scale=scale, center=True)
        else:
            f.draw(surf, s, x, y, col or PAL["W"], scale=scale)

    def start_pressed(self, inp):
        return inp.pressed("start") or inp.pressed("fire") or inp.pressed("jump")


# ----------------------------------------------------------------- attract

class Title(Screen):
    def __init__(self, game):
        super().__init__(game)
        game.audio.music("title")
        self.logo = game.logo

    def update(self, inp):
        super().update(inp)
        if self.start_pressed(inp) and self.t > 10:
            self.game.audio.play("coin")
            self.game.new_game()
        elif inp.pressed("back"):
            self.game.running = False
        elif self.t > 720:
            self.game.change(HiScoreScreen(self.game, attract=True))

    def draw(self, surf):
        self.backdrop(surf, 0.3, dim=False, sky_shift=60)
        spr = self.game.spr
        bob = int(math.sin(self.t * 0.04) * 2)
        surf.blit(self.logo, ((SCREEN_W - self.logo.get_width()) // 2, 22 + bob))
        self.text(surf, "A TALE OF STEEL AND BONE", 72, PAL["C"])
        if (self.t // 30) % 2 == 0:
            self.text(surf, "PRESS START", 112, PAL["Y"])
        pads = self.game.inp.pad_names()
        self.text(surf, ("PAD: " + pads[0][:30]) if pads else "KEYBOARD  -  PLUG IN A PAD ANY TIME", 130, PAL["g"])
        ground = SCREEN_H - 16
        # knight, a rising zombie, a crow on a grave
        surf.blit(spr.get("kstand"), (60, ground - 24))
        phase = self.t % 300
        rise = min(1.0, phase / 60)
        if phase < 240:
            img = spr.get("zombie", (self.t // 14) % 2 if rise >= 1 else 0, True)
            h = int(24 * rise)
            surf.blit(img, (226, ground - h), pygame.Rect(0, 0, 16, h))
        tiles = self.game.tiles_for("grave")
        surf.blit(tiles[(GRAVE, "top")], (270, ground - 16))
        surf.blit(spr.get("crow_perch", 0, True), (270, ground - 28))
        self.text(surf, "(C) 2026 GRAVESIDE SOFTWORKS", 146, PAL["G"])


class HiScoreScreen(Screen):
    def __init__(self, game, attract=False, highlight=None, then=None):
        super().__init__(game)
        self.attract = attract
        self.highlight = highlight
        self.then = then

    def update(self, inp):
        super().update(inp)
        if self.attract:
            if self.start_pressed(inp):
                self.game.audio.play("coin")
                self.game.new_game()
            elif inp.pressed("back"):
                self.game.to_title()
            elif self.t > 540:
                self.game.change(HowTo(self.game))
        else:
            if (self.start_pressed(inp) and self.t > 40) or self.t > 420:
                self.then()

    def draw(self, surf):
        self.backdrop(surf, 0.5)
        self.text(surf, "HALL OF THE FALLEN", 14, RAINBOW[(self.t // 6) % len(RAINBOW)], scale=2)
        self.text(surf, "RANK   SCORE   NAME  STAGE", 40, PAL["G"])
        for i, (name, score, stage) in enumerate(self.game.scores.table):
            y = 54 + i * 12
            col = RAINBOW[(i + self.t // 8) % len(RAINBOW)] if i < 3 else PAL["W"]
            if self.highlight == i:
                col = PAL["Y"] if (self.t // 8) % 2 else PAL["R"]
            line = "%-4s  %7d    %-3s   %s" % (ORDINALS[i], score, name, stage)
            self.text(surf, line, y, col)
        if self.attract and (self.t // 30) % 2 == 0:
            self.text(surf, "PRESS START", SCREEN_H - 12, PAL["Y"])


class HowTo(Screen):
    def update(self, inp):
        super().update(inp)
        if self.start_pressed(inp):
            self.game.audio.play("coin")
            self.game.new_game()
        elif inp.pressed("back"):
            self.game.to_title()
        elif self.t > 900:
            self.game.to_title()

    def draw(self, surf):
        surf.fill((0, 0, 0))
        spr = self.game.spr
        self.text(surf, "THE ARMOURY", 4, PAL["Y"], scale=2)
        y = 24
        for w in WEAPON_ORDER:
            d = WEAPONS[w]
            surf.blit(spr.get("icon_" + w), (4, y))
            self.text(surf, d["name"], y, PAL["W"], x=28)
            self.text(surf, "+ " + d["good"], y + 8, PAL["E"], x=28)
            self.text(surf, "- " + d["bad"], y + 16, PAL["R"], x=28)
            y += 27
        y += 2
        self.text(surf, "MOVE: ARROWS / D-PAD / STICK", y, PAL["C"])
        self.text(surf, "JUMP: Z / A     FIRE: X / B     START: ENTER", y + 9, PAL["C"])
        self.text(surf, "ONE HIT TAKES YOUR ARMOUR. TWO HITS, YOUR LIFE.", y + 20, PAL["O"])


# ------------------------------------------------------------------ stages

class StageIntro(Screen):
    def __init__(self, game):
        super().__init__(game)
        game.audio.music("start", loop=False)
        s = game.session
        self.level = LEVELS[s.stage]()

    def update(self, inp):
        super().update(inp)
        if self.t > 170 or (self.t > 50 and inp.pressed("start")):
            self.game.start_play()

    def draw(self, surf):
        surf.fill((0, 0, 0))
        s = self.game.session
        L = self.level
        self.text(surf, L.name, 34, PAL["R"], scale=2)
        self.text(surf, L.subtitle, 58, PAL["Y"])
        # route map
        names = ["GRAVES", "MIRE", "CHAPEL"]
        xs = [70, 160, 250]
        for i in range(len(xs) - 1):
            for x in range(xs[i], xs[i + 1], 6):
                surf.fill(PAL["N"], (x, 101, 3, 2))
        for i, x in enumerate(xs):
            col = PAL["R"] if i == s.stage else PAL["g"] if i > s.stage else PAL["n"]
            pygame.draw.circle(surf, PAL["K"], (x, 102), 7)
            pygame.draw.circle(surf, col, (x, 102), 6)
            self.text(surf, names[i], 114, PAL["W"] if i == s.stage else PAL["g"], x=x - len(names[i]) * 3)
        if (self.t // 10) % 2:
            surf.blit(self.game.spr.get("kstand"), (xs[s.stage] - 8, 74))
        self.text(surf, "KNIGHTS LEFT  %d" % s.lives, 140, PAL["W"])
        if s.checkpoint:
            self.text(surf, "FROM THE CHECKPOINT", 152, PAL["C"])
        if s.loop:
            self.text(surf, "CURSE LEVEL %d" % (s.loop + 1), 164, PAL["P"])
        if self.t > 60 and (self.t // 15) % 2 == 0:
            self.text(surf, "GET READY!", 182, PAL["Y"])


class Play(Screen):
    def __init__(self, game, world):
        super().__init__(game)
        self.world = world

    def update(self, inp):
        self.world.update(inp)

    def draw(self, surf):
        self.world.draw(surf)


# ---------------------------------------------------------------- game over

class GameOver(Screen):
    def __init__(self, game):
        super().__init__(game)
        game.audio.music("gameover", loop=False)

    def update(self, inp):
        super().update(inp)
        if self.t > 260 or (self.t > 90 and self.start_pressed(inp)):
            g = self.game
            if g.scores.qualifies(g.session.score):
                g.change(NameEntry(g))
            else:
                g.change(Continue(g))

    def draw(self, surf):
        surf.fill((0, 0, 0))
        r = min(1.0, self.t / 60)
        self.text(surf, "GAME OVER", int(60 * r) + 10, PAL["R"], scale=3)
        if self.t > 60:
            self.text(surf, "SCORE %07d" % self.game.session.score, 120, PAL["W"])
        if self.t > 60:
            surf.blit(self.game.spr.get("dead"), (152, 140))


class NameEntry(Screen):
    CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ.-! "

    def __init__(self, game):
        super().__init__(game)
        game.audio.music("hiscore")
        self.letters = [0, 0, 0]
        self.pos = 0
        self.hold = 0
        self.done = False

    def update(self, inp):
        super().update(inp)
        if self.done:
            return
        d = 0
        if inp.down("up") or inp.down("down"):
            self.hold += 1
            if self.hold == 1 or (self.hold > 18 and self.hold % 5 == 0):
                d = 1 if inp.down("up") else -1
        else:
            self.hold = 0
        if d:
            self.letters[self.pos] = (self.letters[self.pos] + d) % len(self.CHARS)
            self.game.audio.play("move")
        if inp.pressed("right") and self.pos < 2:
            self.pos += 1
            self.game.audio.play("move")
        if (inp.pressed("left") or inp.pressed("back")) and self.pos > 0:
            self.pos -= 1
            self.game.audio.play("move")
        if inp.pressed("fire") or inp.pressed("jump") or inp.pressed("start"):
            self.game.audio.play("select")
            if self.pos < 2 and not inp.pressed("start"):
                self.pos += 1
            else:
                self.finish()
        if self.t > 60 * 30:
            self.finish()

    def finish(self):
        self.done = True
        g = self.game
        name = "".join(self.CHARS[i] for i in self.letters).rstrip() or "???"
        idx = g.scores.insert(name.ljust(3), g.session.score, g.session.stage_label())
        g.change(HiScoreScreen(g, highlight=idx, then=lambda: g.change(Continue(g))))

    def draw(self, surf):
        surf.fill((0, 0, 0))
        self.text(surf, "A WORTHY KNIGHT!", 20, RAINBOW[(self.t // 5) % len(RAINBOW)], scale=2)
        self.text(surf, "SCORE %07d" % self.game.session.score, 48, PAL["W"])
        self.text(surf, "ENTER YOUR INITIALS", 66, PAL["C"])
        for i, li in enumerate(self.letters):
            x = SCREEN_W // 2 - 42 + i * 30
            ch = self.CHARS[li]
            col = PAL["Y"] if i == self.pos else PAL["W"]
            self.game.font.draw(surf, ch if ch != " " else "_", x, 90, col, scale=3)
            if i == self.pos and (self.t // 8) % 2:
                surf.fill(PAL["R"], (x - 1, 115, 17, 2))
        self.text(surf, "UP/DOWN: LETTER   FIRE: NEXT   START: DONE", 140, PAL["g"])
        secs = max(0, 30 - self.t // 60)
        self.text(surf, "TIME %02d" % secs, 160, PAL["O"])


class Continue(Screen):
    def __init__(self, game):
        super().__init__(game)
        self.count = 9
        game.audio.stop_music()

    def update(self, inp):
        super().update(inp)
        if self.t % 60 == 0:
            self.count -= 1
            if self.count < 0:
                self.game.change(HiScoreScreen(self.game, attract=True))
                self.game.audio.music("title")
                return
            self.game.audio.play("beep")
        if self.t > 20 and (inp.pressed("start") or inp.pressed("fire") or inp.pressed("jump")):
            self.game.audio.play("coin")
            self.game.continue_game()

    def draw(self, surf):
        surf.fill((0, 0, 0))
        self.text(surf, "CONTINUE?", 50, PAL["Y"], scale=2)
        self.text(surf, str(max(0, self.count)), 82, PAL["R"], scale=5)
        self.text(surf, "PRESS START", 132, PAL["W"] if (self.t // 20) % 2 else PAL["g"])
        self.text(surf, "SCORE RESETS - THE STAGE DOES NOT", 150, PAL["g"])


class Ending(Screen):
    LINES = [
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
    ]

    def __init__(self, game):
        super().__init__(game)
        game.audio.music("victory", loop=False)

    def update(self, inp):
        super().update(inp)
        if (self.t > 30 * len(self.LINES) + 60 and self.start_pressed(inp)) or self.t > 1200:
            self.game.next_loop()

    def draw(self, surf):
        self.backdrop(surf, 0.2)
        self.text(surf, "VICTORY", 10, PAL["Y"], scale=2)
        for i, l in enumerate(self.LINES):
            if self.t > i * 30:
                self.text(surf, l, 40 + i * 11, PAL["W"] if i < 4 else PAL["C"])
        if self.t > 30 * len(self.LINES):
            self.text(surf, "LOOP BONUS 10000", 160, PAL["Y"])
            if (self.t // 20) % 2:
                self.text(surf, "PRESS START", 176, PAL["W"])
