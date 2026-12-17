/** Browser side of the Nostr scoreboard: who is signing, submitting a run to
the score server, and reading the global board from relays. */
import { finalizeEvent, generateSecretKey, getPublicKey, type Event, type EventTemplate } from "nostr-tools/pure";
import { SimplePool } from "nostr-tools/pool";
import { npubEncode } from "nostr-tools/nip19";
import type { RunRecord } from "./game.js";
import { toPayload } from "./replay.js";
import { GAME_PUBKEY, RELAYS, SCORE_API, SCORE_KIND, SCORE_TAG } from "./scoreboard-config.js";

// ---- identity -----------------------------------------------------------

interface Nip07 {
  getPublicKey(): Promise<string>;
  signEvent(ev: EventTemplate): Promise<Event>;
}

export interface Signer {
  pubkey: string;
  guest: boolean;
  sign(ev: EventTemplate): Promise<Event>;
}

const GUEST_KEY = "dreadmoor.guestkey";

const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) => new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16)));

export function hasExtension() {
  return !!(window as unknown as { nostr?: Nip07 }).nostr;
}

/** a NIP-07 extension (Alby, nos2x...) if there is one, else this browser's guest key */
export async function getSigner(): Promise<Signer> {
  const ext = (window as unknown as { nostr?: Nip07 }).nostr;
  if (ext) {
    const pubkey = await ext.getPublicKey();
    return { pubkey, guest: false, sign: (ev) => ext.signEvent(ev) };
  }
  let hex = "";
  try {
    hex = localStorage.getItem(GUEST_KEY) || "";
  } catch { /* no storage: a key for this visit only */ }
  if (!/^[0-9a-f]{64}$/.test(hex)) {
    hex = toHex(generateSecretKey());
    try {
      localStorage.setItem(GUEST_KEY, hex);
    } catch { /* ignore */ }
  }
  const sk = fromHex(hex);
  return { pubkey: getPublicKey(sk), guest: true, sign: async (ev) => finalizeEvent(ev, sk) };
}

export function shortNpub(pubkey: string) {
  const n = npubEncode(pubkey);
  return n.slice(0, 9) + ".." + n.slice(-4);
}

// ---- submitting ---------------------------------------------------------

async function sha256hex(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return toHex(new Uint8Array(d));
}

function b64utf8(s: string) {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export type SubmitResult =
  | { ok: true; improved: boolean; score: number; best: number }
  | { ok: false; error: string };

export async function submitRun(run: RunRecord, name: string, signer: Signer): Promise<SubmitResult> {
  const url = new URL(SCORE_API, location.href).href;
  const body = JSON.stringify({ run: toPayload(run), name, guest: signer.guest });
  const auth = await signer.sign({
    kind: 27235,
    created_at: Math.floor(Date.now() / 1000),
    tags: [["u", url], ["method", "POST"], ["payload", await sha256hex(body)]],
    content: "",
  });
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Nostr " + b64utf8(JSON.stringify(auth)) },
      body,
    });
  } catch {
    return { ok: false, error: "COULD NOT REACH THE SCORE SERVER" };
  }
  let data: { ok?: boolean; improved?: boolean; score?: number; best?: number; error?: string } = {};
  try {
    data = await res.json();
  } catch { /* not json */ }
  if (!res.ok || !data.ok) return { ok: false, error: (data.error || `SERVER ERROR ${res.status}`).toUpperCase() };
  return { ok: true, improved: !!data.improved, score: data.score ?? 0, best: data.best ?? 0 };
}

// ---- reading the board --------------------------------------------------

export interface BoardRow {
  name: string;
  score: number;
  stage: string;
  pubkey: string;
  guest: boolean;
  boosted: boolean;
  supporter: boolean;
}

let pool: SimplePool | null = null;

/** best score per player, highest first. Only events signed by the game count. */
export async function fetchBoard(limit = 10): Promise<BoardRow[]> {
  pool ??= new SimplePool();
  const events = await pool.querySync(RELAYS, { kinds: [SCORE_KIND], authors: [GAME_PUBKEY], "#t": [SCORE_TAG], limit: 500 }, { maxWait: 4000 });
  const byPlayer = new Map<string, BoardRow & { at: number }>();
  for (const ev of events) {
    const t = (k: string) => ev.tags.find((x) => x[0] === k)?.[1];
    const pubkey = t("p");
    const score = Number(t("score"));
    if (!pubkey || !Number.isFinite(score)) continue;
    const prev = byPlayer.get(pubkey);
    if (prev && prev.at >= ev.created_at) continue;
    byPlayer.set(pubkey, {
      name: (t("name") || "???").slice(0, 3), score, stage: t("stage") || "?", pubkey,
      guest: t("guest") === "1", boosted: !!t("boosts"), supporter: false, at: ev.created_at,
    });
  }
  const rows = [...byPlayer.values()].sort((a, b) => b.score - a.score).slice(0, limit);
  try {
    // players who have zapped the game get a + (checked against the zap service's signature)
    const { supporters } = await import("./zaps.js");
    const sup = await supporters(rows.map((r) => r.pubkey));
    for (const r of rows) r.supporter = sup.has(r.pubkey);
  } catch { /* the board still works without the marks */ }
  return rows;
}

// ---- sharing a new best as a note ------------------------------------------

/** the note text for a verified score (shown on screen before posting) */
export const bestNoteText = (score: number) => `I reached a score of ${score} on Dreadmoor`;

/** Publish a kind-1 note from the player, with a link to the game and its
icon attached (the image URL in the text, described by a NIP-92 imeta tag).
Returns how many relays took it. */
export async function shareBest(signer: Signer, score: number): Promise<number> {
  const game = new URL(".", location.href).href;
  const icon = new URL("icon-128.png", location.href).href;
  const ev = await signer.sign({
    kind: 1,
    created_at: Math.floor(Date.now() / 1000),
    tags: [["imeta", `url ${icon}`, "m image/png", "dim 128x128", "alt DREADMOOR game icon"]],
    content: `${bestNoteText(score)}\n${game}\n\n${icon}`,
  });
  pool ??= new SimplePool();
  const results = await Promise.allSettled(pool.publish(RELAYS, ev));
  return results.filter((r) => r.status === "fulfilled").length;
}
