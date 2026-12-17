"""Bake the game's art and data for the web port (web/).

Everything pixel-exact comes from the Python sources, so the two versions
never drift apart: sprites (packed into one atlas), tiles, parallax
backdrops, the logo, the font, levels, weapons, palette and music scores.

    uv run python tools/export_web.py
"""

import json
import os
import sys

os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
os.environ.setdefault("SDL_AUDIODRIVER", "dummy")

import pygame  # noqa: E402

from dreadmoor import assets, audio, config, levels  # noqa: E402
from dreadmoor.entities import WEAPONS, WEAPON_ORDER  # noqa: E402

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "web")
PUBLIC = os.path.join(ROOT, "public", "assets")
GEN = os.path.join(ROOT, "src", "generated")


def pack(images):
    """Shelf-pack named surfaces into one atlas. Returns (surface, {name: [x,y,w,h]})."""
    order = sorted(images.items(), key=lambda kv: -kv[1].get_height())
    width = 512
    x = y = shelf = 0
    pos = {}
    for name, s in order:
        w, h = s.get_size()
        if x + w > width:
            x, y = 0, y + shelf + 1
            shelf = 0
        pos[name] = (x, y)
        x += w + 1
        shelf = max(shelf, h)
    height = y + shelf
    atlas = pygame.Surface((width, height), pygame.SRCALPHA)
    atlas.fill((0, 0, 0, 0))
    rects = {}
    for name, s in images.items():
        px, py = pos[name]
        atlas.blit(s, (px, py))
        rects[name] = [px, py, s.get_width(), s.get_height()]
    return atlas, rects


def main():
    pygame.init()
    pygame.display.set_mode((1, 1))
    os.makedirs(PUBLIC, exist_ok=True)
    os.makedirs(GEN, exist_ok=True)

    images = {}
    sprites = {}
    spr = assets.Sprites()
    for name, frames in spr.frames.items():
        keys = []
        for i, s in enumerate(frames):
            key = f"{name}#{i}"
            images[key] = s
            keys.append(key)
        sprites[name] = keys

    tiles = {}
    for theme in assets.THEMES:
        t = assets.build_tiles(theme)
        out = {}
        for (tid, var), s in t.items():
            key = f"tile:{theme}:{tid}:{var}"
            images[key] = s
            out[f"{tid}:{var}"] = key
        tiles[theme] = out

    font = assets.Font()
    logo = __import__("dreadmoor.screens", fromlist=["make_logo"]).make_logo(font)
    images["logo"] = logo

    atlas, rects = pack(images)
    pygame.image.save(atlas, os.path.join(PUBLIC, "atlas.png"))

    backgrounds = {}
    for theme in assets.THEMES:
        layers = []
        for i, (surf, f) in enumerate(assets.build_background(theme)):
            fname = f"bg-{theme}-{i}.png"
            pygame.image.save(surf, os.path.join(PUBLIC, fname))
            layers.append({"src": "assets/" + fname, "factor": f})
        backgrounds[theme] = layers

    icon = pygame.transform.scale(assets.make_app_icon(), (128, 128))
    pygame.image.save(icon, os.path.join(ROOT, "public", "icon-128.png"))
    pygame.image.save(pygame.transform.scale(assets.make_app_icon(), (512, 512)),
                      os.path.join(ROOT, "public", "icon-512.png"))
    pygame.image.save(assets.make_app_icon(), os.path.join(ROOT, "public", "favicon.png"))

    lv = []
    for make in levels.LEVELS:
        L = make()
        lv.append(dict(
            w=L.w, name=L.name, subtitle=L.subtitle, theme=L.theme, music=L.music,
            boss=L.boss, tiles=["".join(str(t) for t in row) for row in L.tiles],
            spawns=[[k, px, py, ex] for k, px, py, ex in L.spawns],
            zombie_zones=[list(z) for z in L.zombie_zones],
            checkpoint_x=L.checkpoint_x, start_x=L.start_x, arena_x=L.arena_x,
        ))

    data = dict(
        pal={k: list(v) for k, v in config.PAL.items()},
        font=assets._FONT,
        weapons=WEAPONS,
        weapon_order=WEAPON_ORDER,
        levels=lv,
        tracks=audio.TRACKS,
        sprites=sprites,
        rects=rects,
        tiles=tiles,
        backgrounds=backgrounds,
    )
    with open(os.path.join(GEN, "gamedata.json"), "w") as f:
        json.dump(data, f, separators=(",", ":"))
    print("atlas", atlas.get_size(), "sprites", len(sprites), "levels", len(lv), "->", os.path.abspath(ROOT))
    return 0


if __name__ == "__main__":
    sys.exit(main())
