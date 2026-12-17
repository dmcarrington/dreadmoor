/** Nostr scoreboard settings shared by the game and the score server.

Scores live on Nostr as NIP-78 application events (kind 30078), signed by
the game's own key after the server has replayed the run. One addressable
event per player holds their best score:

  kind 30078, d = "dreadmoor:best:<player pubkey>"
  tags: t=dreadmoor, p=<player>, score, stage, name (initials), guest?, replay=<sha256>
  content: JSON { run } (the recording, so anyone can re-verify it)

The board only trusts events authored by GAME_PUBKEY. */

function env(name: string): string | undefined {
  // Vite inlines import.meta.env.* in the browser; the server reads process.env
  // (written as plain import.meta.env so Vite can inline it at build time)
  const vite = import.meta.env as Record<string, string | undefined> | undefined;
  const proc = (globalThis as { process?: { env: Record<string, string | undefined> } }).process;
  return vite?.[name] ?? proc?.env[name];
}

export const GAME_PUBKEY =
  env("VITE_GAME_PUBKEY") || "89997acdff6b7d37540d06245da9a52cb15da31b359f064f08c49d46201819f9";

export const RELAYS = (env("VITE_RELAYS") || "wss://relay.damus.io,wss://nos.lol,wss://relay.primal.net,wss://relay.nostr.band")
  .split(",").map((s) => s.trim()).filter(Boolean);

export const SCORE_KIND = 30078;
export const SCORE_TAG = "dreadmoor";
export const bestD = (pubkey: string) => `dreadmoor:best:${pubkey}`;

/** initials as the name entry screen allows them */
export const NAME_RE = /^[A-Z.\-! ?]{3}$/;

/** the score server's path (same origin as the game) */
export const SCORE_API = "/api/score";

// ---- payments (NIP-57 zaps to GAME_PUBKEY) ----------------------------------

/** Lightning address that receives zaps (must support Nostr zaps).
Empty: payments are off, continues are free, the shop is hidden. */
export const LIGHTNING_ADDRESS = env("VITE_LIGHTNING_ADDRESS") || "";

/** the zap proxy (LNURL requests go through the server to avoid CORS) */
export const ZAP_API = "/api/zap";

export type ItemKind = "continue" | "tip" | "skin" | "boost";

export interface ShopItem {
  id: string;
  kind: ItemKind;
  name: string;
  /** price in sats; tips use the chosen amount */
  sats: number;
  blurb: string;
}

export const SHOP: ShopItem[] = [
  { id: "continue", kind: "continue", name: "CONTINUE", sats: 21, blurb: "CARRY ON FROM THE LAST CHECKPOINT" },
  { id: "tip", kind: "tip", name: "TIP THE CRYPT-KEEPER", sats: 100, blurb: "SUPPORT THE GAME - EARNS A # ON THE BOARD" },
  { id: "skin:gold", kind: "skin", name: "GILDED ARMOUR", sats: 210, blurb: "KNIGHT COLOURS - FOR EVERY RUN" },
  { id: "skin:emerald", kind: "skin", name: "EMERALD ARMOUR", sats: 210, blurb: "KNIGHT COLOURS - FOR EVERY RUN" },
  { id: "skin:shadow", kind: "skin", name: "SHADOW ARMOUR", sats: 210, blurb: "KNIGHT COLOURS - FOR EVERY RUN" },
  { id: "boost:knights", kind: "boost", name: "+2 KNIGHTS", sats: 50, blurb: "NEXT CREDIT ONLY - MARKED + ON THE BOARD" },
  { id: "boost:dagger", kind: "boost", name: "DAGGER START", sats: 50, blurb: "NEXT CREDIT ONLY - MARKED + ON THE BOARD" },
];

export const TIP_AMOUNTS = [21, 100, 1000, 5000];

export const item = (id: string) => SHOP.find((i) => i.id === id);

/** tag on our zap requests: ["dreadmoor", item id, credit seed (boosts only)] */
export const ZAP_TAG = "dreadmoor";

/** millisats in a BOLT11 invoice's amount, or null if it has none */
export function bolt11Msats(pr: string): number | null {
  const m = /^ln(bcrt|bc|tbs|tb|sb)(\d+)([munp]?)1/i.exec(pr);
  if (!m) return null;
  const n = Number(m[2]);
  const mult = { m: 1e8, u: 1e5, n: 100, p: 0.1, "": 1e11 }[m[3].toLowerCase() as "m" | "u" | "n" | "p" | ""];
  return Math.round(n * mult);
}
