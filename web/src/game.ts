/** Session state, screen flow and the fixed-timestep main loop. */
import type { Assets } from "./assets.js";
import { Audio, type AudioPort } from "./audio.js";
import { EXTRA_EVERY, FIRST_EXTRA, FPS, SCREEN_H, SCREEN_W, START_LIVES } from "./config.js";
import type { Surf } from "./gfx.js";
import { Input, packHeld } from "./input.js";
import { LEVEL_COUNT } from "./levels.js";
import { LocalScores, type ScoreStore } from "./scores.js";
import * as screens from "./screens.js";
import { rng } from "./util.js";
import { World } from "./world.js";

/** One credit of play, from its stage intro to game over: everything the
score server needs to replay it and check the score. */
export interface RunRecord {
  v: 1;
  seed: number;
  stage: number;
  loop: number;
  /** the credit began at the stage's checkpoint (a paid continue) */
  checkpoint: boolean;
  /** held actions per 60 Hz step (bits 0-7, ACTIONS order); bit 8 = auto-pause */
  inputs: number[];
  score: number;
  label: string;
  /** paid boosts and the zap receipts that paid for them */
  boosts: string[];
  receipts: string[];
}

/** a credit paid for in advance (boosts are bought for a known seed) */
export interface PaidCredit {
  seed: number;
  boosts: string[];
  receipts: string[];
}

export const BOOSTS = ["boost:knights", "boost:dagger"];

export const AUTOPAUSE_BIT = 1 << 8;

/** Online features, plugged in by the browser build (the score server's
headless replays run without them). */
export interface Online {
  /** after initials: offer to post the run, then call next() */
  postScreen(game: Game, name: string, run: RunRecord, next: () => void): screens.Screen;
  /** the global board page of the attract loop */
  boardScreen(game: Game): screens.Screen;
  /** is the shop open (payments set up and reachable)? */
  shopOpen(): boolean;
  /** the shop, or null when payments are off */
  shopScreen(game: Game, back: () => void): screens.Screen | null;
  /** a paid continue offer, or null for the free one */
  continueScreen(game: Game, onTimeout: () => void): screens.Screen | null;
}

export interface GameDeps {
  audio?: AudioPort;
  input?: Input;
  scores?: ScoreStore;
  /** first screen; default Boot or Title */
  attract?: boolean;
}

export class Session {
  score = 0;
  lives = START_LIVES;
  stage = 0;
  loop = 0;
  checkpoint = false;
  nextExtra = FIRST_EXTRA;
  /** paid boosts for the current credit ("boost:knights", "boost:dagger") */
  boosts: string[] = [];

  stageLabel() {
    return `${this.loop + 1}-${this.stage + 1}`;
  }

  /** returns true when an extra knight was earned */
  add(pts: number) {
    this.score += pts;
    let gained = false;
    while (this.score >= this.nextExtra) {
      this.nextExtra += EXTRA_EVERY;
      this.lives += 1;
      gained = true;
    }
    return gained;
  }
}

export interface GameEvents {
  /** fired whenever a run ends (game over), before the name entry */
  onGameOver?(session: Session): void;
}

export class Game {
  audio: AudioPort;
  inp: Input;
  scores: ScoreStore;
  session = new Session();
  state: screens.Screen;
  events: GameEvents = {};
  online: Online | null = null;
  /** pads we've already offered the setup screen to this visit */
  private setupOffered = new Set<string>();
  /** the credit being played, recorded step by step */
  recording: Omit<RunRecord, "score" | "label"> | null = null;
  /** boosts bought in the shop, applied to the next credit */
  nextCredit: PaidCredit | null = null;
  /** the last credit that reached game over */
  lastRun: RunRecord | null = null;
  private pendingPause = false;

  constructor(public assets: Assets, public surf: Surf | null, deps: GameDeps = {}) {
    this.audio = deps.audio ?? new Audio();
    this.inp = deps.input ?? new Input();
    this.inp.onActivity = () => this.audio.unlock();
    this.scores = deps.scores ?? new LocalScores();
    this.state = deps.attract === false ? new screens.Screen0(this)
      : this.audio.suspended ? new screens.Boot(this) : new screens.Title(this);
  }

  /** start recording a credit (new game or continue) with a fresh seed */
  beginCredit(seed = (Math.random() * 4294967296) >>> 0, boosts: string[] = [], receipts: string[] = []) {
    const paid = this.nextCredit;
    if (paid) {
      // the shop already fixed the seed the boosts were paid for
      this.nextCredit = null;
      seed = paid.seed;
      boosts = paid.boosts;
      receipts = paid.receipts;
    }
    boosts = BOOSTS.filter((b) => boosts.includes(b));
    rng.seed(seed);
    this.session.boosts = boosts;
    if (boosts.includes("boost:knights")) this.session.lives += 2;
    const { stage, loop, checkpoint } = this.session;
    this.recording = { v: 1, seed, stage, loop, checkpoint, inputs: [], boosts, receipts };
  }

  /** a seed for a credit that boosts are about to be bought for */
  planCredit(): PaidCredit {
    this.nextCredit ??= { seed: (Math.random() * 4294967296) >>> 0, boosts: [], receipts: [] };
    return this.nextCredit;
  }

  /** text from outside (pad names etc.) limited to characters the font has */
  fontSafe(s: string) {
    return Array.from(s.toUpperCase(), (c) => (this.assets.font.has(c) ? c : " ")).join("").replace(/ +/g, " ").trim();
  }

  // ---- flow ----------------------------------------------------------
  change(state: screens.Screen) {
    this.state = state;
  }

  toTitle() {
    this.recording = null; // quitting abandons the credit
    this.change(new screens.Title(this));
  }

  newGame() {
    this.session = new Session();
    this.beginCredit();
    this.change(new screens.StageIntro(this));
  }

  startPlay() {
    const world = new World(this, this.session.checkpoint);
    this.change(new screens.Play(this, world));
  }

  playerDied() {
    this.session.lives -= 1;
    if (this.session.lives > 0) {
      this.change(new screens.StageIntro(this));
    } else {
      if (this.recording) {
        this.lastRun = { ...this.recording, score: this.session.score, label: this.session.stageLabel() };
        this.recording = null;
      }
      this.events.onGameOver?.(this.session);
      this.change(new screens.GameOver(this));
    }
  }

  stageCleared() {
    const s = this.session;
    s.stage += 1;
    s.checkpoint = false;
    if (s.stage >= LEVEL_COUNT) this.change(new screens.Ending(this));
    else this.change(new screens.StageIntro(this));
  }

  nextLoop() {
    const s = this.session;
    s.add(10000);
    s.loop += 1;
    s.stage = 0;
    s.checkpoint = false;
    this.change(new screens.StageIntro(this));
  }

  /** carry on after a game over; a paid continue keeps the checkpoint if it was reached */
  continueGame(keepCheckpoint = false) {
    const s = this.session;
    s.score = 0;
    s.lives = START_LIVES;
    if (!keepCheckpoint) s.checkpoint = false;
    s.nextExtra = FIRST_EXTRA;
    this.beginCredit();
    this.change(new screens.StageIntro(this));
  }

  /** the continue offer after a game over: paid when payments are on */
  continueOffer(): screens.Screen {
    const giveUp = () => {
      this.change(new screens.HiScoreScreen(this, true));
      this.audio.music("title");
    };
    return this.online?.continueScreen(this, giveUp) ?? new screens.Continue(this);
  }

  /** pause play when the tab loses focus (applied at the next step, and recorded) */
  autoPause() {
    this.pendingPause = true;
  }

  private applyAutoPause() {
    if (this.state instanceof screens.Play) {
      const w = this.state.world;
      if (!w.paused && !w.clearT && w.player.state !== "dead") w.paused = true;
    }
  }

  // ---- main loop -----------------------------------------------------
  /** one 60 Hz step. `pause` forces an auto-pause request (used by replays). */
  step(pause = false) {
    this.inp.update();
    const autoPause = pause || this.pendingPause;
    this.pendingPause = false;
    if (this.recording) this.recording.inputs.push(packHeld(this.inp.held) | (autoPause ? AUTOPAUSE_BIT : 0));
    if (autoPause) this.applyAutoPause();
    if (this.inAttract()) {
      // a pad the browser can't lay out: set it up before it's used
      const pad = this.inp.unknownPad();
      if (pad && !this.setupOffered.has(pad.id)) {
        this.setupOffered.add(pad.id);
        this.change(new screens.PadSetup(this, pad));
      }
    }
    this.state.update(this.inp);
    this.audio.update();
  }

  private inAttract() {
    const s = this.state;
    return s instanceof screens.Title || (s instanceof screens.HiScoreScreen && s.attract) || s instanceof screens.HowTo ||
      s instanceof screens.Boot;
  }

  draw() {
    if (!this.surf) return;
    this.surf.clearRect(0, 0, SCREEN_W, SCREEN_H);
    this.state.draw(this.surf);
  }

  run() {
    const dt = 1000 / FPS;
    let last = performance.now();
    let acc = 0;
    const frame = (now: number) => {
      acc += Math.min(250, now - last);
      last = now;
      let n = 0;
      // small tolerance so a 60 Hz display with jittery timestamps steps exactly once per frame
      while (acc >= dt - 1 && n < 8) {
        this.step();
        acc -= dt;
        n++;
      }
      if (n === 8) acc = 0;
      if (n) this.draw();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
}
