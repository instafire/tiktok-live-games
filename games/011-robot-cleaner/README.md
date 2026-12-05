# Robot Cleaner — TikTok LIVE Game

A robot vacuum cleans a supermarket floor on its own while the chat sends
it helpers — or jams it with mud, trash rain and socks. Reach 0 dirt to
win the floor; a fresh, dirtier floor spawns.

## How to play (viewers)

- **💬 Comment (any text)** — drops a crumbs spot with your name on the
  floor. One crumbs spot per viewer per 60 s. When the robot (or a helper)
  cleans it, your name pops as "collected".
- **🎁 Gift — small**: alternates between two opposite jobs:
  1st small gift = a **mini robot** with your name, cleaning for 20 s;
  2nd = a **mud splat** (+40 dirt); 3rd = mini robot again, and so on.
- **🎁 Gift — medium**: cycles in order — **mop crew** (sweeps a wide
  band for 15 s) → **trash rain** (trash falls for 8 s, each piece adds
  15 dirt) → **sock jam** (main robot stops for 8 s with a "JAMMED!"
  warning) → mop crew again, and so on.
- **🎁 Gift — large**: a **floor scrubber** — a big machine that clears a
  huge area for 30 s.
- **❤️ Like** — each like = +1 cleaning speed for 0.5 s.
- **Follow** — a sparkle clean burst (15 dirt, nearest the robot).
  **Share** — confetti. **Join** — welcome only.

## Why one tier does two opposite jobs

The source page lists both help gifts (mini robot, mop crew, scrubber)
and sabotage gifts (mud, trash rain, sock) without assigning them to
tiers, so one tier has to carry both sides — the batch-1 pattern from
Gold Magnet (007), where a medium gift alternates lightning / jail.
Alternating (small) and cycling (medium) keeps both jobs firing instead
of one side starving, and the feed always names which job just fired, so
the chat can see the alternation.

## Sock jam scope

A sock jam stops **only the main robot**. Mini robots, the mop crew and
the floor scrubber keep working through it — so a jam during a scrubber
run barely slows the floor down. The jam timer shows at the top.

## Floors, win, empty room

- Dirt counter runs to 0 → win screen (floor time, top 3 helpers, top 3
  saboteurs), then a fresh floor spawns 25% dirtier.
- Trash rain at 0 dirt: the win waits until the rain ends, then re-checks
  — a last-second trash piece can steal the win.
- Empty room: the robot cleans on its own at its base rate, so dirt
  always falls and a floor always finishes.
- Disconnect freezes cleaning; dirt persists 5 minutes across reloads.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: starting dirt and
per-floor scaling, base cleaning rate, like → speed value, gift-tier
mapping and durations, mud/trash dirt values, sock jam duration,
crumbs-spot cooldown, mute (`TikLive.audio.setMuted(true)` from the
`?sim=1` panel).

## How to test

```bash
bash tests/run-all.sh 011-robot-cleaner
```

Or open `http://127.0.0.1:8901/games/011-robot-cleaner/?sim=1` and use the
simulator panel.

**Win path:** `?dirt=N` overrides the starting dirt in units at boot.
Verify manually: open `.../games/011-robot-cleaner/?dirt=30&sim=1`, run
the demo sequence, and watch dirt hit 0, the win screen, and the next
floor spawning dirtier.

## Test sequence (`tests/sequences/011-robot-cleaner.json`)

Covers: join, first comment (named crumbs spot), likes (speed boost),
two small gifts (mini robot, then mud — the alternation), three medium
gifts (mop crew, trash rain, sock jam — the full cycle), a large gift
(floor scrubber), share, follow (sparkle burst), and a second viewer's
comment. The harness asserts game state changes after the sequence.
