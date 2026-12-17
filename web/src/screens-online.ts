/** Screens for the Nostr scoreboard: posting a run, and the global board. */
import { PAL, SCREEN_H } from "./config.js";
import type { Game, Online, RunRecord } from "./game.js";
import { fillAll, type Surf } from "./gfx.js";
import type { Input } from "./input.js";
import { bestNoteText, fetchBoard, getSigner, hasExtension, shareBest, shortNpub, submitRun, type BoardRow, type Signer } from "./nostr.js";
import { HowTo, ORDINALS, RAINBOW, Screen } from "./screens.js";
import { PaidContinue, Shop } from "./screens-shop.js";
import { paymentsReady } from "./zaps.js";
import { fdiv } from "./util.js";

const pad = (n: number, w: number) => String(n).padStart(w, "0");

// ---- shared board cache ---------------------------------------------------

let board: BoardRow[] | null = null;
let boardState: "idle" | "loading" | "ok" | "error" = "idle";
let fetchedAt = 0;

function refreshBoard(force = false) {
  if (boardState === "loading") return;
  if (!force && boardState === "ok" && Date.now() - fetchedAt < 60_000) return;
  boardState = "loading";
  fetchBoard()
    .then((rows) => {
      board = rows;
      boardState = "ok";
      fetchedAt = Date.now();
    })
    .catch(() => {
      boardState = "error";
    });
}

// ---- post a run -----------------------------------------------------------

type Phase = "ask" | "busy" | "done" | "share" | "sharing";

export class PostScore extends Screen {
  choice = 0; // 0 yes, 1 no
  phase: Phase = "ask";
  lines: [string, typeof PAL.W][] = [];
  doneT = 0;
  ext = hasExtension();
  signer: Signer | null = null;
  /** a verified score: offer to share it as a note */
  best = 0;
  newBest = false;
  shareChoice = 0; // 0 yes, 1 no

  constructor(game: Game, public name: string, public run: RunRecord, public next: () => void) {
    super(game);
  }

  update(inp: Input) {
    super.update(inp);
    if (this.phase === "ask") {
      if (inp.pressed("left") || inp.pressed("right") || inp.pressed("up") || inp.pressed("down")) {
        this.choice ^= 1;
        this.game.audio.play("move");
      }
      if (inp.pressed("back")) return this.next();
      if (this.t > 15 && (inp.pressed("fire") || inp.pressed("jump") || inp.pressed("start"))) {
        this.game.audio.play("select");
        if (this.choice === 1) return this.next();
        this.post();
      }
    } else if (this.phase === "done") {
      this.doneT += 1;
      if (this.best && this.doneT > 30 && this.startPressed(inp)) {
        this.phase = "share";
        this.t = 0;
        return;
      }
      if (this.doneT > 300 || (this.doneT > 30 && this.startPressed(inp))) this.next();
    } else if (this.phase === "share") {
      if (inp.pressed("left") || inp.pressed("right") || inp.pressed("up") || inp.pressed("down")) {
        this.shareChoice ^= 1;
        this.game.audio.play("move");
      }
      if (inp.pressed("back")) return this.next();
      if (this.t > 15 && this.startPressed(inp)) {
        this.game.audio.play("select");
        if (this.shareChoice === 1) return this.next();
        this.share();
      }
    }
  }

  private async post() {
    this.phase = "busy";
    try {
      const signer = (this.signer = await getSigner());
      const res = await submitRun(this.run, this.name, signer);
      if (res.ok) {
        this.best = res.score;
        this.newBest = res.improved;
      }
      if (res.ok && res.improved) {
        this.lines = [["VERIFIED AND POSTED!", PAL.E], [`${pad(res.score, 7)} IS ON THE BOARD`, PAL.W]];
        this.game.audio.play("checkpoint");
        refreshBoard(true);
      } else if (res.ok) {
        this.lines = [["VERIFIED - BUT NOT YOUR BEST", PAL.Y], [`YOUR BEST STAYS ${pad(res.best, 7)}`, PAL.W]];
      } else {
        this.lines = [["NOT POSTED", PAL.R], [this.game.fontSafe(res.error).slice(0, 50), PAL.W]];
      }
    } catch {
      this.lines = [["NOT POSTED", PAL.R], ["SIGNING WAS CANCELLED", PAL.W]];
    }
    this.phase = "done";
  }

  private async share() {
    this.phase = "sharing";
    const best = this.best;
    this.best = 0; // one note per best
    try {
      const n = await shareBest(this.signer ?? (await getSigner()), best);
      this.lines = n
        ? [["NOTE POSTED!", PAL.E], [`ON ${n} RELAY${n > 1 ? "S" : ""}`, PAL.W]]
        : [["NOTE NOT POSTED", PAL.R], ["NO RELAY TOOK IT", PAL.W]];
      if (n) this.game.audio.play("checkpoint");
    } catch {
      this.lines = [["NOTE NOT POSTED", PAL.R], ["SIGNING WAS CANCELLED", PAL.W]];
    }
    this.doneT = 0;
    this.phase = "done";
  }

  draw(surf: Surf) {
    fillAll(surf, [0, 0, 0]);
    this.text(surf, "NOSTR HALL OF FAME", 16, RAINBOW[fdiv(this.t, 6) % RAINBOW.length], 2);
    this.text(surf, `${this.name}   ${pad(this.run.score, 7)}   STAGE ${this.run.label}`, 46, PAL.W);
    if (this.phase === "ask") {
      this.text(surf, "POST YOUR SCORE?", 72, PAL.C);
      const blink = fdiv(this.t, 8) % 2 === 0;
      this.text(surf, (this.choice === 0 ? ">" : " ") + " YES", 92, this.choice === 0 && blink ? PAL.Y : PAL.W, 1, 110);
      this.text(surf, (this.choice === 1 ? ">" : " ") + " NO", 92, this.choice === 1 && blink ? PAL.Y : PAL.W, 1, 180);
      this.text(surf, this.ext ? "SIGNS WITH YOUR NOSTR EXTENSION" : "NO NOSTR EXTENSION - USES A GUEST KEY", 124, PAL.G);
      this.text(surf, "THE SERVER REPLAYS YOUR RUN TO CHECK IT", 140, PAL.g);
    } else if (this.phase === "busy") {
      const dots = ".".repeat(fdiv(this.t, 15) % 4);
      this.text(surf, ("CHECKING YOUR RUN" + dots).padEnd(20), 92, PAL.Y);
      if (this.ext) this.text(surf, "APPROVE THE REQUEST IN YOUR EXTENSION", 124, PAL.G);
    } else if (this.phase === "share") {
      if (this.newBest) this.text(surf, "A NEW PERSONAL BEST!", 68, RAINBOW[fdiv(this.t, 6) % RAINBOW.length]);
      this.text(surf, "SHARE IT AS A NOTE ON NOSTR?", 84, PAL.C);
      const blink = fdiv(this.t, 8) % 2 === 0;
      this.text(surf, (this.shareChoice === 0 ? ">" : " ") + " YES", 102, this.shareChoice === 0 && blink ? PAL.Y : PAL.W, 1, 110);
      this.text(surf, (this.shareChoice === 1 ? ">" : " ") + " NO", 102, this.shareChoice === 1 && blink ? PAL.Y : PAL.W, 1, 180);
      this.text(surf, '"' + this.game.fontSafe(bestNoteText(this.best)) + '"', 126, PAL.G);
      this.text(surf, "WITH A LINK TO THE GAME AND ITS ICON", 140, PAL.g);
      if (this.signer?.guest) this.text(surf, "POSTED FROM YOUR GUEST KEY", 154, PAL.g);
    } else if (this.phase === "sharing") {
      this.text(surf, "POSTING YOUR NOTE" + ".".repeat(fdiv(this.t, 15) % 4), 92, PAL.Y);
      if (this.ext) this.text(surf, "APPROVE THE REQUEST IN YOUR EXTENSION", 124, PAL.G);
    } else {
      this.lines.forEach(([l, c], i) => this.text(surf, l, 84 + i * 14, c));
      if (fdiv(this.t, 20) % 2) this.text(surf, this.best ? "PRESS START - SHARE IT?" : "PRESS START", 150, PAL.g);
    }
  }
}

// ---- the global board -----------------------------------------------------

export class GlobalBoard extends Screen {
  constructor(game: Game) {
    super(game);
    refreshBoard();
  }

  update(inp: Input) {
    super.update(inp);
    if (this.startPressed(inp)) {
      this.game.audio.play("coin");
      this.game.newGame();
    } else if (inp.pressed("back")) {
      this.game.toTitle();
    } else if (this.t > 540) {
      this.game.change(new HowTo(this.game));
    }
  }

  draw(surf: Surf) {
    this.backdrop(surf, 0.5);
    fillAll(surf, [0, 0, 0], 0.45); // darker than other pages: small text over the moon
    this.text(surf, "NOSTR HALL OF FAME", 14, RAINBOW[fdiv(this.t, 6) % RAINBOW.length], 2);
    if (board && board.length) {
      this.text(surf, "RANK   SCORE  NAME STAGE  PLAYER", 40, PAL.G);
      board.forEach((r, i) => {
        const col = i < 3 ? RAINBOW[(i + fdiv(this.t, 8)) % RAINBOW.length] : PAL.W;
        const name = this.game.fontSafe(r.name).padEnd(3).slice(0, 3);
        const line = `${ORDINALS[i].padEnd(4)}  ${String(r.score).padStart(7)}  ${name}  ${r.stage.padEnd(4)} ${shortNpub(r.pubkey)}${r.guest ? "*" : ""}${r.supporter ? "#" : ""}${r.boosted ? "+" : ""}`;
        this.text(surf, line, 54 + i * 12, col);
      });
      const legend = [
        board.some((r) => r.guest) && "* GUEST KEY",
        board.some((r) => r.supporter) && "# SUPPORTER", // the font's # is a heart
        board.some((r) => r.boosted) && "+ BOOSTED",
      ].filter(Boolean).join("   ");
      if (legend) this.text(surf, legend, SCREEN_H - 24, PAL.g);
    } else if (boardState === "loading" || boardState === "idle") {
      this.text(surf, "ASKING THE RELAYS...", 90, PAL.C);
    } else if (boardState === "error") {
      this.text(surf, "THE RELAYS ARE NOT ANSWERING", 90, PAL.R);
    } else {
      this.text(surf, "NO SCORES YET - BE THE FIRST!", 90, PAL.Y);
    }
    if (fdiv(this.t, 30) % 2 === 0) this.text(surf, "PRESS START", SCREEN_H - 12, PAL.Y);
  }
}

export const online: Online = {
  postScreen: (game, name, run, next) => new PostScore(game, name, run, next),
  boardScreen: (game) => new GlobalBoard(game),
  shopOpen: () => paymentsReady(),
  shopScreen: (game, back) => (paymentsReady() ? new Shop(game, back) : null),
  continueScreen: (game, onTimeout) => (paymentsReady() ? new PaidContinue(game, onTimeout) : null),
};

/** fetch the board early so the attract loop has it ready */
export function warmBoard() {
  refreshBoard();
}

