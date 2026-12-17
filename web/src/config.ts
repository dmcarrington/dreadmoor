/** Global constants. Everything runs at Atari ST low-res: 320x200. */
import data from "./generated/gamedata.json";

export const SCREEN_W = 320;
export const SCREEN_H = 200;
export const HUD_H = 8; // black status strip at the top
export const TILE = 16;
export const ROWS = 12; // 12 * 16 = 192 = playfield height
export const VIEW_Y = HUD_H; // playfield is drawn this far down
export const FPS = 60;

// ---- physics (pixels / frame) ----
export const GRAVITY = 0.22;
export const MAX_FALL = 5.0;
export const JUMP_V = -4.4;
export const WALK = 1.2;
export const CLIMB = 1.0;
export const THROW_FREEZE = 8;

// ---- rules ----
export const START_LIVES = 3;
export const LEVEL_TIME = 180; // seconds
export const FIRST_EXTRA = 20000;
export const EXTRA_EVERY = 50000;
export const INVULN_FRAMES = 120;

export type RGB = readonly [number, number, number];
export const PAL = data.pal as unknown as Record<string, RGB>;

export const TITLE = "DREADMOOR";

// tile ids (assets.py)
export const EMPTY = 0, DIRT = 1, STONE = 2, PLAT = 3, LADDER = 4, SPIKE = 5, BOG = 6, GRAVE = 7;
export const SOLID = new Set([DIRT, STONE, GRAVE]);
