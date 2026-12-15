"""Level layouts, built with a small builder so heights and gaps stay within
jump range (max climb: 2 tiles, comfortable gap: 2 tiles, nasty gap: 3)."""

from .assets import EMPTY, DIRT, STONE, PLAT, LADDER, SPIKE, BOG, GRAVE
from .config import ROWS


class Level:
    def __init__(self, width, name, subtitle, theme, music, boss, ground_tile=DIRT):
        self.w = width
        self.h = ROWS
        self.name = name
        self.subtitle = subtitle
        self.theme = theme
        self.music = music
        self.boss = boss
        self.gt = ground_tile
        self.tiles = [[EMPTY] * width for _ in range(ROWS)]
        self.spawns = []          # (kind, px, py, extra)
        self.zombie_zones = []    # (x0_px, x1_px)
        self.checkpoint_x = 0
        self.start_x = 3 * 16
        self.arena_x = 0          # tile x where boss arena starts (20 tiles wide)

    # ---- builder ------------------------------------------------------
    def ground(self, x0, x1, top, tile=None):
        tile = self.gt if tile is None else tile
        for x in range(x0, x1 + 1):
            for y in range(top, ROWS):
                self.tiles[y][x] = tile

    def block(self, x0, x1, y0, y1, tile=None):
        tile = self.gt if tile is None else tile
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                self.tiles[y][x] = tile

    def clear(self, x0, x1, y0=0, y1=ROWS - 1):
        self.block(x0, x1, y0, y1, EMPTY)

    def bog(self, x0, x1, top=10):
        self.clear(x0, x1)
        self.block(x0, x1, top, ROWS - 1, BOG)

    def spikes(self, x0, x1, row):
        self.block(x0, x1, row, row, SPIKE)

    def plat(self, x, row, length):
        for i in range(length):
            if self.tiles[row][x + i] != LADDER:
                self.tiles[row][x + i] = PLAT

    def ladder(self, x, top, bottom):
        for y in range(top, bottom + 1):
            self.tiles[y][x] = LADDER

    def grave(self, x, row, h=1):
        for i in range(h):
            self.tiles[row - i][x] = GRAVE

    def ent(self, kind, tx, row, **extra):
        self.spawns.append((kind, tx * 16, row * 16, extra))

    def arena(self, x):
        """Boss arena: the last 20 tiles, flat floor, wall on the far side."""
        assert self.w == x + 20
        self.arena_x = x
        self.ground(x, self.w - 1, 9)
        self.block(self.w - 1, self.w - 1, 0, 8, STONE)

    def ceiling(self, x0, x1, bottom=1, tile=STONE):
        self.block(x0, x1, 0, bottom, tile)


# ------------------------------------------------------------------ level 1

def burial_grounds():
    L = Level(200, "STAGE 1", "THE BURIAL GROUNDS", "grave", "stage1", "warden")
    L.ground(0, 24, 9)
    L.grave(8, 8); L.grave(14, 8); L.grave(20, 8, 2)
    L.ent("crow", 14, 7)
    L.zombie_zones.append((6 * 16, 60 * 16))
    # first pit
    L.ground(27, 40, 9)
    L.ent("plant", 33, 8)
    L.grave(37, 8)
    # hill
    L.ground(41, 48, 7)
    L.ent("crow", 45, 6)
    L.ground(49, 55, 9)
    L.ladder(51, 5, 8)
    L.plat(51, 5, 10)
    L.ent("chest", 57, 4)
    L.ground(58, 80, 9)
    L.grave(62, 8); L.grave(66, 8, 2); L.grave(70, 8)
    L.ent("crow", 66, 6)
    L.ent("plant", 75, 8)
    L.ent("zombie", 72, 8)
    # checkpoint
    L.ground(81, 89, 9)
    L.checkpoint_x = 84 * 16
    L.ent("flag", 84, 8)
    L.ground(92, 99, 9)
    L.ent("chest", 96, 8)
    L.grave(98, 8)
    # broken causeway of pits
    L.ground(100, 104, 9)
    L.ground(107, 108, 8)
    L.ent("crow", 108, 7)
    L.ground(111, 113, 9)
    L.ground(116, 140, 9)
    L.zombie_zones.append((116 * 16, 175 * 16))
    L.ent("plant", 125, 8)
    L.ground(130, 134, 7)
    L.grave(132, 6)
    L.ent("crow", 132, 5)
    L.ent("plant", 138, 8)
    L.ground(141, 160, 9)
    L.ladder(143, 6, 8)
    L.plat(143, 6, 8)
    L.ent("chest", 149, 5)
    L.grave(146, 8); L.grave(152, 8, 2); L.grave(157, 8)
    L.ent("crow", 152, 6)
    L.ground(163, 179, 9)
    L.ent("plant", 170, 8)
    L.ent("crow", 175, 8)
    L.grave(167, 8)
    # arena
    L.arena(180)
    return L


# ------------------------------------------------------------------ level 2

def rotwood():
    L = Level(209, "STAGE 2", "THE ROTWOOD MIRE", "forest", "stage2", "maw")
    L.ground(0, 18, 9)
    L.ent("plant", 12, 8)
    L.ent("crow", 16, 8)
    L.bog(19, 20)
    L.ground(21, 30, 9)
    L.ent("plant", 27, 8)
    # wide bog with a drifting log
    L.bog(31, 38)
    L.ent("mover", 32, 8, x0=32 * 16, x1=36 * 16, speed=0.6)
    L.ground(39, 50, 9)
    L.ground(44, 47, 7)
    L.ent("plant", 46, 6)
    L.ent("crow", 50, 8)
    L.bog(51, 52)
    L.ground(53, 62, 8)
    L.plat(55, 6, 5)
    L.ent("chest", 57, 5)
    L.ent("crow", 61, 7)
    L.bog(63, 69)
    L.plat(65, 7, 2)
    L.ent("crow", 66, 5)
    L.ground(70, 82, 9)
    L.zombie_zones.append((70 * 16, 100 * 16))
    L.ent("plant", 80, 8)
    # checkpoint
    L.checkpoint_x = 86 * 16
    L.ground(83, 92, 9)
    L.ent("flag", 86, 8)
    L.bog(93, 101)
    L.ent("mover", 93, 8, x0=93 * 16, x1=98 * 16, speed=0.8)
    L.ground(102, 108, 9)
    L.ent("crow", 106, 8)
    L.ent("plant", 108, 8)
    L.bog(109, 110)
    L.ground(111, 114, 7)
    L.bog(115, 116)
    L.ground(117, 120, 8)
    L.ent("crow", 120, 7)
    L.bog(121, 122)
    L.ground(123, 140, 9)
    L.zombie_zones.append((123 * 16, 140 * 16))
    L.ladder(128, 5, 8)
    L.plat(128, 5, 9)
    L.ent("chest", 135, 4)
    L.ent("plant", 132, 8)
    L.ent("plant", 138, 8)
    L.bog(141, 150)
    L.ent("mover", 141, 7, x0=141 * 16, x1=144 * 16, speed=0.7)
    L.ent("mover", 146, 8, x0=145 * 16, x1=148 * 16, speed=0.9)
    L.ent("crow", 150, 5)
    L.ground(151, 170, 9)
    L.ent("plant", 156, 8)
    L.ent("plant", 163, 8)
    L.ent("crow", 168, 8)
    L.bog(171, 172)
    L.ground(173, 187, 9)
    L.ent("plant", 180, 8)
    L.ent("chest", 184, 8)
    # arena
    L.bog(188, 188)
    L.arena(189)
    return L


# ------------------------------------------------------------------ level 3

def chapel():
    L = Level(209, "STAGE 3", "CHAPEL OF THE PALE ABBOT", "chapel", "stage3", "abbot",
              ground_tile=STONE)
    L.ceiling(0, 208, 0)
    L.ground(0, 20, 9)
    L.ent("bat", 10, 1)
    L.ent("bat", 17, 1)
    L.zombie_zones.append((8 * 16, 40 * 16))
    L.ground(21, 24, 9)
    L.clear(21, 24, 9, 11)
    L.spikes(21, 24, 11)
    L.plat(22, 8, 2)
    L.ground(25, 40, 9)
    L.ent("chest", 30, 8)
    L.ent("bat", 34, 1)
    # tower: climb up, cross above spikes
    L.ground(41, 44, 7)
    L.ladder(43, 3, 6)
    L.plat(44, 3, 10)
    L.clear(45, 53, 7, 11)
    L.ground(45, 53, 11)
    L.spikes(45, 53, 10)
    L.ent("bat", 48, 1)
    L.ground(54, 60, 7)
    L.ent("plant", 58, 6)
    L.ground(61, 74, 9)
    L.ent("bat", 66, 1)
    L.ent("bat", 72, 1)
    # checkpoint
    L.checkpoint_x = 78 * 16
    L.ground(75, 85, 9)
    L.ent("flag", 78, 8)
    L.zombie_zones.append((80 * 16, 130 * 16))
    L.clear(86, 88, 9, 11)
    L.spikes(86, 88, 11)
    L.ground(89, 100, 9)
    L.ent("chest", 95, 8)
    L.ent("bat", 92, 1)
    L.ent("bat", 99, 1)
    # crumbling nave: stepping stones over spikes
    L.clear(101, 118, 9, 11)
    L.spikes(101, 118, 11)
    L.block(103, 104, 8, 8)
    L.block(107, 108, 7, 7)
    L.block(111, 112, 8, 8)
    L.ent("bat", 110, 1)
    L.block(115, 116, 7, 7)
    L.ground(119, 135, 9)
    L.ent("plant", 125, 8)
    L.ladder(128, 4, 8)
    L.plat(128, 4, 8)
    L.ent("chest", 134, 3)
    L.ent("bat", 131, 1)
    L.ground(136, 160, 9)
    L.zombie_zones.append((136 * 16, 185 * 16))
    L.ent("bat", 142, 1); L.ent("bat", 150, 1); L.ent("bat", 158, 1)
    L.clear(161, 162, 9, 11)
    L.spikes(161, 162, 11)
    L.ground(163, 187, 9)
    L.ent("plant", 170, 8)
    L.ent("plant", 178, 8)
    L.ent("chest", 183, 8)
    # arena
    L.ground(188, 188, 9)
    L.arena(189)
    return L


LEVELS = [burial_grounds, rotwood, chapel]
