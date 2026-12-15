"""Render the app icon at the standard hicolor sizes into data/icons/."""
import os
import sys

os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
import pygame  # noqa: E402

from dreadmoor.assets import make_app_icon  # noqa: E402

out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "data", "icons")
os.makedirs(out, exist_ok=True)
pygame.init()
base = make_app_icon()
for size in (16, 24, 32, 48, 64, 128, 256, 512):
    if size >= 32:
        img = pygame.transform.scale(base, (size, size))          # crisp pixels
    else:
        img = pygame.transform.smoothscale(base, (size, size))
    pygame.image.save(img, os.path.join(out, f"{size}.png"))
print("icons written to", os.path.abspath(out))
