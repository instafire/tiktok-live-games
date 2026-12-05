# TikTok LIVE Games

120 TikTok LIVE games as standalone web games, including two originals in
studied live formats: 119 Mya's Ice Cream Cart (interactive tycoon) and
120 Mya's Driving School (comment-judging licence review). Each game is a
1080×1920 (9:16) page meant to run as an OBS / TikTok LIVE Studio browser
source. Zero backend, zero live TikTok connection out of the box — games run
on simulated events, with a documented hook for a real connector (see
`docs/CONNECTOR.md`).

## Layout

```
engine/         shared engine (tiklive.js + tiklive.css) — event bus, gift tiers,
                viewer identity, stage scaling, HUD helpers, action queue,
                rate limiting, like batching, simulator, persistence, audio
                scenes.js + scenes.css render atmosphere and event effects
                scene-profiles.js configures each game's surface and colors
games/          one folder per game: 001-team-clash, 002-vault-vacuum, ...
                each with index.html, game.js, style.css, README.md
tests/          Playwright harness (harness.mjs), run-all.sh, sequences,
                screenshots/
docs/           CONNECTOR.md — how a real TikTok LIVE connector plugs in
PROGRESS.md     status table for all 120 games
```

## Run a game

Serve the project root over HTTP (plain `file://` works for the page, but
HTTP is what OBS and the tests use):

```bash
cd tiktok-live-games
python3 -m http.server 8901
# open http://127.0.0.1:8901/games/001-team-clash/
```

Add `?sim=1` to the URL for the simulator dev panel: inject comments,
likes, gifts of each tier, follows, shares, joins, disconnect/reconnect,
and run the demo sequence by hand.

In OBS: add a Browser Source pointing at the game URL, 1080×1920.

## Test a game

```bash
bash tests/run-all.sh            # every game
bash tests/run-all.sh 001-team-clash   # one game
node tests/harness.mjs 001-team-clash
```

The harness loads the page headless at 1080×1920, fails on ANY console
error or page error, injects the game's scripted event sequence
(`tests/sequences/<slug>.json`, or a generic sequence if absent), asserts
the game state actually changed (`window.__tiklive.state()` before vs
after), and saves a screenshot to `tests/screenshots/<slug>.png`.

## Build a new game

1. Read an existing game plus `docs/CONNECTOR.md` to learn the shared
   platform architecture.
2. Create `games/NNN-slug/` with `index.html`, `game.js`, `style.css`,
   `README.md`. Load `../../engine/tiklive.css` and
   `../../engine/tiklive.js` first, then your own files.
3. Register with `TikLive.registerGame('<slug>', { getState, settings, reset })`
   and build all logic on `TikLive.on(...)` handlers. Use the engine for
   everything common (tiers, avatars, HUD, queue, cooldowns, like batching,
   persistence, audio). Game code holds only that game's logic and art.
4. Art is CSS/canvas-drawn only — no external images, no hotlinked assets,
   everything works offline. For shared scene effects, add a profile with
   the game ID, scene selector, motif, two colors and the free event you
   want to acknowledge. Load the scene stylesheet and scripts in the same
   order as the existing games. Keep scoring feedback in the game code.
5. Write `tests/sequences/<slug>.json` covering the game's real mechanics
   (join keyword, a gift of each tier, likes, comment, share/follow).
6. Run the harness on your game until it PASSes, then update PROGRESS.md.

## Rules

- Complete runnable code. No stubs, no TODOs, no placeholders, no lorem text.
- Every game loads with zero console errors and passes the harness.
- Suggested defaults from prompts (where the source page didn't state a
  value) are implemented as editable settings at the top of `game.js`.
