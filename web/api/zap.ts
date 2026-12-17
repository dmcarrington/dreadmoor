/** Zap proxy: the browser can't always call a Lightning address's LNURL
endpoints (CORS), so the server does it, only for the game's own address.

GET  /api/zap  -> { enabled, nostrPubkey, minSendable, maxSendable }
POST /api/zap  body { zapRequest } (kind 9734, signed by the player) -> { pr } */
import { verifyEvent, type Event } from "nostr-tools/pure";
import { lnurlpUrl, type LnurlPay } from "../src/zap-verify.js";
import { GAME_PUBKEY, LIGHTNING_ADDRESS, ZAP_TAG, bolt11Msats, item } from "../src/scoreboard-config.js";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

let cached: { at: number; pay: LnurlPay } | null = null;

export async function lnurlPay(): Promise<LnurlPay> {
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.pay;
  const res = await fetch(lnurlpUrl(LIGHTNING_ADDRESS), { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`lightning address answered ${res.status}`);
  const pay = (await res.json()) as LnurlPay;
  if (!pay.callback || !pay.allowsNostr || !/^[0-9a-f]{64}$/.test(pay.nostrPubkey || "")) {
    throw new Error("lightning address does not support nostr zaps");
  }
  cached = { at: Date.now(), pay };
  return pay;
}

export async function GET() {
  if (!LIGHTNING_ADDRESS) return json(200, { enabled: false });
  try {
    const p = await lnurlPay();
    return json(200, { enabled: true, nostrPubkey: p.nostrPubkey, minSendable: p.minSendable, maxSendable: p.maxSendable });
  } catch (e) {
    return json(502, { enabled: false, error: String((e as Error).message) });
  }
}

export async function POST(req: Request) {
  if (!LIGHTNING_ADDRESS) return json(503, { error: "payments are not set up" });
  const body = await req.text();
  if (body.length > 20_000) return json(413, { error: "request too large" });
  let zr: Event;
  try {
    zr = JSON.parse(body).zapRequest;
  } catch {
    return json(400, { error: "bad request body" });
  }
  if (!zr || zr.kind !== 9734 || !verifyEvent(zr)) return json(400, { error: "bad zap request" });
  if (Math.abs(Date.now() / 1000 - zr.created_at) > 300) return json(400, { error: "zap request expired" });
  const t = (n: string) => zr.tags.find((x) => x[0] === n);
  if (t("p")?.[1] !== GAME_PUBKEY) return json(400, { error: "zap is not for the game" });
  const it = item(t(ZAP_TAG)?.[1] || "");
  if (!it) return json(400, { error: "unknown item" });
  const msats = Number(t("amount")?.[1]);
  if (!Number.isInteger(msats) || msats < (it.kind === "tip" ? 1000 : it.sats * 1000)) return json(400, { error: "amount too small" });

  let pay: LnurlPay;
  try {
    pay = await lnurlPay();
  } catch (e) {
    return json(502, { error: String((e as Error).message) });
  }
  if (msats < pay.minSendable || msats > pay.maxSendable) return json(400, { error: "amount outside the wallet's limits" });
  const url = new URL(pay.callback);
  url.searchParams.set("amount", String(msats));
  url.searchParams.set("nostr", JSON.stringify(zr));
  let out: { pr?: string; reason?: string };
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    out = await res.json();
  } catch {
    return json(502, { error: "the wallet did not answer" });
  }
  if (!out.pr) return json(502, { error: out.reason || "the wallet gave no invoice" });
  if (bolt11Msats(out.pr) !== msats) return json(502, { error: "invoice amount is wrong" });
  return json(200, { pr: out.pr, nostrPubkey: pay.nostrPubkey });
}
