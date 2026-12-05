# Pop Clinic — TikTok LIVE Game

A satisfying close-up clinic: tools squeeze pimples until they POP, pull
ingrown hairs, splinters, and ticks. Every gift plants a new spot on the
skin with the viewer's name on it. Visuals are stylised-realistic — a
drawn, stream-safe close-up, never medical footage.

## How to play (viewers)

- **🎁 Gift, any tier** — plants a new named spot on the skin. Spot type
  varies by tier: small = pimple, medium = ingrown hair or splinter
  (random), large = tick.
- **❤️ Likes** — power the next squeeze: batched likes add pressure to
  the active spot.
- **💬 Comment** — your name appears in the waiting-room ticker; no
  gameplay effect.
- **➕ Follow** — a small spot (pimple) with your name.
- **🔁 Share** — a ⭐ priority spot, auto-selected and popped next.

## The loop

Spots appear from gifts → the streamer taps a spot to select it (the
right tool is picked automatically, or chosen by hand in manual mode)
→ SQUEEZE / PULL button or a second tap on the spot adds pressure →
the spot pops with an effect and the gifter's name is celebrated →
the skin clears → new gifts plant fresh spots. Endless session with a
"spots popped tonight" counter and a clear-board celebration when the
count hits zero. Optional timed mode (`SETTINGS.timedMode = true`):
3-minute rounds with a popped-count score.

## Tools

- **🗜️ Squeezer** — the right tool for pimples.
- **🔧 Tweezers** — the right tool for ingrown hairs, splinters, and
  ticks.
- In `auto` tool mode (default) selecting a spot picks the right tool.
  In `manual` mode the streamer picks with the tool buttons; squeezing
  with the wrong tool gives half pressure.

## Queue, spam, overlap

- At most 12 spots on screen; extra gifts wait in a visible queue and
  spawn as space frees up.
- Spots never spawn overlapping: each new spot is placed at least 130px
  from every existing spot (30 placement tries, then it waits in the
  queue and retries).
- A gift flood queues cleanly — nothing is dropped, nothing overlaps.

## HUD

Spots remaining, popped tonight, current tool, mode (ENDLESS or timed
round clock), name tag on the active spot (gifter name + photo circle),
pressure bar for the active spot, and a queue count.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: spot spawn rules
per gift tier (types, size range via the threshold formula), max spots
on screen, tool selection auto/manual, timed-round length or endless,
like → pressure rate, content-safety toggle (softer visuals), name
labels on/off, and the RESET BOARD button (clears spots + queue, keeps
the tonight count). A full reset is available from the simulator panel
and `window.__tiklive.reset()`.

## Persistence

The board (spots, queue, popped-tonight count) is saved to local
storage on every change and restored on reload for up to 24h, so a
disconnect or a page refresh never loses the clinic's state. While
disconnected the engine freezes incoming events and the board simply
waits.

## How to test

```bash
bash tests/run-all.sh 022-pop-clinic
```

Or open `http://127.0.0.1:8901/games/022-pop-clinic/?sim=1`
and use the simulator panel.

## Test sequence (`tests/sequences/022-pop-clinic.json`)

Covers: join, comment (waiting-room ticker), likes (squeeze power),
a small gift (pimple), a medium gift (ingrown hair / splinter), a
large gift (tick), share (priority spot), follow (small spot), and a
second comment. The harness asserts game state changes after the
sequence (spots, queue, totals, active spot).

## Test checklist (manual)

- (a) Gift spawns exactly one named spot.
- (b) Popping a spot increments the counter and shows the right name.
- (c) 30 rapid gifts queue without overlapping spots (screen cap 12,
  the rest counted in the queue).
- (d) Board-clear celebration fires when the last spot pops.
- (e) Stream-safe visual toggle changes the pop effect
  (`SETTINGS.contentSafety = true` → small soft starburst;
  `false` → bigger greenish splat).

## Judgment calls (decided for this build)

- **No fail state** (prompt states none): endless mode by default,
  with an optional 3-minute timed mode behind `SETTINGS.timedMode`.
- **Spot type by tier** (prompt: "varies by gift tier or random"):
  small = pimple, medium = ingrown hair or splinter at random,
  large = tick. The mapping is the editable `spotTypeByTier` setting.
- **Share** (prompt: "priority spot popped next"): the share plants a
  priority spot that is auto-selected immediately and auto-selected
  again after any pop, so it is always worked next.
- **Tool selection** defaults to `auto` (right tool picked on select);
  `manual` is one setting flip away.
- **Content safety** defaults ON (soft pop effects). The toggle only
  changes the pop visual, never the mechanics.
- **Empty room**: a walk-in auto-spot appears every 25s, up to 3 on
  screen, so the clinic never sits empty.
