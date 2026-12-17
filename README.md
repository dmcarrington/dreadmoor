# DREADMOOR

A fiendishly hard horror platformer in the spirit of the late-80s arcade
knight-versus-the-undead games, rendered at Atari ST low resolution
(320×200, 9-bit palette) with procedurally synthesised YM2149-style chip
sound. Everything is original: sprites are hand-drawn character maps in
`assets.py`, and every sound and tune is generated at start-up by `audio.py`.

## Run it

```sh
uv run dreadmoor              # windowed, scales to fit your screen
uv run dreadmoor --fullscreen # or press F11 / Alt+Enter at any time
uv run dreadmoor --mute
```

Install it as a normal command with `uv tool install .`, then run `dreadmoor`.

Requires Python 3.12+ and `pygame-ce` (installed by uv). Tested on Linux.

### Application menu entry

```sh
tools/install-desktop.sh            # adds DREADMOOR (with icon) to your app launcher
tools/install-desktop.sh --remove   # takes it out again
```

This writes `~/.local/share/applications/dreadmoor.desktop` and installs the
icon at every standard size under `~/.local/share/icons/hicolor/`. The entry
runs the game straight from this checkout, so re-run the script if you move
the folder. The icon is pixel art drawn from the game's own sprites
(`make_app_icon()` in `assets.py`); `tools/make_icon.py` renders it into
`data/icons/`.

## Play it in a browser

`web/` is a TypeScript + Canvas port of the same game, with the same rules,
levels, art and music. It runs entirely client-side, so the build is a folder
of static files you can host anywhere.

```sh
cd web
npm install
npm run dev       # http://localhost:5173
npm run build     # static site in web/dist/ (relative paths, works from any sub-path)
```

Keyboard and gamepad both work. Browsers only allow sound after a click or
key press on the page (a gamepad button doesn't count), so the first screen
asks for one. Browsers also only reveal a gamepad once a button on it is
pressed. Pads the browser recognises (Xbox, PlayStation, most 8BitDo) use the
standard layout below. A pad it doesn't recognise (it reports raw buttons
whose order varies by pad and OS, e.g. a GameSir in Bluetooth HID mode) gets a
one-time **pad setup** screen: press each control when asked, and the layout
is saved for that pad in the browser. Press C on the title screen to set a pad
up again. F11 / Alt+Enter or a double-click toggles fullscreen. High scores
live in the browser's localStorage.

The pixel art, tiles, backdrops, logo, levels, weapon table and music scores
are baked from the Python sources by `tools/export_web.py`. Run it again
after changing any of them (`npm run assets` from `web/`). The baked files in
`web/public/assets/` and `web/src/generated/` are committed, so building the
web version needs only Node. The game logic (`entities`, `bosses`, `world`,
`screens`) and the chip synth are hand-ported to `web/src/`. Change both
versions when you change a rule.

### Nostr scoreboard

The web version also has a global board on Nostr. After a game over the
player enters initials and is asked **POST YOUR SCORE?** Nothing is posted
unless they pick YES. The run is signed with a NIP-07 browser extension
(Alby, nos2x, …) if there is one, or otherwise with a guest key kept in the
browser.

Scores are checked on the server, not taken on trust. Each credit is recorded
as a random seed plus the held buttons on every 60 Hz frame. It is sent to
`web/api/score.ts` (a Vercel function), authenticated with NIP-98 HTTP auth.
The server replays the inputs through the same game code (`src/replay.ts`),
which is deterministic: seeded RNG, its own `sin`, no `Math.random` in the
rules. The run must reach game over with exactly the claimed score.

If the score beats that player's best, the server publishes a NIP-78 event
(kind 30078, `d = dreadmoor:best:<player pubkey>`) signed by the **game's**
key, with the recording in the content so anyone can re-check it. The board
(the attract loop and `fetchBoard()`) only counts events by that key.

- Game pubkey: `npub13xvh4n0ldd7nw4qdqcj9m2d99jc4mgcmxk0svncgcjw5vgqcr8usy7tzv8`,
  set in `src/scoreboard-config.ts` (or `VITE_GAME_PUBKEY`).
- The secret key is the Vercel environment variable `DREADMOOR_GAME_SECRET`
  (64 hex characters). Locally it lives in `web/.env.game-key.local`, which is
  git-ignored. Never commit it.
- Relays: damus, nos.lol, primal, nostr.band (override with `VITE_RELAYS`).

Local development with the score server:

```sh
cd web
npm run dev:api                                     # score server on :8787
DREADMOOR_API=http://localhost:8787 npm run dev     # proxies /api to it
```

Set `VITE_RELAYS=ws://localhost:7777` on both commands to use a local test
relay instead of the public ones.

### Payments (Lightning zaps)

Payments are NIP-57 zaps to the game's Nostr key, paid to a Lightning address
that supports Nostr zaps. Each purchase is a public zap receipt, and the
receipt is the proof of payment. No database is needed, and purchases can be
restored on another device that uses the same key.

| Item | Price | Checked by |
| --- | --- | --- |
| Continue after game over | 21 sats | the browser (the zap receipt, or the WebLN payment preimage) |
| Tip (21 / 100 / 1000 / 5000) | any | the browser. Tippers get a heart (`#`) on the board |
| Gilded / Emerald / Shadow armour | 210 sats each | the browser, kept for every run |
| +2 knights, dagger start | 50 sats each | the score server. They apply to the next credit only, and the run is marked `+` on the board |

The shop opens from the title screen with S, or Back on a pad. A purchase
works like this:

1. The player's key (extension or guest) signs a zap request tagged
   `["dreadmoor", item, seed?]`.
2. `web/api/zap.ts` gets the invoice from the Lightning address. It goes
   through the server because of CORS, and only for that address.
3. The player pays with WebLN, or with the QR code on screen.
4. The game waits for the zap receipt on the relays. It accepts the receipt
   only if it is signed by the address's zap service (`nostrPubkey`), the
   amount is right, and the player's own zap request is inside it.

A boost is bought for a seed chosen in advance. The score server accepts a
boosted run only with a receipt from that player, for that boost and that
seed.

Set `VITE_LIGHTNING_ADDRESS` (a zap-capable Lightning address) for the build **and**
the functions. On Vercel, one project environment variable covers both.
Without it the shop is hidden and continues stay free. Prices are in
`SHOP` in `src/scoreboard-config.ts`.

## Controls

| Action | Keyboard | Gamepad |
|---|---|---|
| Move / climb / crouch | Arrows or WASD | D-pad or left stick |
| Jump | Z, Space, K | A (or Y) |
| Throw weapon | X, Ctrl, J | B, X or RB |
| Start / pause | Enter | Start |
| Back / quit to title (from pause) | Esc | Back / Select |
| Fullscreen | F11, Alt+Enter | |
| Music / effects on-off | M / N | |

Gamepads hot-plug. Any pad in SDL's controller database (Xbox, PlayStation,
8BitDo, Switch Pro and most others) uses the standard layout. Unknown pads fall
back to raw joystick mapping: button 0 jumps, buttons 1 and 2 fire, button 7
or 9 is start.

## The rules (no mercy)

- **One hit takes your armour, the second kills you.** Armour turns up in chests.
- **Jumps are committed.** Once you leave the ground you can't steer, and
  walking off a ledge drops you straight down.
- **Throwing on the ground roots you to the spot** for a moment.
- Pits, bogs and spikes are instant death, armour or not. Getting knocked back
  into one counts.
- **3 knights. One checkpoint per stage** (the banner halfway). Dying sends you
  back to it with fresh armour, but you lose your weapon and get the lance back.
- 3:00 per stage. The time left at the end is paid out as a bonus.
- Extra knight at 20,000 points, then every 50,000.
- Beat the third stage and the curse starts again from stage 1: faster
  enemies, tougher bosses and more spit.
- Continuing resets your score to zero and restarts the current stage. A paid
  continue (web version) starts from the checkpoint if you had reached it. The
  high score table only remembers honest runs.

## Weapons

Weapons drop from chests and some enemies. Touching one swaps it in, so be
careful what you walk into.

| Weapon | Strengths | Weaknesses |
|---|---|---|
| **Lance** | Straight, fast, reliable all-rounder | Only 2 on screen, medium damage |
| **Dagger** | Fastest rate of fire, 3 on screen | Weakest hit, short range |
| **Axe** | Highest damage, pierces lines of enemies, arcs up into fliers, smashes enemy shots | Slow, one at a time, sails over low enemies right in front of you |
| **Torch** | Leaves a fire on the ground that keeps burning anything that walks or rises through it | Short lob, useless against fliers, wasted over pits |
| **Sickle** | Comes back to you, hits on the way out and back, smashes enemy shots | Short range, one at a time |

Gravestones are solid. You can stand on them, and they stop your shots as well
as the enemies'.

## Enemies and bosses

- **Zombies / ghouls** claw out of the ground around you and shamble about,
  then sink back into the earth.
- **Man-eating plants** are rooted in place and spit seeds in an arc. In the
  Mire they spit three at a time.
- **Carrion crows** wait on gravestones and swoop as you pass underneath.
- **Bats** hang from the chapel roof and flutter after you.
- **Stage 1: The Bone Warden.** Lobs bones, then leaps and slams the ground.
- **Stage 2: Mother Maw.** Can only be hurt in the mouth while it is open.
  Watch the ground for the green glint that comes just before her thorn vines.
- **Stage 3: The Pale Abbot.** Teleports, sends homing skulls and calls down
  hellfire. He can only be hurt while solid.

## High scores

The arcade-style top-ten table is saved in
`~/.local/share/dreadmoor/hiscores.json` (honours `XDG_DATA_HOME`). Rendered
music is cached in `~/.cache/dreadmoor/`.

## Development

```sh
uv run python tools/mechanics.py          # headless checks: ladders, logs, pits, weapons, initials
uv run python tools/autoplay.py OUTDIR    # bot plays all stages and saves screenshots
```

Both run headless (`SDL_VIDEODRIVER=dummy`). Point `XDG_DATA_HOME` at a temp
directory so test runs don't write to your real high-score table.

| Module | Contents |
|---|---|
| `config.py` | Resolution, physics, rules, palette |
| `assets.py` | Sprite maps, bitmap font, procedural tiles and parallax backdrops |
| `audio.py` | SFX synth and the three-voice music tracker |
| `controls.py` | Keyboard and gamepad input |
| `levels.py` | Stage layouts (builder API) |
| `entities.py` | Knight, weapons, enemies, pickups |
| `bosses.py` | The three bosses |
| `world.py` | A stage in play: spawning, collisions, camera, HUD |
| `screens.py` | Attract mode, high scores, initials entry, continue, ending |

The web port in `web/src/` mirrors these modules one-to-one (`input.ts` for
`controls.py`, `game.ts` for `__init__.py`). `scores.ts` defines a
`ScoreStore` interface, so a shared scoreboard can replace the local one.
