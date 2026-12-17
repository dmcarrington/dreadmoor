/** Stage layouts, built by levels.py and exported as data. */
import data from "./generated/gamedata.js";
import { ROWS } from "./config.js";

export type Spawn = [kind: string, px: number, py: number, extra: Record<string, number>];

export interface Level {
  w: number;
  h: number;
  name: string;
  subtitle: string;
  theme: string;
  music: string;
  boss: string;
  tiles: number[][];
  spawns: Spawn[];
  zombie_zones: [number, number][];
  checkpoint_x: number;
  start_x: number;
  arena_x: number;
}

type Raw = Omit<Level, "tiles" | "h"> & { tiles: string[] };

const RAW = data.levels as unknown as Raw[];

/** A fresh copy of a stage (like calling the builder in levels.py). */
export function makeLevel(i: number): Level {
  const r = RAW[i];
  return {
    ...r,
    h: ROWS,
    tiles: r.tiles.map((row) => Array.from(row, (c) => c.charCodeAt(0) - 48)),
    spawns: r.spawns.map((s) => [s[0], s[1], s[2], { ...s[3] }] as Spawn),
    zombie_zones: r.zombie_zones.map((z) => [z[0], z[1]] as [number, number]),
  };
}

export const LEVEL_COUNT = RAW.length;
