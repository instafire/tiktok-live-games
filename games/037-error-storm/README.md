# Error Storm — TikTok LIVE Game

A desktop-chaos game: viewers' gifts flood the streamer's fake desktop
with classic error windows, and the streamer must click **Close** on
every one before the timer runs out. The chat is the antagonist — the
opposite of most games in this set.

## How to play

- **🎁 Gift** — spawns error windows: small = 1, medium = 3,
  large = 5 **plus one boss window** that needs 3 clicks (its Close
  button jumps sideways on each non-final click).
- **❤️ Likes** — every 50 likes spawns 1 window (at most 1 per 5s).
- **🔁 Share** — +2 windows. **➕ Follow** — +1 window titled
  "New follower!".
- **💬 Comment** — no game effect by default (`commentMoreEnabled`
  is off; turn it on and a `MORE` comment from a viewer who already
  gifted adds +1 window, once per viewer per round).
- **Streamer click on Close** — closes that window (the only way
  windows disappear). Clicking a window body only shakes it.
- Each window's title bar shows the gifter's name and photo, plus a
  funny, safe error message from a configurable list.

## The loop

Round starts with a clean desktop (first gift auto-starts round 1;
there is also a START button) → gifts/likes spawn overlapping
windows, burying Close buttons → streamer clicks them away → timer
ends: zero windows = round survived, 10s breather, next round with a
faster ambient drip → windows remain = game over screen with stats.
Score = windows closed + rounds survived. The top "storm bringers"
(gifters who spawned the most windows) are listed on screen.

## Caps, queues and edge cases

- **Global cap 40 windows** — excess spawns queue and appear as
  space frees when windows are closed.
- **Ambient mode** — 1 window per 10s when idle, so the streamer can
  demo alone. Ambient spawns never cause a game over: the timer only
  runs inside a started round. Mid-round the storm also drips ambient
  windows, and the drip gets 20% faster per round survived.
- **Disconnect** — timer and spawning pause; the engine queues live
  events and replays them on reconnect.
- **Spawn ding throttled** to one per 300ms; alarm in the last 10s.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: round length,
breather, windows per gift tier, boss on/off and click count, like /
share / follow rules, ambient interval and ramp, drift on/off, the
error-message list, and the `MORE` comment rule. On screen: START,
PAUSE and RESET buttons. The game runs in the streamer's own local
window for clicking; the OBS browser-source mirror shows the same
state (display-only).

## How to test

```bash
bash tests/run-all.sh 037-error-storm
```

Or open `http://127.0.0.1:8901/games/037-error-storm/?sim=1`
and use the simulator panel.

Click-to-close cannot be exercised by the harness (it only injects
events), so it is verified manually in the sim view: use the console
hook `window.__errorStormCloseOne()`, which closes the topmost window
through the exact same code path as a real Close-button click (a boss
window takes 3 calls, like 3 clicks), or click the Close buttons
directly in the local window.

## Test sequence (`tests/sequences/037-error-storm.json`)

Covers: join (no effect), small / medium / large gifts (1 / 3 /
5+Boss windows), two 50-like bursts 5.2s apart (both spawn — the
5s like cap is respected), share (+2), follow (+1 "new follower"),
a second medium and a large gift that push the screen past the
40-window cap (excess spawns queue), a `MORE` comment (no effect —
rule off by default), and a final gift after the 20s round timer
expires with windows open, exercising the game-over screen. The
harness asserts game state changes after the sequence (windows open,
queued, total spawned, rounds, score).

## Judgment calls (decided for this build)

- **Round length is 20 seconds** (`SETTINGS.roundLengthMs: 20000`)
  — deliberately short so the test harness can reach a round end.
  For a real live stream, set it to `60 * 1000` (60 seconds, the
  prompt's suggested default).
- **"Faster spawn rate" per round** is implemented as a faster
  ambient drip mid-round (interval × 0.8 per round survived). Gift
  tier counts stay exact so the tier table remains honest.
- **Round-start clean desktop** applies to a fresh game (idle or
  after game over). Between survived rounds, windows spawned during
  the breather carry into the next round.
- **Boss windows** need 3 clicks, with the Close button drifting
  sideways inside its title bar on each non-final click (the prompt
  offered "3 clicks (or a moving Close button)" — this build does
  both, and `bossCloseDrifts` flips the drift off).

## Deviation from the prompt

None in mechanics. The "desktop" is a CSS-drawn wallpaper, taskbar
and desktop icons (no real OS), and error windows are DOM elements —
the natural web fit the prompt itself recommends.
