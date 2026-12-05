# Roof Skater — TikTok LIVE Game

Rooftop skate parkour across 50 levels at golden hour. The skater
auto-runs (streamer SPACE/click ollie pre-empts the auto-pilot);
chat pushes the skater back, knocks them down with gusts, or saves
them. Reach each level's glowing finish pad; beat level 50 to win.

## How to play (viewers)

- **💬 Comment `SKATE`** — join the crew rail on screen.
- **💬 Comment `SAVE`** — during a fall, rescue the skater (once per
  viewer per level, no life lost).
- **🎁 Small gift** — 💨 push the skater back a short distance.
- **🎁 Medium gift** — 💥 knockdown gust: the skater stumbles, and
  stumbling into a gap means a fall.
- **🎁 Large gift** — 🛟 save: +1 life, or a rigged safety net when
  lives are full; mid-fall it rescues instantly.
- **❤️ Likes** — every 50 likes: +10% speed for 3s.
- **➕ Follow** — a cheering crowd member joins the rooftops.
  **🔁 Share** — confetti. **Join** — crew prompt.

Falling costs 1 of 3 lives and respawns at the last checkpoint;
losing all 3 ends the run and the level restarts with fresh lives.

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Comment `SKATE` | Join crew rail | Avatar shown |
| Comment `SAVE` | Rescue during a fall | Once/viewer/level |
| Like (per 50) | +10% speed, 3s | Batched |
| Gift small | 💨 Push back | `giftFlip` swaps small/large |
| Gift medium | 💥 Knockdown stumble | Cooldowns; chill mode = boost |
| Gift large | 🛟 +1 life / safety net / rescue | Never dropped |
| Follow | Rooftop crowd member | |
| Share | Confetti | Visual only |
| Join (room entry) | — | SKATE prompt |
| Streamer SPACE/click | Ollie | Always pre-empts auto-pilot |

All values are suggested defaults (not stated on the source page)
and editable in `SETTINGS` at the top of `game.js`.

## The run loop

Level card → auto-run across rooftops with gaps, AC units, vents and
billboards → finish pad → LEVEL CLEAR with time and best time →
next level, gaps widening as levels climb → level 50 clear triggers
the champion ceremony, then a fresh run. HUD: level X/50, lives as
hearts, run timer, safety-net state, level progress bar, crew rail,
top savers, top saboteurs, roof feed. The viewer behind each
push/knock/save is named in the feed, the moment line, and as a
badge over the skater.

Empty room: the auto-pilot skates cleanly (`autoJumpMs: 0` makes it
streamer-jump-only; gifts never trigger the fallback).

## Edge cases

- **Spam** — knockdowns have a per-viewer cooldown and a global cap
  so the skater is never stun-locked; a blocked knockdown gift
  converts to a push instead of dropping.
- **Chill mode** — `chillMode: true` turns knockdown gusts into
  cheers + a speed boost.
- **Push into a gap** — the skater stops at the edge, not the void.
- **Disconnect** — the run freezes; best times persist.
- **Fall penalty** — checkpoint respawn or full level restart
  (`fallPenalty`).

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: starting level, lives,
course length/speed, gift mapping (`giftFlip` swaps push/save),
knockdown length and cooldowns, chill mode, likes-per-boost, fall
penalty, auto-pilot on/off. SPACE/click = jump, **R** = reset.

## How to test

```bash
bash tests/run-all.sh 092-roof-skater
```

Or open `http://127.0.0.1:8901/games/092-roof-skater/?sim=1` and use
the simulator panel (SPACE jumps).

## Test sequence (`tests/sequences/092-roof-skater.json`)

Join, two SKATE crew joins, follow crowd member, medium-gift
knockdown timed into the first gap → fall → `SAVE` rescue, small
push-back, 50-like boost, share confetti, large-gift safety net,
level 49 clear, level 50 run with a second save gift — ending in
the level-50 champion ceremony.

## Judgment calls

- **Gift mapping / lives / fall penalty** are the prompt's suggested
  defaults as editable settings. `giftFlip: true` swaps the small
  and large jobs (small = save, large = push) if the room prefers
  cheap saves.
- **Large gift at full lives** rigs a safety net instead of wasting
  the gift; a cooldown-blocked knockdown becomes a push.
- **Test scale**: starts at level 49 (real: 1) with short courses
  and 0.9s level cards (real: 5s) so the harness falls, gets saved,
  clears 49 and 50, and reaches the win screen; real values are in
  the settings comments.

## Deviation from the prompt

The prompt suggests 3D parkour in Unity/Godot with a chase camera.
This build is a **canvas side-view stand-in** in the same spirit and
native to 9:16: parallax golden-hour skyline, rooftop segments with
real gaps and jump physics, obstacles, checkpoints, finish pad,
crowd, safety net, and a motion trail — no external assets, fully
offline.
