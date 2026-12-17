/** The shop, paying for things (WebLN or a QR code), and paid continues. */
import { renderSVG } from "uqr";
import { PAL, SCREEN_H, SCREEN_W, type RGB } from "./config.js";
import type { Game } from "./game.js";
import { blit, fillAll, type Surf } from "./gfx.js";
import type { Input } from "./input.js";
import { SHOP, TIP_AMOUNTS, item, type ShopItem } from "./scoreboard-config.js";
import { RAINBOW, Screen } from "./screens.js";
import { fdiv } from "./util.js";
import { hasWebLN, ownedSkins, Payment, type PayState, restorePurchases } from "./zaps.js";

const SKIN_KEY = "dreadmoor.skin";

/** put the chosen (and owned) skin on the knight; call at start-up */
export function applySavedSkin(game: Game) {
  let id = "";
  try {
    id = localStorage.getItem(SKIN_KEY) || "";
  } catch { /* no storage */ }
  game.assets.spr.setSkin(ownedSkins().includes(id) ? id : "");
}

function chooseSkin(game: Game, id: string) {
  game.assets.spr.setSkin(id);
  try {
    localStorage.setItem(SKIN_KEY, id);
  } catch { /* no storage */ }
}

// ---- the invoice overlay (a real-resolution QR code over the canvas) -----------

class InvoiceOverlay {
  el: HTMLDivElement;

  constructor(pr: string) {
    const el = (this.el = document.createElement("div"));
    el.style.cssText =
      "position:fixed;z-index:10;background:#fff;padding:10px;border:3px solid #000;box-sizing:border-box;" +
      "display:flex;flex-direction:column;align-items:center;gap:6px;font:12px monospace;color:#000;cursor:default";
    const qr = document.createElement("a");
    qr.href = "lightning:" + pr;
    qr.title = "Open in a Lightning wallet";
    // upper case packs into the QR alphanumeric mode: a smaller, easier code
    qr.innerHTML = renderSVG("LIGHTNING:" + pr.toUpperCase(), { border: 1 });
    qr.style.cssText = "display:block;width:100%;line-height:0";
    const svg = qr.querySelector("svg");
    if (svg) svg.style.cssText = "width:100%;height:auto;display:block";
    const copy = document.createElement("button");
    copy.textContent = "Copy invoice";
    copy.style.cssText = "font:12px monospace;padding:3px 8px;cursor:pointer";
    copy.onclick = (e) => {
      e.stopPropagation();
      navigator.clipboard?.writeText(pr).then(() => (copy.textContent = "Copied!"));
    };
    el.append(qr, copy);
    // clicks here are for the wallet link / copy button, not the game's fullscreen double-click
    el.addEventListener("dblclick", (e) => e.stopPropagation());
    document.body.append(el);
  }

  /** place over canvas pixels (x, y, size) */
  place(x: number, y: number, size: number) {
    const cv = document.getElementById("screen");
    if (!cv) return;
    const r = cv.getBoundingClientRect();
    const k = r.width / SCREEN_W;
    Object.assign(this.el.style, {
      left: `${r.left + x * k}px`,
      top: `${r.top + y * k}px`,
      width: `${Math.max(150, size * k)}px`,
    });
  }

  remove() {
    this.el.remove();
  }
}

// ---- paying -------------------------------------------------------------------

/** Pays for one item, then calls done(true) or done(false). */
export class PayScreen extends Screen {
  pay: Payment;
  overlay: InvoiceOverlay | null = null;
  st: PayState;
  endT = -1;
  webln = hasWebLN();

  constructor(game: Game, public it: ShopItem, public sats: number, public done: (paid: boolean) => void, seed: number | null = null) {
    super(game);
    this.pay = new Payment(it.id, sats, seed);
    this.st = this.pay.state;
    this.pay.onChange = (st) => {
      this.st = st;
      if (st.s === "invoice" && !this.overlay) this.overlay = new InvoiceOverlay(st.pr);
      if (st.s !== "invoice") this.closeOverlay();
      if (st.s === "paid") this.game.audio.play("checkpoint");
      if (st.s === "failed" && st.error !== "CANCELLED") this.game.audio.play("armor");
    };
  }

  private closeOverlay() {
    this.overlay?.remove();
    this.overlay = null;
  }

  update(inp: Input) {
    super.update(inp);
    const st = this.st;
    // boosts are checked by the score server, so they need the receipt itself
    const waitingReceipt = st.s === "paid" && !st.purchase && this.it.kind === "boost";
    if ((st.s === "paid" && !waitingReceipt) || st.s === "failed") {
      if (this.endT < 0) this.endT = this.t;
      const waited = this.t - this.endT;
      if (waited > 30 && (this.startPressed(inp) || inp.pressed("back") || waited > 240)) {
        this.closeOverlay();
        this.pay.cancel(); // stops listening if the receipt never came (WebLN-proved payments)
        this.done(st.s === "paid");
      }
    } else if (inp.pressed("back") && !waitingReceipt) {
      this.pay.cancel();
      this.closeOverlay();
      this.done(false);
    }
  }

  draw(surf: Surf) {
    fillAll(surf, [0, 0, 0]);
    this.text(surf, "ZAP THE CRYPT-KEEPER", 12, RAINBOW[fdiv(this.t, 6) % RAINBOW.length], 2);
    const st = this.st;
    const left = 16;
    this.text(surf, this.it.name, 44, PAL.Y, 1, left);
    this.text(surf, `${this.sats} SATS`, 56, PAL.W, 1, left);
    if (st.s === "signing") {
      this.text(surf, "MAKING AN INVOICE" + ".".repeat(fdiv(this.t, 15) % 4), 84, PAL.C, 1, left);
    } else if (st.s === "invoice") {
      this.overlay?.place(178, 40, 124);
      const lines = this.webln
        ? ["PAY IN YOUR WALLET", "EXTENSION, OR SCAN THE", "CODE WITH A PHONE WALLET"]
        : ["SCAN THE CODE WITH A", "LIGHTNING WALLET, OR", "CLICK IT TO OPEN ONE"];
      lines.forEach((l, i) => this.text(surf, l, 80 + i * 11, PAL.C, 1, left));
      this.text(surf, "WAITING FOR PAYMENT" + ".".repeat(fdiv(this.t, 15) % 4), 124, PAL.Y, 1, left);
    } else if (st.s === "paid") {
      this.text(surf, "PAID - THANK YOU!", 90, PAL.E, 2);
      if (!st.purchase && this.it.kind === "boost") this.text(surf, "WAITING FOR THE ZAP RECEIPT" + ".".repeat(fdiv(this.t, 15) % 4), 116, PAL.Y);
      else if (!st.purchase) this.text(surf, "(RECEIPT NOT SEEN YET)", 116, PAL.g);
    } else {
      this.text(surf, st.error === "CANCELLED" ? "CANCELLED" : "PAYMENT FAILED", 90, PAL.R, 2);
      if (st.error !== "CANCELLED") this.text(surf, this.game.fontSafe(st.error).slice(0, 50), 116, PAL.W);
    }
    if (st.s === "paid" || st.s === "failed") {
      if (fdiv(this.t, 20) % 2) this.text(surf, "PRESS START", SCREEN_H - 24, PAL.g);
    } else {
      this.text(surf, "BACK - CANCEL", SCREEN_H - 14, PAL.g, 1, left);
    }
  }
}

// ---- the shop -----------------------------------------------------------------

interface Row {
  label: string;
  right: string;
  col: RGB;
  act: () => void;
}

export class Shop extends Screen {
  sel = 0;
  tipIdx = 1;
  note = "";
  noteT = 0;

  constructor(game: Game, public back: () => void) {
    super(game);
  }

  private rows(): Row[] {
    const g = this.game;
    const owned = ownedSkins();
    const armed = g.nextCredit?.boosts ?? [];
    const rows: Row[] = [];
    const tip = item("tip")!;
    rows.push({
      label: tip.name,
      right: `< ${TIP_AMOUNTS[this.tipIdx]} SATS >`,
      col: PAL.Y,
      act: () => this.buy(tip, TIP_AMOUNTS[this.tipIdx]),
    });
    for (const it of SHOP.filter((i) => i.kind === "skin")) {
      const has = owned.includes(it.id);
      const worn = g.assets.spr.skin === it.id;
      rows.push({
        label: it.name,
        right: worn ? "WORN" : has ? "WEAR" : `${it.sats} SATS`,
        col: worn ? PAL.E : PAL.W,
        act: () => (has ? chooseSkin(g, worn ? "" : it.id) : this.buy(it, it.sats)),
      });
    }
    for (const it of SHOP.filter((i) => i.kind === "boost")) {
      const on = armed.includes(it.id);
      rows.push({
        label: it.name,
        right: on ? "READY" : `${it.sats} SATS`,
        col: on ? PAL.E : PAL.W,
        act: () => (on ? this.flash("READY FOR YOUR NEXT CREDIT") : this.buy(it, it.sats, g.planCredit().seed)),
      });
    }
    rows.push({ label: "RESTORE PURCHASES", right: "", col: PAL.C, act: () => this.restore() });
    rows.push({ label: "LEAVE", right: "", col: PAL.C, act: () => this.back() });
    return rows;
  }

  private flash(s: string) {
    this.note = s;
    this.noteT = 180;
  }

  private buy(it: ShopItem, sats: number, seed: number | null = null) {
    const g = this.game;
    g.change(new PayScreen(g, it, sats, (paid) => {
      if (paid && it.kind === "skin") chooseSkin(g, it.id);
      const p = (g.state as PayScreen).pay.state;
      if (paid && it.kind === "boost" && p.s === "paid" && p.purchase) {
        const c = g.planCredit();
        if (!c.boosts.includes(it.id)) c.boosts.push(it.id);
        c.receipts.push(p.purchase.receiptId);
      }
      this.t = 0;
      g.change(this);
    }, seed));
  }

  private restore() {
    this.flash("ASKING THE RELAYS...");
    restorePurchases()
      .then((n) => this.flash(n ? `RESTORED ${n} PURCHASE${n > 1 ? "S" : ""}` : "NOTHING TO RESTORE FOR THIS KEY"))
      .catch(() => this.flash("COULD NOT RESTORE"));
  }

  update(inp: Input) {
    super.update(inp);
    if (this.noteT > 0) this.noteT -= 1;
    const rows = this.rows();
    if (inp.pressed("up")) this.sel = (this.sel + rows.length - 1) % rows.length;
    if (inp.pressed("down")) this.sel = (this.sel + 1) % rows.length;
    if (inp.pressed("up") || inp.pressed("down")) this.game.audio.play("move");
    if (this.sel === 0 && (inp.pressed("left") || inp.pressed("right"))) {
      this.tipIdx = (this.tipIdx + (inp.pressed("left") ? TIP_AMOUNTS.length - 1 : 1)) % TIP_AMOUNTS.length;
      this.game.audio.play("move");
    }
    if (inp.pressed("back")) return this.back();
    if (this.t > 10 && this.startPressed(inp)) {
      this.game.audio.play("select");
      rows[this.sel].act();
    }
  }

  draw(surf: Surf) {
    this.backdrop(surf, 0.2);
    fillAll(surf, [0, 0, 0], 0.45);
    this.text(surf, "THE CRYPT-KEEPER'S WARES", 10, RAINBOW[fdiv(this.t, 6) % RAINBOW.length], 2);
    const rows = this.rows();
    rows.forEach((r, i) => {
      const y = 36 + i * 12;
      const on = i === this.sel;
      if (on && fdiv(this.t, 8) % 2 === 0) this.text(surf, ">", y, PAL.Y, 1, 22);
      this.text(surf, r.label, y, on ? PAL.Y : r.col, 1, 32);
      if (r.right) this.text(surf, r.right, y, on ? PAL.Y : r.col, 1, SCREEN_W - 24 - this.game.assets.font.width(r.right));
    });
    // the knight in the selected (or worn) colours
    const it = SHOP.filter((i) => i.kind === "skin")[this.sel - 1];
    const spr = this.game.assets.spr;
    const was = spr.skin;
    if (it) spr.setSkin(it.id);
    blit(surf, spr.get("kstand"), SCREEN_W - 48, 106);
    if (it) spr.setSkin(was);
    const blurb = this.noteT > 0 ? this.note : this.sel === 0 ? "LEFT/RIGHT - AMOUNT. EARNS A # ON THE BOARD" : (SHOP.find((s) => s.name === rows[this.sel].label)?.blurb ?? "");
    this.text(surf, blurb, SCREEN_H - 28, this.noteT > 0 ? PAL.Y : PAL.G);
    this.text(surf, "BACK - LEAVE", SCREEN_H - 14, PAL.g);
  }
}

/** Continue offer when payments are on: pay, then carry on */
export class PaidContinue extends Screen {
  count = 9;
  constructor(game: Game, public onTimeout: () => void) {
    super(game);
    game.audio.stopMusic();
  }

  update(inp: Input) {
    super.update(inp);
    if (this.t % 60 === 0) {
      this.count -= 1;
      if (this.count < 0) return this.onTimeout();
      this.game.audio.play("beep");
    }
    if (inp.pressed("back")) return this.onTimeout();
    if (this.t > 20 && this.startPressed(inp)) {
      const g = this.game;
      const it = item("continue")!;
      g.change(new PayScreen(g, it, it.sats, (paid) => {
        if (paid) {
          g.audio.play("coin");
          g.continueGame(true);
        } else {
          g.change(new PaidContinue(g, this.onTimeout));
        }
      }));
    }
  }

  draw(surf: Surf) {
    fillAll(surf, [0, 0, 0]);
    this.text(surf, "CONTINUE?", 44, PAL.Y, 2);
    this.text(surf, String(Math.max(0, this.count)), 76, PAL.R, 5);
    this.text(surf, `PRESS START - ${item("continue")!.sats} SATS`, 126, fdiv(this.t, 20) % 2 ? PAL.W : PAL.g);
    this.text(surf, this.game.session.checkpoint ? "SCORE RESETS - START FROM THE CHECKPOINT" : "SCORE RESETS - THE STAGE DOES NOT", 142, PAL.g);
    this.text(surf, "BACK - GIVE UP", 160, PAL.g);
  }
}
