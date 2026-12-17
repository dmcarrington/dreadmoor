/** Unified keyboard + gamepad input with hot-plugging and per-pad remapping.

Pads the browser recognises (mapping === "standard": Xbox, PlayStation and
most others on Chrome/Firefox) get the standard layout: A/Y jump, B/X/RB fire,
Start, Back/Select. Pads it does not recognise report raw buttons and axes in
an order that varies by pad and OS, so those are set up once on the pad setup
screen and the layout is saved per pad. Browsers only reveal a pad once a
button on it has been pressed. */

export const ACTIONS = ["left", "right", "up", "down", "jump", "fire", "start", "back"] as const;
export type Action = (typeof ACTIONS)[number];

const KEYS: Record<Action, string[]> = {
  left: ["ArrowLeft", "KeyA"],
  right: ["ArrowRight", "KeyD"],
  up: ["ArrowUp", "KeyW"],
  down: ["ArrowDown", "KeyS"],
  jump: ["KeyZ", "Space", "KeyK"],
  fire: ["KeyX", "ControlLeft", "ControlRight", "KeyJ"],
  start: ["Enter", "NumpadEnter"],
  back: ["Escape", "Backspace"],
};
const GAME_KEYS = new Set(Object.values(KEYS).flat());

const DEAD = 0.45;

// standard mapping button indices
const B = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, BACK: 8, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

/** One physical control: a button, an axis pushed one way from rest, or one
position of a hat switch reported as a single axis (DirectInput style). */
export type Bind =
  | { t: "b"; i: number }
  | { t: "a"; i: number; dir: 1 | -1; rest: number }
  | { t: "h"; i: number; v: number };
export type PadMap = Partial<Record<Action, Bind[]>>;

const MAPS_KEY = "dreadmoor.padmaps";

type Held = Record<Action, boolean>;

/** held actions packed into bits 0-7, in ACTIONS order (for run recordings) */
export function packHeld(h: Held): number {
  let m = 0;
  ACTIONS.forEach((a, i) => { if (h[a]) m |= 1 << i; });
  return m;
}

export function unpackHeld(m: number): Held {
  const h = none();
  ACTIONS.forEach((a, i) => { h[a] = !!(m & (1 << i)); });
  return h;
}
const none = (): Held => ({ left: false, right: false, up: false, down: false, jump: false, fire: false, start: false, back: false });

export function bindActive(p: Gamepad, b: Bind): boolean {
  if (b.t === "b") {
    const btn = p.buttons[b.i];
    return !!btn && (btn.pressed || btn.value > 0.5);
  }
  const v = p.axes[b.i];
  if (v === undefined) return false;
  if (b.t === "h") return Math.abs(v - b.v) < 0.1;
  return (v - b.rest) * b.dir > DEAD;
}

export class Input {
  held: Held = none();
  prev: Held = none();
  /** false while the pad setup screen is reading pads directly */
  padsEnabled = true;
  private keys = new Set<string>();
  private tapped = new Set<string>(); // went down since the last update
  private keyTaps = new Set<string>(); // any key code tapped since the last update
  private lastKeyTaps = new Set<string>();
  /** called on every key press / new pad button press, so audio can be unlocked */
  onActivity: (() => void) | null = null;
  private padPressed = false;
  private maps: Record<string, PadMap> = {};

  /** target null: headless (the score server feeds recorded input instead) */
  constructor(target: Window | null = window) {
    if (!target) return;
    try {
      this.maps = JSON.parse(localStorage.getItem(MAPS_KEY) || "{}");
    } catch {
      this.maps = {};
    }
    target.addEventListener("keydown", (e) => {
      if (GAME_KEYS.has(e.code) && !e.altKey && !e.metaKey && !e.ctrlKey) e.preventDefault();
      this.keys.add(e.code);
      this.tapped.add(e.code);
      if (!e.repeat) this.keyTaps.add(e.code);
      this.onActivity?.();
    });
    target.addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
    });
    target.addEventListener("blur", () => this.keys.clear());
  }

  // -- devices -----------------------------------------------------------
  pads(): Gamepad[] {
    if (typeof navigator === "undefined" || !navigator.getGamepads) return [];
    return navigator.getGamepads().filter((p): p is Gamepad => !!p && p.connected);
  }

  static padName(p: Gamepad) {
    return p.id.replace(/\(.*\)/g, "").replace(/\s+/g, " ").trim() || "GAMEPAD";
  }

  padNames(): string[] {
    return this.pads().map(Input.padName);
  }

  hasMap(p: Gamepad) {
    return !!this.maps[p.id];
  }

  /** a connected pad the browser can't lay out and that hasn't been set up */
  unknownPad(): Gamepad | null {
    return this.pads().find((p) => p.mapping !== "standard" && !this.hasMap(p)) ?? null;
  }

  setMap(p: Gamepad, map: PadMap) {
    this.maps[p.id] = map;
    try {
      localStorage.setItem(MAPS_KEY, JSON.stringify(this.maps));
    } catch {
      /* storage unavailable: the mapping lasts for this visit */
    }
  }

  /** key code tapped this frame (for screens that need raw keys) */
  keyTapped(code: string) {
    return this.lastKeyTaps.has(code);
  }

  // -- polling -----------------------------------------------------------
  update() {
    this.prev = this.held;
    const h = none();
    for (const a of ACTIONS) {
      h[a] = KEYS[a].some((k) => this.keys.has(k) || this.tapped.has(k));
    }
    this.tapped.clear();
    this.lastKeyTaps = this.keyTaps;
    this.keyTaps = new Set();
    let anyBtn = false;
    for (const p of this.pads()) {
      anyBtn ||= p.buttons.some((b) => b.pressed);
      if (!this.padsEnabled) continue;
      const map = this.maps[p.id];
      if (map) this.pollMapped(p, map, h);
      else if (p.mapping === "standard") this.pollStandard(p, h);
      else this.pollRaw(p, h);
    }
    if (anyBtn && !this.padPressed) this.onActivity?.();
    this.padPressed = anyBtn;
    this.held = h;
  }

  private stick(p: Gamepad, h: Held) {
    if (p.axes.length < 2) return;
    const [ax, ay] = p.axes;
    h.left ||= ax < -DEAD;
    h.right ||= ax > DEAD;
    h.up ||= ay < -DEAD;
    h.down ||= ay > DEAD;
  }

  private pollMapped(p: Gamepad, map: PadMap, h: Held) {
    for (const a of ACTIONS) {
      const binds = map[a];
      if (binds) h[a] ||= binds.some((b) => bindActive(p, b));
    }
    // the left stick is axes 0/1 on every pad; keep it unless set up otherwise
    const axisBound = Object.values(map).some((bs) => bs?.some((b) => b.t !== "b" && b.i < 2));
    if (!axisBound) this.stick(p, h);
  }

  private pollStandard(p: Gamepad, h: Held) {
    const b = (i: number) => !!p.buttons[i]?.pressed;
    this.stick(p, h);
    h.left ||= b(B.LEFT);
    h.right ||= b(B.RIGHT);
    h.up ||= b(B.UP);
    h.down ||= b(B.DOWN);
    h.jump ||= b(B.A) || b(B.Y);
    h.fire ||= b(B.B) || b(B.X) || b(B.RB);
    h.start ||= b(B.START);
    h.back ||= b(B.BACK);
  }

  /** best guess before a pad is set up: same as the desktop build's raw fallback */
  private pollRaw(p: Gamepad, h: Held) {
    this.stick(p, h);
    const btn = (...ids: number[]) => ids.some((i) => !!p.buttons[i]?.pressed);
    h.jump ||= btn(0, 3);
    h.fire ||= btn(1, 2, 5);
    h.start ||= btn(7, 9);
    h.back ||= btn(6, 8);
  }

  // -- queries -----------------------------------------------------------
  down(a: Action) {
    return this.held[a];
  }

  pressed(a: Action) {
    return this.held[a] && !this.prev[a];
  }

  anyPressed() {
    return this.pressed("jump") || this.pressed("fire") || this.pressed("start");
  }

  dirX() {
    return (this.held.right ? 1 : 0) - (this.held.left ? 1 : 0);
  }
}
