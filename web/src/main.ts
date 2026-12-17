import { Assets } from "./assets.js";
import { SCREEN_H, SCREEN_W } from "./config.js";
import { Game } from "./game.js";
import * as screens from "./screens.js";
import { online, warmBoard } from "./screens-online.js";
import { applySavedSkin } from "./screens-shop.js";
import { paymentsInfo } from "./zaps.js";

const stage = document.getElementById("stage") as HTMLDivElement;
const cv = document.getElementById("screen") as HTMLCanvasElement;
cv.width = SCREEN_W;
cv.height = SCREEN_H;
const ctx = cv.getContext("2d", { alpha: false })!;
ctx.imageSmoothingEnabled = false;

/** Integer scaling in a window (crisp pixels), fill-to-fit in fullscreen. */
function fit() {
  const w = window.innerWidth, h = window.innerHeight;
  let s = Math.min(w / SCREEN_W, h / SCREEN_H);
  if (!document.fullscreenElement && s >= 1) s = Math.floor(s);
  cv.style.width = `${Math.floor(SCREEN_W * s)}px`;
  cv.style.height = `${Math.floor(SCREEN_H * s)}px`;
}
window.addEventListener("resize", fit);
document.addEventListener("fullscreenchange", fit);
fit();

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else stage.requestFullscreen?.().catch(() => {});
}

/** Keep the screen awake while the game is visible. Gamepad input goes
straight to the browser, so the desktop never sees it and would otherwise
start the screensaver mid-game (the desktop build gets this from SDL). */
function keepAwake() {
  type Sentinel = { released: boolean; addEventListener(t: "release", f: () => void): void };
  const wl = (navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<Sentinel> } }).wakeLock;
  if (!wl) return;
  let lock: Sentinel | null = null;
  let pending = false;
  const acquire = () => {
    if (document.visibilityState !== "visible" || pending || (lock && !lock.released)) return;
    pending = true;
    wl.request("screen")
      .then((l) => {
        lock = l;
        l.addEventListener("release", () => { lock = null; });
      })
      .catch(() => { /* not allowed right now: retried on the next interaction */ })
      .finally(() => { pending = false; });
  };
  acquire();
  document.addEventListener("visibilitychange", acquire);
  // some browsers only grant it after an interaction; retry on input and now and then
  window.addEventListener("keydown", acquire);
  window.addEventListener("pointerdown", acquire);
  window.addEventListener("gamepadconnected", acquire);
  setInterval(acquire, 30000);
}

async function boot() {
  keepAwake();
  const assets = new Assets();
  await assets.load(import.meta.env.BASE_URL);
  const game = new Game(assets, ctx);
  game.online = online;
  warmBoard();
  applySavedSkin(game);
  void paymentsInfo(); // opens the shop once the server says payments work
  // handy for debugging, the test harness and future integrations
  (window as unknown as { dreadmoor: unknown }).dreadmoor = { game, screens };

  window.addEventListener("keydown", (e) => {
    if (e.repeat) return;
    if (e.code === "F11" || (e.code === "Enter" && e.altKey)) {
      e.preventDefault();
      toggleFullscreen();
    } else if (e.code === "KeyM") {
      game.audio.toggleMusic();
    } else if (e.code === "KeyN") {
      game.audio.sfxOn = !game.audio.sfxOn;
    }
  });
  stage.addEventListener("pointerdown", () => game.audio.unlock());
  cv.addEventListener("dblclick", toggleFullscreen);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) game.autoPause();
  });
  window.addEventListener("blur", () => game.autoPause());
  document.getElementById("loading")?.remove();
  game.run();
}

boot().catch((err) => {
  const el = document.getElementById("loading");
  if (el) el.textContent = "FAILED TO LOAD: " + String(err);
  console.error(err);
});
