# Brick Box — TikTok LIVE Game

A cooperative block-stacking game: fill a tall glass box to the TOP
line. Every comment drops a block carrying the commenter's photo,
and a little builder hero runs over and taps it into place.

## How to play (viewers)

- **Any comment** — drops one block (+1% fill) from the top of the
  box with your photo on it. Empty / whitespace-only comments are
  ignored.
- **Comment `BIG`** — drops a double-size block (+2% fill), once
  per minute per viewer. A second `BIG` inside the minute drops a
  normal block instead and says so in the feed.
- **❤️ Likes** — every 20 likes drops a bonus golden block (+2%
  fill), credited to the most recent liker shown.
- **🎁 Small gift** — 3 blocks at once.
- **🎁 Medium gift** — a crane drop of 5 blocks in a neat row.
- **🎁 Large gift** — builder boost: the hero builds +10% of the
  box instantly, with a fast-forward hammer animation.
- **🔁 Share** — +1 block. **➕ Follow** — +2 gold blocks.
- **Join** — drops no block (only comments drop blocks, per the
  source); the feed notes you joined the build site.

## The loop

Blocks drop → tumble with simple physics and settle on the pile →
the fill meter rises → the pile touches the TOP line at 100% →
confetti + celebration jingle, the top builders are shown, and the
box auto-resets to empty after a 20-second celebration, incrementing
the "boxes completed" counter. There is no lose state — it is a
cooperative build.

## Edge cases

- **Drop cap** — drops are capped at 5 per second globally; excess
  comments queue in arrival order and drop as slots free up.
- **Two blocks landing on 100% in the same tick** — both droppers
  are credited: the first is the completer, any block already in
  flight that settles within 1 second of the celebration is added
  as a co-completer.
- **Wobble hazard** — off by default (`wobbleEnabled: false`).
  When on, every 25% line shakes the pile and the top 5% topples
  off. It can frustrate a cooperative game, so it stays off unless
  the streamer wants jeopardy.
- **Empty room** — ambient mode drops one NPC block every 15 s
  after 15 s with no human event, so the box still fills slowly
  for a solo demo.
- **Physics cap** — at most 60 blocks are simulated falling at
  once; the settled pile below is frozen as static coloured bands
  (one band per 5% of fill), so a long session never slows down.
- **Reload mid-box** — fill %, box number, boxes completed and
  the top contributors are restored from local storage (pile
  height only, not every block); band owners reset to a neutral
  palette after a reload.
- **Disconnect** — physics freezes and the drop queue holds;
  everything resumes on reconnect.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: fill per
comment / BIG / golden block, `BIG` word and cooldown, likes per
golden block, gift block counts and the large-gift boost, share /
follow block counts, the 5-per-second drop cap, celebration length,
wobble on/off and topple amount, ambient interval, the 60-block
live cap, and leaderboard size.

## How to test

```bash
bash tests/run-all.sh 044-brick-box
```

Or open `http://127.0.0.1:8901/games/044-brick-box/?sim=1` and use
the simulator panel.

## Test sequence (`tests/sequences/044-brick-box.json`)

Covers: join (no block), comments (blocks + photo), `BIG`
(double-size, two different viewers), likes (60 + 60 → golden
blocks), small / medium / large gifts (3 blocks, crane 5, builder
boost +10%), share (+1), follow (+2 gold), and enough large-gift
boosts to reach 100% — the harness sees the celebration and
`boxesCompleted` increment.

## Judgment calls

- **Per-block fill is 1%** (comment), 2% (BIG / golden), +10%
  (large-gift boost) — all suggested defaults from the prompt,
  all editable settings.
- **Large gift = instant +10% fill**, not 10 physical blocks:
  the prompt describes it as the hero building 10% instantly with
  a fast-forward animation, so it applies directly to the fill
  meter rather than spawning blocks.
- **Contributors are cumulative across boxes** (the leaderboard
  never empties on reset); blocks-dropped and fill reset per box.

## Deviation from the prompt

The prompt recommends Unity/Godot for 3D toy-block physics. This
build is a **CSS/DOM stand-in**: a glass box with a glowing TOP
line, falling photo blocks with rotation, a static banded pile
(one band per 5% of fill, coloured by dropper), and a builder hero
with a hammer-tap animation — no external assets, works fully
offline.
