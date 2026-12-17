/** Procedural YM2149-flavoured sound: square waves, pitched noise and a tiny
three-voice tracker for the music. A straight port of audio.py; the scores
themselves come from audio.TRACKS via the exported game data. */
import data from "./generated/gamedata.js";
import { seeded } from "./util.js";

const RATE = 22050;
const NOTE: Record<string, number> = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };

export function midiOf(name: string): number {
  let base = NOTE[name[0]];
  let rest = name.slice(1);
  let acc = 0;
  while (rest && (rest[0] === "#" || rest[0] === "b")) {
    acc += rest[0] === "#" ? 1 : -1;
    rest = rest.slice(1);
  }
  return base + acc + (parseInt(rest, 10) - 4) * 12;
}

const freqOf = (semi: number) => 440.0 * 2 ** (semi / 12);

type Wave = "square" | "tri" | "noise";
type Rng = ReturnType<typeof seeded>;
const defaultRng = seeded(7);

function synth(dur: number, f0: number, f1: number | null = null, wave: Wave = "square", vol = 0.4,
               duty = 0.5, decay = 1.0, vib: [number, number] = [0, 0], attack = 0.003,
               rng: Rng = defaultRng): Float32Array {
  const n = Math.max(1, Math.trunc(RATE * dur));
  const fEnd = f1 ?? f0;
  const out = new Float32Array(n);
  let phase = 0;
  const att = Math.max(1, Math.trunc(attack * RATE));
  let nval = rng.uniform(-1, 1);
  const [vr, vd] = vib;
  const ratio = f0 > 0 ? fEnd / f0 : 1;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    let f = f0 * ratio ** t;
    if (vd) f *= 1 + vd * Math.sin((2 * Math.PI * vr * i) / RATE);
    phase += f / RATE;
    if (phase >= 1.0) {
      phase -= Math.trunc(phase);
      if (wave === "noise") nval = rng.uniform(-1, 1);
    }
    let s: number;
    if (wave === "square") s = phase < duty ? 1 : -1;
    else if (wave === "tri") s = 4 * Math.abs(phase - 0.5) - 1;
    else s = nval;
    let env = (1 - t) ** decay;
    if (i < att) env *= i / att;
    out[i] = s * env * vol;
  }
  return out;
}

function concat(...parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function mix(...parts: Float32Array[]): Float32Array {
  const out = new Float32Array(Math.max(...parts.map((p) => p.length)));
  for (const p of parts) for (let i = 0; i < p.length; i++) out[i] += p[i];
  return out;
}

// ---------------------------------------------------------------- SFX

const notes = (freqs: number[], d: number, duty = 0.25, vol = 0.3) =>
  concat(...freqs.map((f) => synth(d, f, f, "square", vol, duty, 0.3)));

function buildSfx(): Record<string, Float32Array> {
  const s: Record<string, Float32Array> = {};
  s.jump = synth(0.12, 220, 520, "square", 0.25, 0.25);
  s.throw = mix(synth(0.07, 2500, 600, "noise", 0.25), synth(0.05, 700, 300, "square", 0.12, 0.125));
  s.hit = synth(0.07, 3000, 800, "noise", 0.35);
  s.tink = synth(0.06, 1900, 1800, "square", 0.22, 0.125, 2);
  s.kill = mix(synth(0.25, 600, 80, "square", 0.25), synth(0.25, 3000, 300, "noise", 0.25));
  s.armor = mix(synth(0.45, 5000, 300, "noise", 0.45, 0.5, 1.5), synth(0.45, 900, 90, "square", 0.25, 0.125));
  s.die = concat(notes([440, 415, 392, 370, 349, 330, 311, 294], 0.07, 0.5, 0.3), synth(0.6, 150, 40, "square", 0.3, 0.5));
  s.pickup = notes([523, 659, 784, 1046], 0.05);
  s.weapon = concat(notes([392, 523, 659], 0.06, 0.125), synth(0.15, 784, 784, "square", 0.3, 0.125));
  s.treasure = concat(synth(0.06, 1318, 1318, "square", 0.25, 0.25), synth(0.2, 1760, 1760, "square", 0.25, 0.25));
  s.rise = synth(0.6, 90, 50, "noise", 0.35, 0.5, 0.6);
  s.spit = synth(0.12, 250, 900, "square", 0.25, 0.5);
  s.caw = mix(synth(0.28, 760, 480, "square", 0.2, 0.3, 1, [35, 0.2]), synth(0.28, 3000, 2000, "noise", 0.12));
  s.bat = synth(0.08, 1500, 1900, "square", 0.15, 0.125);
  s.bosshit = mix(synth(0.1, 2000, 400, "noise", 0.3), synth(0.1, 200, 90, "square", 0.25));
  s.roar = mix(synth(1.1, 140, 50, "noise", 0.45, 0.5, 0.7), synth(1.1, 80, 40, "square", 0.2, 0.3, 1, [12, 0.3]));
  s.explode = synth(0.7, 1400, 40, "noise", 0.55, 0.5, 1.2);
  s.checkpoint = concat(notes([523, 784, 1046], 0.08), synth(0.3, 1568, 1568, "square", 0.3, 0.25, 0.6));
  s.select = synth(0.1, 880, 880, "square", 0.25, 0.25);
  s.move = synth(0.03, 660, 660, "square", 0.2, 0.5);
  s.coin = concat(synth(0.06, 988, 988, "square", 0.25, 0.5, 0.1), synth(0.35, 1318, 1318, "square", 0.25, 0.5));
  s.beep = synth(0.08, 1000, 1000, "square", 0.2, 0.5, 0.2);
  s.thunder = synth(1.8, 160, 25, "noise", 0.5, 0.5, 2.2, [0, 0], 0.05);
  s.burn = synth(0.35, 800, 150, "noise", 0.3);
  s.chest = mix(synth(0.15, 300, 700, "noise", 0.3), synth(0.15, 200, 400, "square", 0.15));
  s.teleport = synth(0.4, 200, 2000, "square", 0.2, 0.125, 1, [40, 0.3]);
  s.vine = synth(0.3, 120, 600, "noise", 0.35);
  s.slam = mix(synth(0.4, 400, 30, "noise", 0.5), synth(0.3, 70, 30, "square", 0.35));
  return s;
}

// ---------------------------------------------------------------- music

const ROOTS: Record<string, number> = { C: -9, Db: -8, D: -7, Eb: -6, E: -5, F: -4, G: -2, Ab: -1, A: 0, Bb: 1, B: 2 };
const chordRoot = (ch: string) => ROOTS[ch.replace(/m$/, "")] - 24;

type TrackSpec = {
  step: number; lead: string; bar?: number; chords?: string; bass?: string; drums?: string;
  organ?: boolean; drone?: string; jingle?: boolean; bass_line?: string;
};
const TRACKS = data.tracks as Record<string, TrackSpec>;

type Note = [number | null, number];

function parse(tokens: string): Note[] {
  return tokens.split(/\s+/).filter(Boolean).map((tok) => {
    let n = tok, l = 1;
    if (tok.includes(":")) {
      const [a, b] = tok.split(":");
      n = a;
      l = parseInt(b, 10);
    }
    return [n === "-" ? null : midiOf(n), l] as Note;
  });
}

function voice(ns: Note[], step: number, wave: "square" | "tri" = "square", duty = 0.5, vol = 0.25,
               shift = 0, release = 0.85): Float32Array {
  const total = ns.reduce((a, [, l]) => a + Math.trunc(l * step * RATE), 0);
  const out = new Float32Array(total);
  let o = 0;
  let phase = 0;
  for (const [semi, length] of ns) {
    const n = Math.trunc(length * step * RATE);
    if (semi === null) {
      o += n;
      continue;
    }
    const inc = freqOf(semi + shift) / RATE;
    const rel = Math.trunc(n * release);
    const att = 60;
    for (let i = 0; i < n; i++) {
      phase += inc;
      if (phase >= 1.0) phase -= 1.0;
      const s = wave === "square" ? (phase < duty ? 1 : -1) : 4 * Math.abs(phase - 0.5) - 1;
      let e: number;
      if (i < att) e = i / att;
      else if (i < rel) e = 1.0 - (0.35 * (i - att)) / Math.max(1, rel - att);
      else e = 0.65 * (1 - (i - rel) / Math.max(1, n - rel));
      out[o + i] = s * e * vol;
    }
    o += n;
  }
  return out;
}

function drums(pattern: string, steps: number, step: number): Float32Array {
  const rng = seeded(3);
  const n = Math.trunc(step * RATE);
  const kits: Record<string, Float32Array> = {
    k: mix(synth(0.09, 160, 40, "square", 0.35, 0.5, 1.5), synth(0.05, 600, 200, "noise", 0.15)),
    s: synth(0.1, 4000, 2500, "noise", 0.28, 0.5, 1.5, [0, 0], 0.003, rng),
    h: synth(0.025, 9000, 9000, "noise", 0.1, 0.5, 2, [0, 0], 0.003, rng),
  };
  const out = new Float32Array(n * steps);
  for (let i = 0; i < steps; i++) {
    const hit = kits[pattern[i % pattern.length]];
    if (hit) out.set(hit.subarray(0, Math.min(n, hit.length)), i * n);
  }
  return out;
}

function bass(spec: TrackSpec, step: number): Float32Array {
  const bar = spec.bar!;
  const ns: Note[] = [];
  for (const ch of spec.chords!.split(/\s+/).filter(Boolean)) {
    const r = chordRoot(ch);
    if (spec.bass === "bounce") {
      for (let i = 0; i < bar; i++) ns.push([r + (i % 2 ? 12 : 0), 1]);
    } else if (spec.bass === "waltz") {
      ns.push([r, 2], [r + 7, 1], [r + 12, 1], [r + 7, 2]);
    } else {
      for (let i = 0; i < bar; i++) ns.push([r + (i === 3 || i === 7 ? 12 : 0), 1]);
    }
  }
  return voice(ns, step, "square", 0.5, 0.2, 0, 0.7);
}

function renderTrack(name: string): Float32Array {
  const spec = TRACKS[name];
  const step = spec.step;
  const leadNotes = parse(spec.lead);
  const parts = [voice(leadNotes, step, "square", 0.25, 0.22)];
  const totalSteps = leadNotes.reduce((a, [, l]) => a + l, 0);
  if (spec.organ) {
    parts.push(voice(leadNotes, step, "square", 0.5, 0.13, -12));
    parts.push(voice([[midiOf(spec.drone!), totalSteps]], step, "tri", 0.5, 0.25, 0, 0.95));
  }
  if (spec.chords) parts.push(bass(spec, step));
  if (spec.bass_line) parts.push(voice(parse(spec.bass_line), step, "square", 0.5, 0.2));
  if (spec.drums) parts.push(drums(spec.drums, totalSteps, step));
  return mix(...parts);
}

// ---------------------------------------------------------------- player

const ORDER = ["title", "start", "stage1", "boss", "hiscore", "gameover", "clear",
               "extralife", "stage2", "stage3", "victory"];

/** What the game needs from a sound player (the server replays runs with NullAudio). */
export interface AudioPort {
  readonly suspended: boolean;
  musicOn: boolean;
  sfxOn: boolean;
  unlock(): void;
  play(name: string): void;
  music(name: string, loop?: boolean): void;
  stopMusic(): void;
  toggleMusic(): void;
  update(): void;
}

export class NullAudio implements AudioPort {
  suspended = false;
  musicOn = false;
  sfxOn = false;
  unlock() {}
  play() {}
  music() {}
  stopMusic() {}
  toggleMusic() {}
  update() {}
}

export class Audio implements AudioPort {
  static SFX_VOL = 0.55;
  static MUSIC_VOL = 0.4;

  ok: boolean;
  musicOn = true;
  sfxOn = true;
  private ctx: AudioContext | null = null;
  private sfx = new Map<string, AudioBuffer>();
  private tracks = new Map<string, AudioBuffer>();
  private sfxGain!: GainNode;
  private musicGain!: GainNode;
  private source: AudioBufferSourceNode | null = null;
  private current: string | null = null;
  private wanted: [string, boolean] | null = null;

  constructor() {
    try {
      this.ctx = new AudioContext();
    } catch {
      this.ctx = null;
    }
    this.ok = !!this.ctx;
    if (!this.ctx) return;
    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = Audio.SFX_VOL;
    this.sfxGain.connect(this.ctx.destination);
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = Audio.MUSIC_VOL;
    this.musicGain.connect(this.ctx.destination);
    for (const [k, v] of Object.entries(buildSfx())) this.sfx.set(k, this.buffer(v));
    // render the music in idle time, most urgent first
    const queue = [...ORDER];
    const next = () => {
      const name = queue.shift();
      if (!name) return;
      this.track(name);
      setTimeout(next, 0);
    };
    setTimeout(next, 0);
  }

  /** browsers start audio suspended until the first click / key press */
  get suspended() {
    return !!this.ctx && this.ctx.state !== "running";
  }

  private resuming = false;

  unlock() {
    if (!this.ctx || this.ctx.state === "running" || this.ctx.state === "closed" || this.resuming) return;
    this.resuming = true;
    this.ctx.resume().catch(() => {}).finally(() => { this.resuming = false; });
  }

  private buffer(samples: Float32Array): AudioBuffer {
    const buf = this.ctx!.createBuffer(1, samples.length, RATE);
    const ch = buf.getChannelData(0);
    const k = 30000 / 32768; // matches the 16-bit scaling of the desktop build
    for (let i = 0; i < samples.length; i++) ch[i] = Math.max(-1, Math.min(1, samples[i])) * k;
    return buf;
  }

  private track(name: string): AudioBuffer | null {
    let b = this.tracks.get(name);
    if (!b) {
      if (!TRACKS[name]) return null;
      try {
        b = this.buffer(renderTrack(name));
      } catch {
        return null; // never let music kill the game
      }
      this.tracks.set(name, b);
    }
    return b;
  }

  play(name: string) {
    if (!this.ok || !this.sfxOn) return;
    const b = this.sfx.get(name);
    if (!b) return;
    const src = this.ctx!.createBufferSource();
    src.buffer = b;
    src.connect(this.sfxGain);
    src.start();
  }

  music(name: string, loop = true) {
    if (!this.ok) return;
    if (this.wanted && this.wanted[0] === name && this.wanted[1] === loop && this.current === name) return;
    this.wanted = [name, loop];
    this.current = null;
    this.stopSource();
    this.update();
  }

  stopMusic() {
    this.wanted = null;
    this.current = null;
    this.stopSource();
  }

  private stopSource() {
    if (this.source) {
      try {
        this.source.stop();
      } catch {
        /* already stopped */
      }
      this.source.disconnect();
      this.source = null;
    }
  }

  toggleMusic() {
    this.musicOn = !this.musicOn;
    if (this.ok) this.musicGain.gain.value = this.musicOn ? Audio.MUSIC_VOL : 0;
  }

  update() {
    // once the page has had a click or key press, the browser lets us resume at
    // any time: recover if the context got suspended (device change, OS, tab)
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    if (this.suspended && ua?.hasBeenActive) this.unlock();
    if (!this.ok || !this.wanted || this.current) return;
    const [name, loop] = this.wanted;
    const b = this.track(name);
    if (!b) return;
    const src = this.ctx!.createBufferSource();
    src.buffer = b;
    src.loop = loop;
    src.connect(this.musicGain);
    src.start();
    this.source = src;
    this.current = name;
  }
}
