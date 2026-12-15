"""Targeted mechanic checks (ladders, movers, pits, name entry). Headless."""
import os
os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
os.environ.setdefault("SDL_AUDIODRIVER", "dummy")
from dreadmoor import Game, screens  # noqa: E402
from dreadmoor.controls import ACTIONS  # noqa: E402

g = Game()
held = set()


def upd():
    g.inp.prev = dict(g.inp.held)
    g.inp.held = {a: a in held for a in ACTIONS}


g.inp.update = upd


def frames(n, keys=()):
    global held
    held = set(keys)
    for _ in range(n):
        g.step()


def stage(i):
    g.new_game()
    g.session.stage = i
    g.start_play()
    w = g.state.world
    w.enemies.clear()
    w.spawned = [True] * len(w.spawned)
    w.zombie_t = 10 ** 9
    return w


def place(w, tx, bottom):
    p = w.player
    p.x = tx * 16 + 3
    p.y = bottom - p.h
    p.vy = 0
    frames(5)


# ladder up onto stage-1 platform (ladder col 51, top row 5)
w = stage(0)
place(w, 51, 144)
frames(120, ["up"])
p = w.player
print("ladder up:", p.state, "bottom", p.bottom, "(want normal, 80)")
assert p.state == "normal" and abs(p.bottom - 80) < 1
frames(30, ["right"])
print("walk on platform bottom", p.bottom)
assert abs(p.bottom - 80) < 1
# back down the ladder
p.x = 51 * 16 + 3
frames(5)
frames(140, ["down"])
print("ladder down:", p.state, "bottom", p.bottom, "(want normal, 144)")
assert p.state == "normal" and abs(p.bottom - 144) < 1

# pit death
place(w, 24, 144)
frames(120, ["right"])
print("walk into pit ->", p.state)
assert p.state == "dead"

# mover on stage 2
w = stage(1)
m = w.movers[0]
p = w.player
place(w, 30, 144)
for _ in range(600):
    # wait until log is at its left end, then jump right
    if m.x <= m.x0 + 1 and m.dir == 1:
        break
    frames(1)
frames(1, ["right", "jump"])
frames(50, ["right"])
frames(30)
print("on mover:", p.mover is m, "state", p.state, "bottom", p.bottom, "log y", m.y)
assert p.mover is m and p.state == "normal"
x0 = p.x
frames(30)
print("carried by log dx", round(p.x - x0, 1))
assert abs(p.x - x0) > 5

# hurt -> armour lost -> second hit kills
w = stage(0)
p = w.player
frames(5)
p.hurt(w, p.cx + 5)
assert not p.armor and p.state == "hurt"
frames(130)
p.hurt(w, p.cx + 5)
print("second hit ->", p.state)
assert p.state == "dead"

# every weapon fires and respects its on-screen limit
w = stage(0)
p = w.player
from dreadmoor.entities import WEAPONS  # noqa: E402
for wp, d in WEAPONS.items():
    w.shots.clear()
    p.weapon = wp
    p.cool = 0
    place(w, 27, 144)  # 10 clear tiles before the next gravestone
    p.facing = 1
    n = 0
    for _ in range(12):
        frames(1, ["fire"])
        frames(3)
        n = max(n, len([s for s in w.shots if s.weapon == wp]))
    print("weapon", wp, "in flight", n, "max", d["max"])
    assert n == d["max"], (wp, n)

# name entry
g.session.score = 999999
g.change(screens.NameEntry(g))
for k in ["up", None, "fire", "up", None, "up", None, "fire", "down", None, "down", None, "start"]:
    frames(1, [k] if k else [])
frames(3)
print("hiscore top:", g.scores.table[0])
assert g.scores.table[0][1] == 999999 and g.scores.table[0][0] == "BC!"
print("ALL MECHANICS OK")
