/** Score server: replays a submitted run and, if the score is genuine,
publishes it to Nostr signed with the game's key.

POST /api/score
  Authorization: Nostr <base64 NIP-98 event>   (signed by the player)
  body: { run: RunPayload, name: "ABC", guest: boolean }

The NIP-98 event proves which pubkey is submitting and binds the request
body (payload hash), URL and time. The game never trusts the client's score:
it re-runs the recorded inputs through the same game code. */
import { finalizeEvent, getPublicKey, verifyEvent, type Event } from "nostr-tools/pure";
import { SimplePool } from "nostr-tools/pool";
import { replayRun, type RunPayload } from "../src/replay.js";
import { GAME_PUBKEY, NAME_RE, RELAYS, SCORE_KIND, SCORE_TAG, bestD } from "../src/scoreboard-config.js";
import { checkReceipt } from "../src/zap-verify.js";
import { lnurlPay } from "./zap.js";

export const config = { maxDuration: 60 };

const MAX_BODY = 2_000_000;
const MAX_CONTENT = 60_000; // keep score events small enough for public relays
const AUTH_WINDOW = 120; // seconds of clock skew allowed

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

function hexToBytes(hex: string): Uint8Array {
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error("DREADMOOR_GAME_SECRET must be 64 hex characters");
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function sha256hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

const tag = (ev: Event, name: string) => ev.tags.find((t) => t[0] === name)?.[1];

/** NIP-98 HTTP auth: returns the player's pubkey or an error message */
async function checkAuth(req: Request, body: string): Promise<{ pubkey: string } | { error: string }> {
  const h = req.headers.get("authorization") || "";
  if (!h.startsWith("Nostr ")) return { error: "missing Nostr authorization" };
  let ev: Event;
  try {
    ev = JSON.parse(atob(h.slice(6).trim()));
  } catch {
    return { error: "unreadable authorization event" };
  }
  if (!ev || ev.kind !== 27235 || !verifyEvent(ev)) return { error: "invalid authorization signature" };
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - ev.created_at) > AUTH_WINDOW) return { error: "authorization expired" };
  if ((tag(ev, "method") || "").toUpperCase() !== "POST") return { error: "authorization is for another method" };
  let u: URL;
  try {
    u = new URL(tag(ev, "u") || "");
  } catch {
    return { error: "authorization has no url" };
  }
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || new URL(req.url).host;
  if (u.pathname !== new URL(req.url).pathname || (host && u.host !== host)) return { error: "authorization is for another url" };
  if (tag(ev, "payload") !== (await sha256hex(body))) return { error: "authorization does not match the request body" };
  return { pubkey: ev.pubkey };
}

export async function GET() {
  return json(200, { pubkey: GAME_PUBKEY, relays: RELAYS, kind: SCORE_KIND });
}

export async function POST(req: Request) {
  const secret = process.env.DREADMOOR_GAME_SECRET;
  if (!secret) return json(503, { error: "score server is not configured" });
  const sk = hexToBytes(secret);
  if (getPublicKey(sk) !== GAME_PUBKEY) return json(503, { error: "score server key does not match the game" });

  const body = await req.text();
  if (body.length > MAX_BODY) return json(413, { error: "run too large" });
  const auth = await checkAuth(req, body);
  if ("error" in auth) return json(401, { error: auth.error });

  let run: RunPayload, name: string, guest: boolean;
  try {
    const b = JSON.parse(body);
    run = b.run;
    name = String(b.name);
    guest = !!b.guest;
  } catch {
    return json(400, { error: "bad request body" });
  }
  if (!NAME_RE.test(name)) return json(400, { error: "bad initials" });
  if (!run || typeof run.inputs !== "string") return json(400, { error: "missing run" });

  const result = replayRun(run);
  if (!result.ok) return json(422, { error: "run rejected: " + result.reason });
  if (result.score <= 0) return json(422, { error: "nothing to post" });

  const pool = new SimplePool();
  try {
    // boosts must be paid for: a zap receipt from this player, for this boost, for this seed
    const boosts = run.boosts ?? [];
    if (boosts.length) {
      const ids = (run.receipts ?? []).filter((x) => typeof x === "string" && /^[0-9a-f]{64}$/.test(x)).slice(0, 8);
      let zapper: string;
      try {
        zapper = (await lnurlPay()).nostrPubkey!;
      } catch {
        return json(503, { error: "cannot check boost payments right now" });
      }
      const receipts = ids.length ? await pool.querySync(RELAYS, { ids, kinds: [9735] }, { maxWait: 4000 }) : [];
      const paid = new Set(
        receipts
          .map((r) => checkReceipt(r, zapper))
          .filter((p) => p && p.buyer === auth.pubkey && p.seed === run.seed)
          .map((p) => p!.itemId),
      );
      const unpaid = boosts.filter((b) => !paid.has(b));
      if (unpaid.length) return json(402, { error: "boost not paid for: " + unpaid.join(", ") });
    }
    const d = bestD(auth.pubkey);
    const existing = await pool.querySync(RELAYS, { kinds: [SCORE_KIND], authors: [GAME_PUBKEY], "#d": [d] }, { maxWait: 3000 });
    const best = Math.max(0, ...existing.map((e) => Number(tag(e, "score")) || 0));
    if (best >= result.score) {
      return json(200, { ok: true, improved: false, score: result.score, best });
    }
    const replayHash = await sha256hex(run.inputs);
    const content = JSON.stringify({ run });
    const tags = [
      ["d", d],
      ["t", SCORE_TAG],
      ["p", auth.pubkey],
      ["score", String(result.score)],
      ["stage", result.label],
      ["name", name],
      ["replay", replayHash],
      ["alt", `DREADMOOR high score: ${result.score} (stage ${result.label})`],
    ];
    if (guest) tags.push(["guest", "1"]);
    if (boosts.length) tags.push(["boosts", boosts.map((b) => b.replace("boost:", "")).join(",")]);
    const event = finalizeEvent(
      { kind: SCORE_KIND, created_at: Math.floor(Date.now() / 1000), tags, content: content.length <= MAX_CONTENT ? content : "" },
      sk,
    );
    const results = await Promise.allSettled(pool.publish(RELAYS, event));
    const published = results.filter((r) => r.status === "fulfilled").length;
    if (!published) return json(502, { error: "no relay accepted the score", event });
    return json(200, { ok: true, improved: true, score: result.score, best: result.score, published, event });
  } finally {
    pool.close(RELAYS);
  }
}
