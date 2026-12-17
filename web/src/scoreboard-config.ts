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
