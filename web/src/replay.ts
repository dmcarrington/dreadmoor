/** Run recordings: compact encoding, and a headless replay that recomputes
the score. Shared by the browser (to sanity-check before submitting) and the
score server (to verify before signing). */
import type { Assets } from "./assets.js";
import { NullAudio } from "./audio.js";
import { AUTOPAUSE_BIT, BOOSTS, Game, Session, type RunRecord } from "./game.js";
import { Input, unpackHeld } from "./input.js";
import { LEVEL_COUNT } from "./levels.js";
import type { ScoreRow, ScoreStore } from "./scores.js";
import { StageIntro } from "./screens.js";

/** 6 hours of play: longer than any honest credit */
export const MAX_STEPS = 60 * 60 * 60 * 6;

// ---- encoding: run-length pairs of (mask, count) as LEB128 varints, base64 ----

function pushVarint(out: number[], n: number) {
  while (n >= 0x80) {
    out.push((n & 0x7f) | 0x80);
    n = Math.floor(n / 128);
  }
  out.push(n);
}

export function encodeInputs(inputs: number[]): string {
  const bytes: number[] = [];
  for (let i = 0; i < inputs.length; ) {
    let j = i;
    while (j < inputs.length && inputs[j] === inputs[i]) j++;
    pushVarint(bytes, inputs[i]);
    pushVarint(bytes, j - i);
    i = j;
  }
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function decodeInputs(b64: string, maxSteps = MAX_STEPS): number[] {
  const bin = atob(b64);
  let pos = 0;
  const varint = () => {
    let n = 0, mul = 1;
    for (;;) {
      if (pos >= bin.length) throw new Error("truncated input data");
      const b = bin.charCodeAt(pos++);
      n += (b & 0x7f) * mul;
      if (!(b & 0x80)) return n;
      mul *= 128;
      if (mul > 2 ** 35) throw new Error("bad varint");
    }
  };
  const out: number[] = [];
  while (pos < bin.length) {
    const mask = varint();
    const count = varint();
    if (mask > 0x1ff || count < 1 || out.length + count > maxSteps) throw new Error("bad input data");
    for (let k = 0; k < count; k++) out.push(mask);
  }
  return out;
}

/** what goes over the wire */
export interface RunPayload {
  v: 1;
  seed: number;
  stage: number;
  loop: number;
  /** set when the credit began at the stage's checkpoint */
  checkpoint?: boolean;
  inputs: string; // encodeInputs()
  score: number;
  label: string;
  boosts?: string[];
  receipts?: string[];
}

export function toPayload(r: RunRecord): RunPayload {
  const p: RunPayload = { v: 1, seed: r.seed, stage: r.stage, loop: r.loop, inputs: encodeInputs(r.inputs), score: r.score, label: r.label };
  if (r.checkpoint) p.checkpoint = true;
  if (r.boosts?.length) {
    p.boosts = r.boosts;
    p.receipts = r.receipts;
  }
  return p;
}

// ---- headless replay ----------------------------------------------------

class ReplayInput extends Input {
  mask = 0;
  constructor() {
    super(null);
  }
  update() {
    this.prev = this.held;
    this.held = unpackHeld(this.mask & 0xff);
  }
}

class MemoryScores implements ScoreStore {
  table: ScoreRow[] = [];
  top() { return 0; }
  qualifies() { return false; }
  insert() { return null; }
}

// the simulation never draws, so it needs no images
const NO_ASSETS = { spr: null, font: null, logo: null, tilesFor: () => null, bgFor: () => null } as unknown as Assets;

export type ReplayResult =
  | { ok: true; score: number; label: string; steps: number }
  | { ok: false; reason: string; score?: number; label?: string };

export function replayRun(p: RunPayload): ReplayResult {
  if (p.v !== 1) return { ok: false, reason: "unknown recording version" };
  if (!Number.isInteger(p.seed) || p.seed < 0 || p.seed > 0xffffffff) return { ok: false, reason: "bad seed" };
  if (!Number.isInteger(p.stage) || p.stage < 0 || p.stage >= LEVEL_COUNT) return { ok: false, reason: "bad stage" };
  if (!Number.isInteger(p.loop) || p.loop < 0 || p.loop > 99) return { ok: false, reason: "bad loop" };
  if (p.checkpoint !== undefined && typeof p.checkpoint !== "boolean") return { ok: false, reason: "bad checkpoint" };
  const boosts = p.boosts ?? [];
  if (!Array.isArray(boosts) || boosts.some((b) => !BOOSTS.includes(b)) || new Set(boosts).size !== boosts.length) {
    return { ok: false, reason: "bad boosts" };
  }
  let inputs: number[];
  try {
    inputs = decodeInputs(p.inputs);
  } catch (e) {
    return { ok: false, reason: String((e as Error).message) };
  }
  const inp = new ReplayInput();
  const game = new Game(NO_ASSETS, null, { audio: new NullAudio(), input: inp, scores: new MemoryScores(), attract: false });
  const s = new Session();
  s.stage = p.stage;
  s.loop = p.loop;
  s.checkpoint = p.checkpoint ?? false;
  game.session = s;
  game.beginCredit(p.seed, boosts);
  game.change(new StageIntro(game));
  for (let i = 0; i < inputs.length; i++) {
    inp.mask = inputs[i];
    game.step(!!(inputs[i] & AUTOPAUSE_BIT));
    if (game.lastRun) {
      if (i !== inputs.length - 1) return { ok: false, reason: "the replay ended before the recording did" };
      const r = game.lastRun;
      if (r.score !== p.score || r.label !== p.label) {
        return { ok: false, reason: "score does not match the replay", score: r.score, label: r.label };
      }
      return { ok: true, score: r.score, label: r.label, steps: inputs.length };
    }
  }
  return { ok: false, reason: "the run never reached game over", score: game.session.score };
}
