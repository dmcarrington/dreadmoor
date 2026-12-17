/** NIP-57 zap receipts for DREADMOOR purchases: checking them is shared by
the browser (continues, skins, tips) and the score server (boosts). */
import { verifyEvent, type Event } from "nostr-tools/pure";
import { GAME_PUBKEY, ZAP_TAG, bolt11Msats, item } from "./scoreboard-config.js";

export interface LnurlPay {
  callback: string;
  minSendable: number;
  maxSendable: number;
  allowsNostr?: boolean;
  nostrPubkey?: string;
}

export function lnurlpUrl(address: string): string {
  const [name, domain] = address.trim().toLowerCase().split("@");
  if (!name || !domain || !/^[a-z0-9.-]+(:\d+)?$/.test(domain)) throw new Error("bad lightning address");
  const scheme = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(domain) ? "http" : "https";
  return `${scheme}://${domain}/.well-known/lnurlp/${encodeURIComponent(name)}`;
}

const tag = (ev: Event, name: string) => ev.tags.find((t) => t[0] === name);

export interface Purchase {
  itemId: string;
  /** the credit seed a boost was bought for */
  seed: number | null;
  msats: number;
  buyer: string;
  zapRequestId: string;
  receiptId: string;
  at: number;
}

/** a receipt the zap service signed for a zap to the game, with our tag on
the zap request inside it, for at least the item's price */
export function checkReceipt(receipt: Event, zapperPubkey: string): Purchase | null {
  if (receipt.kind !== 9735 || receipt.pubkey !== zapperPubkey || !verifyEvent(receipt)) return null;
  if (tag(receipt, "p")?.[1] !== GAME_PUBKEY) return null;
  let req: Event;
  try {
    req = JSON.parse(tag(receipt, "description")?.[1] || "");
  } catch {
    return null;
  }
  if (!req || req.kind !== 9734 || !verifyEvent(req)) return null;
  if (tag(req, "p")?.[1] !== GAME_PUBKEY) return null;
  const msats = bolt11Msats(tag(receipt, "bolt11")?.[1] || "");
  const asked = Number(tag(req, "amount")?.[1]);
  if (msats === null || !Number.isFinite(asked) || msats !== asked) return null;
  const ours = tag(req, ZAP_TAG);
  const it = ours && item(ours[1]);
  if (!it) return null;
  if (it.kind !== "tip" && msats < it.sats * 1000) return null;
  const seed = ours[2] !== undefined ? Number(ours[2]) : null;
  return { itemId: it.id, seed: Number.isInteger(seed) ? seed : null, msats, buyer: req.pubkey, zapRequestId: req.id, receiptId: receipt.id, at: receipt.created_at };
}
