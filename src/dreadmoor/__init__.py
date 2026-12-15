"""DREADMOOR - a fiendishly hard horror platformer in Atari ST style."""

import argparse
import os
import sys

import pygame

from .config import SCREEN_W, SCREEN_H, FPS, START_LIVES, FIRST_EXTRA, EXTRA_EVERY, TITLE
from .levels import LEVELS


class Session:
    def __init__(self):
        self.score = 0
        self.lives = START_LIVES
        self.stage = 0
        self.loop = 0
        self.checkpoint = False
        self.next_extra = FIRST_EXTRA

    def stage_label(self):
        return "%d-%d" % (self.loop + 1, self.stage + 1)

    def add(self, pts):
        self.score += pts
        gained = False
        while self.score >= self.next_extra:
            self.next_extra += EXTRA_EVERY
            self.lives += 1
            gained = True
        return gained


class Game:
    def __init__(self, fullscreen=False, mute=False):
        # window class / Wayland app id, so the menu entry and dock match the window
        os.environ.setdefault("SDL_VIDEO_X11_WMCLASS", "dreadmoor")
        os.environ.setdefault("SDL_VIDEO_WAYLAND_WMCLASS", "dreadmoor")
        pygame.mixer.pre_init(22050, -16, 1, 512)
        pygame.init()
        try:
            pygame.mixer.init(22050, -16, 1, 512)
        except pygame.error:
            pass
        flags = pygame.SCALED | pygame.RESIZABLE
        if fullscreen:
            flags |= pygame.FULLSCREEN
        self.screen = pygame.display.set_mode((SCREEN_W, SCREEN_H), flags, vsync=0)
        pygame.display.set_caption(TITLE)
        pygame.mouse.set_visible(False)

        from .assets import Sprites, Font, build_tiles, build_background, make_app_icon
        from .audio import Audio
        from .controls import Input
        from .scores import HiScores
        from . import screens

        self._build_tiles = build_tiles
        self._build_bg = build_background
        self.screens = screens
        self.spr = Sprites()
        pygame.display.set_icon(pygame.transform.scale(make_app_icon(), (128, 128)))
        self.font = Font()
        self.audio = Audio()
        if mute and self.audio.ok:
            self.audio.toggle_music()
            self.audio.sfx_on = False
        self.inp = Input()
        self.scores = HiScores()
        self._tiles = {}
        self._bgs = {}
        self.logo = screens.make_logo(self.font)
        self.session = Session()
        self.running = True
        self.clock = pygame.time.Clock()
        self.state = screens.Title(self)

    # ---- caches --------------------------------------------------------
    def tiles_for(self, theme):
        if theme not in self._tiles:
            self._tiles[theme] = self._build_tiles(theme)
        return self._tiles[theme]

    def bg_for(self, theme):
        if theme not in self._bgs:
            self._bgs[theme] = self._build_bg(theme)
        return self._bgs[theme]

    # ---- flow ----------------------------------------------------------
    def change(self, state):
        self.state = state

    def to_title(self):
        self.change(self.screens.Title(self))

    def new_game(self):
        self.session = Session()
        self.change(self.screens.StageIntro(self))

    def start_play(self):
        from .world import World
        world = World(self, at_checkpoint=self.session.checkpoint)
        self.change(self.screens.Play(self, world))

    def player_died(self):
        self.session.lives -= 1
        if self.session.lives > 0:
            self.change(self.screens.StageIntro(self))
        else:
            self.change(self.screens.GameOver(self))

    def stage_cleared(self):
        s = self.session
        s.stage += 1
        s.checkpoint = False
        if s.stage >= len(LEVELS):
            self.change(self.screens.Ending(self))
        else:
            self.change(self.screens.StageIntro(self))

    def next_loop(self):
        s = self.session
        s.add(10000)
        s.loop += 1
        s.stage = 0
        s.checkpoint = False
        self.change(self.screens.StageIntro(self))

    def continue_game(self):
        s = self.session
        s.score = 0
        s.lives = START_LIVES
        s.checkpoint = False
        s.next_extra = FIRST_EXTRA
        self.change(self.screens.StageIntro(self))

    # ---- main loop -----------------------------------------------------
    def step(self):
        for ev in pygame.event.get():
            if ev.type == pygame.QUIT:
                self.running = False
            elif ev.type == pygame.KEYDOWN:
                if ev.key == pygame.K_F11 or (ev.key == pygame.K_RETURN and ev.mod & pygame.KMOD_ALT):
                    pygame.display.toggle_fullscreen()
                elif ev.key == pygame.K_m:
                    self.audio.toggle_music()
                elif ev.key == pygame.K_n:
                    self.audio.sfx_on = not self.audio.sfx_on
            else:
                self.inp.handle_event(ev)
        self.inp.update()
        self.state.update(self.inp)
        self.audio.update()
        self.state.draw(self.screen)
        pygame.display.flip()

    def run(self):
        while self.running:
            self.step()
            self.clock.tick(FPS)
        pygame.quit()


def main():
    ap = argparse.ArgumentParser(prog="dreadmoor", description="A fiendish horror platformer.")
    ap.add_argument("--fullscreen", "-f", action="store_true", help="start fullscreen (F11 toggles)")
    ap.add_argument("--mute", action="store_true", help="start with sound off (M music, N effects)")
    args = ap.parse_args()
    Game(fullscreen=args.fullscreen, mute=args.mute).run()
    return 0


if __name__ == "__main__":
    sys.exit(main())
