# Wild Grass Trimmer — TikTok LIVE Game

Realistic first-person grass-cutting: one huge meadow, one string trimmer,
a counter from 1,000,000 blades of grass down to zero.

## Objective

Cut the meadow from **1,000,000 down to 0 = win**. No lose condition.
At 0: 15s win screen (top helpers, total time), then a fresh meadow —
each new meadow adds 250,000 grass. The trimmer cuts on its own at a slow
base rate, so the counter always moves, even in an empty room.

## How to play (viewers)

- **Comment** — plants a little named flag in the meadow with your name,
  marking the patch you "claimed". Comment again to reposition your flag
  (1 flag per viewer, max 40 flags).
- **❤️ Like** — trimmer speed: each like = +1 cutting power for 0.5s; the
  trimmer visibly sweeps faster while boosted.
- **🎁 Gift small (1–99 coins)** — 🌱 regrow: +1,000 grass in a patch
  (20s cooldown on regrow gifts; a visible regrowth wave).
- **🎁 Gift medium (100–499 coins)** — 🚜 ride-on mower cutting a wide
  strip for 20s. (A medium gift whose text says "regrow"/"grow" regrows
  +5,000 instead — see gift mapping below.)
- **🎁 Gift large (500+ coins)** — 🚜 tractor cutting a huge area for 30s.
  (A large gift whose text says "regrow" regrows +10,000 instead.)
- **Follow** — burst of cutting around your flag (+2,000 blades).
- **Share** — wildflower burst (cosmetic).
- **Join** — welcome only.

## Gift mapping note

The prompt maps regrow to both the low tier (+1,000) and the high tier
(+10,000), while also mapping the high tier to the tractor. This build
resolves it as: **small = regrow +1,000; medium = mower; large = tractor**,
and a gift of any tier whose text contains "regrow", "grow", "weed", 🌱 or
🌿 takes the regrow path instead (+1,000 / +5,000 / +10,000 by tier).
That keeps every gift useful and every mapping testable.

## Edge cases

- Empty room: base cut rate keeps the counter falling.
- Regrow caps at the meadow's starting total — the counter never exceeds it.
- Mower/tractor overlap: up to 3 machines at once; further gifts queue.
- Disconnect: the counter persists 5 minutes (localStorage) and cutting
  freezes until reconnect.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: starting grass count,
base cut rate, like → cutting value, gift-tier → mower/tractor/regrow
mapping, regrow amounts + cooldown, meadow scaling per round, flag limit,
machine cap, mute (`TikLive.audio.setMuted(true)` from the `?sim=1` panel).

## How to test

```bash
bash tests/run-all.sh 009-wild-grass-trimmer
```

Or open `http://127.0.0.1:8901/games/009-wild-grass-trimmer/?sim=1` and use
the simulator panel.

**Win path:** reaching 0 from 1,000,000 is impractical in-test, so
`?grass=N` overrides the starting count at boot. Verify manually: open
`.../games/009-wild-grass-trimmer/?grass=200&sim=1`, run the demo sequence,
and watch the win screen appear and a fresh meadow start.

## Test sequence (`tests/sequences/009-wild-grass-trimmer.json`)

Covers: flag planting by comment, likes speeding the trimmer, a small
regrow gift (counter rises by the configured amount, capped at the
starting total), a mower gift, a tractor gift, share (wildflowers),
follow (cutting burst), and a second flag comment. The harness asserts
game state changes after the sequence.
