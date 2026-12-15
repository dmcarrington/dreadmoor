"""Unified keyboard + gamepad input with hot-plugging.

Gamepads recognised by SDL's controller database use the standard layout
(A = jump, B/X = fire, Start = start, Back = back). Anything else falls back
to raw joystick heuristics so cheap USB pads still work."""

import pygame

try:
    from pygame._sdl2 import controller as sdl_controller
except ImportError:  # pragma: no cover
    sdl_controller = None

ACTIONS = ("left", "right", "up", "down", "jump", "fire", "start", "back")

KEYS = {
    "left": (pygame.K_LEFT, pygame.K_a),
    "right": (pygame.K_RIGHT, pygame.K_d),
    "up": (pygame.K_UP, pygame.K_w),
    "down": (pygame.K_DOWN, pygame.K_s),
    "jump": (pygame.K_z, pygame.K_SPACE, pygame.K_k),
    "fire": (pygame.K_x, pygame.K_LCTRL, pygame.K_RCTRL, pygame.K_j),
    "start": (pygame.K_RETURN, pygame.K_KP_ENTER),
    "back": (pygame.K_ESCAPE, pygame.K_BACKSPACE),
}

DEAD = 0.45


class Input:
    def __init__(self):
        self.held = {a: False for a in ACTIONS}
        self.prev = dict(self.held)
        self.pads = []
        if sdl_controller:
            try:
                sdl_controller.init()
            except Exception:
                pass
        self.refresh()

    # -- devices ---------------------------------------------------------
    def refresh(self):
        self.pads = []
        for i in range(pygame.joystick.get_count()):
            try:
                if sdl_controller and sdl_controller.is_controller(i):
                    self.pads.append(("ctl", sdl_controller.Controller(i)))
                else:
                    j = pygame.joystick.Joystick(i)
                    self.pads.append(("joy", j))
            except pygame.error:
                continue

    def handle_event(self, ev):
        if ev.type in (pygame.JOYDEVICEADDED, pygame.JOYDEVICEREMOVED,
                       getattr(pygame, "CONTROLLERDEVICEADDED", -1),
                       getattr(pygame, "CONTROLLERDEVICEREMOVED", -1)):
            self.refresh()
            return True
        return False

    def pad_names(self):
        out = []
        for kind, p in self.pads:
            try:
                out.append(p.name if kind == "ctl" else p.get_name())
            except Exception:
                out.append("GAMEPAD")
        return out

    # -- polling ---------------------------------------------------------
    def update(self):
        self.prev = dict(self.held)
        keys = pygame.key.get_pressed()
        h = {a: any(keys[k] for k in KEYS[a]) for a in ACTIONS}
        for kind, p in self.pads:
            try:
                if kind == "ctl":
                    self._poll_controller(p, h)
                else:
                    self._poll_joystick(p, h)
            except pygame.error:
                continue
        self.held = h

    def _poll_controller(self, c, h):
        b = c.get_button
        ax = c.get_axis(pygame.CONTROLLER_AXIS_LEFTX) / 32767
        ay = c.get_axis(pygame.CONTROLLER_AXIS_LEFTY) / 32767
        h["left"] |= b(pygame.CONTROLLER_BUTTON_DPAD_LEFT) or ax < -DEAD
        h["right"] |= b(pygame.CONTROLLER_BUTTON_DPAD_RIGHT) or ax > DEAD
        h["up"] |= b(pygame.CONTROLLER_BUTTON_DPAD_UP) or ay < -DEAD
        h["down"] |= b(pygame.CONTROLLER_BUTTON_DPAD_DOWN) or ay > DEAD
        h["jump"] |= b(pygame.CONTROLLER_BUTTON_A) or b(pygame.CONTROLLER_BUTTON_Y)
        h["fire"] |= (b(pygame.CONTROLLER_BUTTON_B) or b(pygame.CONTROLLER_BUTTON_X)
                      or b(pygame.CONTROLLER_BUTTON_RIGHTSHOULDER))
        h["start"] |= b(pygame.CONTROLLER_BUTTON_START)
        h["back"] |= b(pygame.CONTROLLER_BUTTON_BACK)

    def _poll_joystick(self, j, h):
        if j.get_numaxes() >= 2:
            ax, ay = j.get_axis(0), j.get_axis(1)
            h["left"] |= ax < -DEAD
            h["right"] |= ax > DEAD
            h["up"] |= ay < -DEAD
            h["down"] |= ay > DEAD
        if j.get_numhats():
            hx, hy = j.get_hat(0)
            h["left"] |= hx < 0
            h["right"] |= hx > 0
            h["up"] |= hy > 0
            h["down"] |= hy < 0
        nb = j.get_numbuttons()

        def btn(*ids):
            return any(i < nb and j.get_button(i) for i in ids)

        h["jump"] |= btn(0, 3)
        h["fire"] |= btn(1, 2, 5)
        h["start"] |= btn(7, 9)
        h["back"] |= btn(6, 8)

    # -- queries ---------------------------------------------------------
    def down(self, a):
        return self.held[a]

    def pressed(self, a):
        return self.held[a] and not self.prev[a]

    def any_pressed(self):
        return any(self.pressed(a) for a in ("jump", "fire", "start"))

    def dir_x(self):
        return (1 if self.held["right"] else 0) - (1 if self.held["left"] else 0)
