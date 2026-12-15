"""Headless smoke test: drives the game with scripted input and saves screenshots.

    SDL_VIDEODRIVER=dummy SDL_AUDIODRIVER=dummy uv run python tools/autoplay.py OUTDIR
"""

import os
import random
import sys

os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
os.environ.setdefault("SDL_AUDIODRIVER", "dummy")

import pygame  # noqa: E402

from dreadmoor import Game  # noqa: E402
from dreadmoor import screens  # noqa: E402
from dreadmoor.controls import ACTIONS  # noqa: E402

out = sys.argv[1] if len(sys.argv) > 1 else "shots"
os.makedirs(out, exist_ok=True)


class Script:
    def __init__(self):
        self.held = set()


def install(game, script):
    inp = game.inp

    def update():
        inp.prev = dict(inp.held)
        inp.held = {a: (a in script.held) for a in ACTIONS}
    inp.update = update


def snap(game, name):
    pygame.image.save(game.screen, os.path.join(out, name + ".png"))


def run(game, n, script, policy=None):
    for _ in range(n):
        if policy:
            script.held = policy(game)
        game.step()


def main():
    g = Game()
    sc = Script()
    install(g, sc)
    rnd = random.Random(1)
    run(g, 60, sc)
    snap(g, "01_title")
    # attract pages
    g.change(screens.HiScoreScreen(g, attract=True)); run(g, 30, sc); snap(g, "02_scores")
    g.change(screens.HowTo(g)); run(g, 30, sc); snap(g, "03_howto")
    g.to_title(); run(g, 20, sc)
    sc.held = {"start"}; run(g, 1, sc); sc.held = set()
    run(g, 40, sc); snap(g, "04_intro")
    run(g, 150, sc)
    assert isinstance(g.state, screens.Play), type(g.state)
    snap(g, "05_play_start")

    # bot: walk right, jump periodically, fire constantly; invulnerable to see far
    frame = [0]

    def bot(game):
        frame[0] += 1
        w = game.state.world if isinstance(game.state, screens.Play) else None
        h = {"right"}
        if frame[0] % 4 == 0:
            h.add("fire")
        if w:
            p = w.player
            p.invuln = 7
            p.armor = True
            # jump when a gap or wall is ahead
            tx = int((p.cx + 12) // 16)
            ty = int((p.bottom + 2) // 16)
            if w.tile(tx, ty) not in (1, 2, 7, 3) or w.tile(tx, ty - 1) in (1, 2, 7):
                h.add("jump")
            if frame[0] % 90 == 0:
                h.add("jump")
        return h

    for stage in range(3):
        for i in range(12):
            run(g, 200, sc, bot)
            st = g.state
            if isinstance(st, screens.Play):
                w = st.world
                snap(g, "s%d_%02d" % (stage + 1, i))
                print("stage", stage + 1, "x", int(w.player.x), "state", w.player.state,
                      "enemies", len(w.enemies), "lives", g.session.lives, "score", g.session.score)
                if w.boss_started:
                    break
            else:
                print("state", type(st).__name__)
        # warp to arena and kill the boss
        st = g.state
        if isinstance(st, screens.Play):
            w = st.world
            w.player.x = w.arena_l + 60
            w.player.y = 100
            run(g, 260, sc, lambda game: {"fire"})
            snap(g, "s%d_boss" % (stage + 1))
            if w.boss:
                print("boss", w.boss.name, "hp", w.boss.hp, "state", w.boss.state)
                w.boss.hp = 1
                w.boss.flash = 0
                for _ in range(400):
                    if w.boss.hittable:
                        w.boss.take_hit(w, 5)
                        break
                    run(g, 1, sc, lambda game: set())
            run(g, 200, sc)
            snap(g, "s%d_bossdead" % (stage + 1))
            run(g, 700, sc)
            print("after clear:", type(g.state).__name__, g.session.stage)
            run(g, 200, sc)
            if isinstance(g.state, screens.Ending):
                snap(g, "ending")
                break
    # game over path
    g.session.lives = 1
    g.session.stage = 0
    g.session.checkpoint = False
    g.start_play()
    w = g.state.world
    w.player.armor = False
    w.player.die(w)
    run(g, 200, sc)
    print("after death:", type(g.state).__name__)
    run(g, 300, sc)
    print("then:", type(g.state).__name__)
    snap(g, "gameover_next")
    if isinstance(g.state, screens.NameEntry):
        for k in ("down", None, "fire", "down", None, "down", None, "fire", "start"):
            sc.held = {k} if k else set()
            run(g, 1, sc)
        sc.held = set()
        run(g, 10, sc)
        snap(g, "hiscore_entered")
        print("table top:", g.scores.table[:3])
    print("OK")


main()
