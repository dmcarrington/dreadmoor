/** Browser side of payments: zap the game's key for an item, pay with WebLN
or a QR code, wait for the zap receipt, and remember what was bought. */
import { bech32 } from "@scure/base";
import { SimplePool } from "nostr-tools/pool";
import type { Event } from "nostr-tools/pure";
import { getSigner } from "./nostr.js";
import { GAME_PUBKEY, LIGHTNING_ADDRESS, RELAYS, ZAP_API, ZAP_TAG, item } from "./scoreboard-config.js";
import { checkReceipt, type Purchase } from "./zap-verify.js";

const STORE = "dreadmoor.purchases";

let pool: SimplePool | null = null;
const getPool = () => (pool ??= new SimplePool());

// ---- is the shop open? --------------------------------------------------------

interface PayInfo {
  enabled: boolean;
  nostrPubkey?: string;
}
let info: PayInfo | null = null;
let infoP: Promise<PayInfo> | null = null;

/** ask the server whether payments work (cached). False when no address is set. */
export function paymentsInfo(): Promise<PayInfo> {
  if (!LIGHTNING_ADDRESS) return Promise.resolve({ enabled: false });
  infoP ??= fetch(ZAP_API)
    .then((r) => r.json())
    .then((j): PayInfo => (info = { enabled: !!j.enabled, nostrPubkey: j.nostrPubkey }))
    .catch(() => {
      infoP = null; // try again later
      return (info = { enabled: false } as PayInfo);
    });
  return infoP;
}

/** synchronous view for screens: true once the server said payments work */
export function paymentsReady() {
  return !!info?.enabled;
}

export function zapperPubkey() {
  return info?.nostrPubkey;
}

// ---- what this browser owns ---------------------------------------------------

export function purchases(): Purchase[] {
  try {
    return JSON.parse(localStorage.getItem(STORE) || "[]");
  } catch {
    return [];
  }
}

function remember(p: Purchase) {
  const all = purchases();
  if (all.some((x) => x.receiptId === p.receiptId)) return;
  all.push(p);
  try {
    localStorage.setItem(STORE, JSON.stringify(all));
  } catch { /* no storage */ }
}

export function ownedSkins(): string[] {
  return [...new Set(purchases().filter((p) => p.itemId.startsWith("skin:")).map((p) => p.itemId))];
}

/** fetch this identity's zap receipts from the relays (new device, cleared storage) */
export async function restorePurchases(): Promise<number> {
  const inf = await paymentsInfo();
  if (!inf?.enabled || !inf.nostrPubkey) return 0;
  const signer = await getSigner();
  const evs = await getPool().querySync(RELAYS, { kinds: [9735], "#p": [GAME_PUBKEY], "#P": [signer.pubkey], limit: 500 }, { maxWait: 4000 });
  let n = 0;
  for (const ev of evs) {
    const p = checkReceipt(ev, inf.nostrPubkey);
    if (p && p.buyer === signer.pubkey && p.itemId !== "continue" && !p.itemId.startsWith("boost:")) {
      remember(p);
      n++;
    }
  }
  return n;
}

/** pubkeys (of those given) that have zapped the game, for the board's supporter mark */
export async function supporters(pubkeys: string[]): Promise<Set<string>> {
  const inf = await paymentsInfo();
  const out = new Set<string>();
  if (!inf?.enabled || !inf.nostrPubkey || !pubkeys.length) return out;
  const evs = await getPool().querySync(RELAYS, { kinds: [9735], "#p": [GAME_PUBKEY], "#P": pubkeys, limit: 1000 }, { maxWait: 4000 });
  for (const ev of evs) {
    const p = checkReceipt(ev, inf.nostrPubkey);
    if (p && pubkeys.includes(p.buyer)) out.add(p.buyer);
  }
  return out;
}

// ---- BOLT11: the payment hash, to check a WebLN preimage ----------------------

function paymentHash(pr: string): string | null {
  try {
    const { words } = bech32.decode(pr.toLowerCase() as `${string}1${string}`, 4000);
    let i = 7; // timestamp
    const end = words.length - 104; // signature
    while (i + 3 <= end) {
      const type = words[i], len = words[i + 1] * 32 + words[i + 2];
      if (type === 1 && len === 52) {
        const bytes = bech32.fromWordsUnsafe(words.slice(i + 3, i + 3 + len));
        return bytes ? Array.from(bytes.slice(0, 32), (b) => b.toString(16).padStart(2, "0")).join("") : null;
      }
      i += 3 + len;
    }
  } catch { /* not bolt11 */ }
  return null;
}

async function preimageMatches(pr: string, preimage: string) {
  const hash = paymentHash(pr);
  if (!hash || !/^[0-9a-f]{64}$/i.test(preimage)) return false;
  const bytes = new Uint8Array(preimage.match(/../g)!.map((h) => parseInt(h, 16)));
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("") === hash.toLowerCase();
}

// ---- buying -------------------------------------------------------------------

interface WebLN {
  enable(): Promise<void>;
  sendPayment(pr: string): Promise<{ preimage: string }>;
}

export function hasWebLN() {
  return !!(window as unknown as { webln?: WebLN }).webln;
}

export type PayState =
  | { s: "signing" }
  | { s: "invoice"; pr: string }
  | { s: "paid"; purchase: Purchase | null } // purchase null: WebLN proved it, receipt not seen yet
  | { s: "failed"; error: string };

/** One purchase in progress. Watch `state`; call cancel() to give up. */
export class Payment {
  state: PayState = { s: "signing" };
  private closeSub: (() => void) | null = null;
  private timer = 0;
  private done = false;
  onChange: ((st: PayState) => void) | null = null;

  constructor(public itemId: string, public sats: number, public seed: number | null = null) {
    this.run().catch((e) => this.set({ s: "failed", error: String(e?.message || e).toUpperCase() }));
  }

  private set(st: PayState) {
    if (this.done) return;
    this.state = st;
    if (st.s === "failed" || (st.s === "paid" && st.purchase)) this.finish();
    this.onChange?.(st);
  }

  private finish() {
    this.done = true;
    this.closeSub?.();
    clearTimeout(this.timer);
  }

  cancel() {
    if (!this.done) this.set({ s: "failed", error: "CANCELLED" });
  }

  private async run() {
    const it = item(this.itemId);
    if (!it) throw new Error("unknown item");
    const inf = await paymentsInfo();
    if (!inf?.enabled || !inf.nostrPubkey) throw new Error("payments are not available");
    const signer = await getSigner();
    const msats = this.sats * 1000;
    const tags = [
      ["p", GAME_PUBKEY],
      ["amount", String(msats)],
      ["relays", ...RELAYS],
      this.seed === null ? [ZAP_TAG, it.id] : [ZAP_TAG, it.id, String(this.seed)],
    ];
    const zr = await signer.sign({
      kind: 9734,
      created_at: Math.floor(Date.now() / 1000),
      tags,
      content: `DREADMOOR: ${it.name.toLowerCase()}`,
    });
    if (this.done) return;
    // watch for the receipt before the invoice exists, so it can't be missed
    const zapper = inf.nostrPubkey;
    const sub = getPool().subscribeMany(RELAYS, { kinds: [9735], "#p": [GAME_PUBKEY], since: zr.created_at - 60 }, {
      onevent: (ev: Event) => {
        const p = checkReceipt(ev, zapper);
        if (p && p.zapRequestId === zr.id) {
          remember(p);
          this.set({ s: "paid", purchase: p });
        }
      },
    });
    this.closeSub = () => sub.close();
    this.timer = window.setTimeout(() => this.set({ s: "failed", error: "TIMED OUT WAITING FOR PAYMENT" }), 10 * 60_000);

    const res = await fetch(ZAP_API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ zapRequest: zr }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.pr) throw new Error(j.error || `wallet error ${res.status}`);
    if (this.done) return;
    const pr: string = j.pr;
    this.set({ s: "invoice", pr });

    const webln = (window as unknown as { webln?: WebLN }).webln;
    if (webln) {
      try {
        await webln.enable();
        const { preimage } = await webln.sendPayment(pr);
        if (await preimageMatches(pr, preimage)) {
          if (this.state.s === "invoice") this.set({ s: "paid", purchase: null }); // keep listening for the receipt
        }
      } catch {
        /* declined or no funds: the QR code is still there */
      }
    }
  }
}
