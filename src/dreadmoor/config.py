"""Global constants. Everything runs at Atari ST low-res: 320x200."""

SCREEN_W, SCREEN_H = 320, 200
HUD_H = 8                      # black status strip at the top
TILE = 16
ROWS = 12                      # 12 * 16 = 192 = playfield height
VIEW_Y = HUD_H                 # playfield is drawn this far down
FPS = 60
WINDOW_SCALE = 4

# ---- physics (pixels / frame) ----
GRAVITY = 0.22
MAX_FALL = 5.0
JUMP_V = -4.4                  # ~44px high, ~48px long at walking speed
WALK = 1.2
CLIMB = 1.0
THROW_FREEZE = 8               # frames you stand still after a ground throw

# ---- rules ----
START_LIVES = 3
LEVEL_TIME = 180               # seconds
FIRST_EXTRA = 20000
EXTRA_EVERY = 50000
INVULN_FRAMES = 120

# Atari-ST-ish 9-bit palette (each channel one of 8 levels)
def _c(r, g, b):
    lv = (0, 36, 73, 109, 146, 182, 219, 255)
    return (lv[r], lv[g], lv[b])

PAL = {
    "K": _c(0, 0, 0),        # outline black
    "W": _c(7, 7, 7),        # white
    "G": _c(5, 5, 5),        # light grey / steel
    "g": _c(3, 3, 4),        # dark steel
    "R": _c(7, 1, 1),        # red
    "r": _c(4, 0, 0),        # dark red
    "O": _c(7, 4, 0),        # orange
    "Y": _c(7, 6, 2),        # yellow / gold
    "N": _c(4, 2, 1),        # brown leather
    "n": _c(2, 1, 0),        # dark brown
    "E": _c(2, 5, 1),        # green
    "e": _c(0, 3, 1),        # dark green
    "P": _c(5, 2, 5),        # purple / pink
    "p": _c(3, 1, 3),        # dark purple
    "v": _c(2, 1, 3),        # deep robe violet
    "S": _c(7, 5, 4),        # skin
    "Z": _c(4, 5, 3),        # zombie flesh
    "z": _c(2, 3, 2),        # zombie shade
    "C": _c(5, 6, 6),        # ghost pale
    "B": _c(2, 3, 6),        # blue
    "b": _c(1, 1, 3),        # night blue
    "T": _c(5, 4, 2),        # tan cloth
    "t": _c(3, 2, 1),        # dark tan
    "L": _c(6, 5, 4),        # light cloth
}

TITLE = "DREADMOOR"
