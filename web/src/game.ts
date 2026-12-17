/** Session state, screen flow and the fixed-timestep main loop. */
import { Assets } from "./assets";
import { Audio } from "./audio";
import { EXTRA_EVERY, FIRST_EXTRA, FPS, PAL, SCREEN_H, SCREEN_W, START_LIVES } from "./config";
import type { Surf } from "./gfx";
import { Input } from "./input";
import { LEVEL_COUNT } from "./levels";
import { LocalScores, type ScoreStore } from "./scores";
import * as screens from "./screens";
import { World } from "./world";

export class Session {
  score = 0;
  lives = START_LIVES;
  stage = 0;
  loop = 0;
  checkpoint = false;
  nextExtra = FIRST_EXTRA;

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
  audio: Audio;
  inp: Input;
  scores: ScoreStore;
  session = new Session();
  state: screens.Screen;
  events: GameEvents = {};
  /** pads we've already offered the setup screen to this visit */
  private setupOffered = new Set<string>();

  constructor(public assets: Assets, public surf: Surf, scores?: ScoreStore) {
    this.audio = new Audio();
    this.inp = new Input();
    this.inp.onActivity = () => this.audio.unlock();
    this.scores = scores ?? new LocalScores();
    this.state = this.audio.suspended ? new screens.Boot(this) : new screens.Title(this);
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
    this.change(new screens.Title(this));
  }

  newGame() {
    this.session = new Session();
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

  continueGame() {
    const s = this.session;
    s.score = 0;
    s.lives = START_LIVES;
    s.checkpoint = false;
    s.nextExtra = FIRST_EXTRA;
    this.change(new screens.StageIntro(this));
  }

  /** pause play when the tab loses focus */
  autoPause() {
    if (this.state instanceof screens.Play) {
      const w = this.state.world;
      if (!w.paused && !w.clearT && w.player.state !== "dead") w.paused = true;
    }
  }

  // ---- main loop -----------------------------------------------------
  step() {
    this.inp.update();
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
    this.surf.clearRect(0, 0, SCREEN_W, SCREEN_H);
    this.state.draw(this.surf);
    const s = this.state;
    if (this.audio.suspended && !(s instanceof screens.Play) && !(s instanceof screens.Boot)) {
      this.assets.font.draw(this.surf, "NO SOUND YET - CLICK OR PRESS A KEY", SCREEN_W / 2, 1, PAL.G, true, 1, true);
    }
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
