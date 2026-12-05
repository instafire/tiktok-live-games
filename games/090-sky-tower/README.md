# Sky Tower — TikTok LIVE Game

Climb a tower into the sky: one shared climber, two sides. UP gifts
fly the climber up on eagles, rockets and a phoenix; DOWN gifts drag
it back with meteors and a black hole. Reach the summit and hold it
to win the round for UP — get dragged to step 0 and DOWN wins.
Best-of-3 rounds per match.

## How to play (viewers)

- **💬 Comment `UP`** — join the UP side and push the climber +1
  step. **💬 Comment `DOWN`** — join DOWN and drag it −1 step.
  Pin "TYPE UP OR DOWN". Typing the other word switches your side.
  Steps are rate-limited per viewer.
- **❤️ Likes** — each batch of 20 likes moves the climber +1 step
  toward the side with the most likes in that batch (undeclared
  likers count for the default side; a tied batch goes UP).
- **🎁 UP gifts fly** — small = 🦅 eagle +50 steps; medium = 🚀
  rocket +200; large = 🔥 phoenix +500 with a fire-trail flight.
- **🎁 DOWN gifts drag** — small = ☄️ meteor −50 steps; medium =
  🌠 meteor shower −200; large = 🕳️ black hole −500.
  Your declared side decides whether your gift helps or sabotages.
  A gift from an undeclared viewer counts **UP** by default (and
  joins them to UP) — flip `defaultGiftSide` to change that.
- **🔁 Share** — +10 steps toward the sharer's side.
- **➕ Follow** — +25-step boost for the follower's side.
- **Join** — prompt to type UP or DOWN.

The step counter updates the instant a gift lands; the flight
animation queues behind it so a gift flood stays readable. The
counter is clamped at 0 and at the target — it can never overshoot.

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Comment `UP` | Join UP, +1 step | Per-viewer rate limit; switches side |
| Comment `DOWN` | Join DOWN, −1 step | Per-viewer rate limit; switches side |
| Comment (other) | Cheer for your side | Undeclared: UP/DOWN prompt |
| Like (per 20) | +1 step toward majority side | Majority of that batch's likers |
| Gift small, UP side | 🦅 Eagle +50 steps | Flight animation queued |
| Gift medium, UP side | 🚀 Rocket +200 steps | |
| Gift large, UP side | 🔥 Phoenix +500 steps | |
| Gift small, DOWN side | ☄️ Meteor −50 steps | |
| Gift medium, DOWN side | 🌠 Meteor shower −200 steps | |
| Gift large, DOWN side | 🕳️ Black hole −500 steps | |
| Gift, undeclared | Counts UP by default | `defaultGiftSide` flips it |
| Share | +10 steps toward sharer's side | 10s per-viewer cooldown |
| Follow | +25 steps for follower's side | |
| Join (room entry) | — | "TYPE UP OR DOWN" prompt |

All values are suggested defaults (not stated on the source page)
and editable in `SETTINGS` at the top of `game.js`.

## The round loop

The climber starts partway up (step 200 of 1,000 at test scale) so
both endings are in reach. Chat pushes it up and down; every
milestone (each 100 steps at test scale) triggers a celebration and
a weather change — meadow breeze, clouds, rain, thunderheads, snow
line, starfield, summit dawn. Reaching the summit starts the
**hold-the-summit** phase: UP must keep the climber there until the
hold timer ends while DOWN gifts can still drag it off (dropping
below the summit resumes the climb). Falling to step 0 ends the
round for DOWN immediately. The winner banner shows the round
score, the MVP (top lifter or dragger) and top-3 standings, then
the climber resets to the start step for the next round. First side
to 2 rounds wins the match; sides carry over between rounds.

HUD: phase banner (CLIMB / HOLD / ROUND END), giant step counter
(current / target), UP and DOWN supporter counts, round and match
score, UP vs DOWN power bars (total steps pushed this round),
altitude milestone ticks on the tower, weather label, top-5 lifters
and top-5 draggers with photos, and the tower feed. The climber
wears the photo of whoever moved it last.

## Edge cases

- **Spam** — per-viewer step rate limit, like-batching, gift
  flights queued one at a time while the counter stays instant.
- **Empty room** — an AI breeze drifts the climber slowly upward
  (capped at 60% of the target, so the breeze alone never wins)
  until the first viewer picks a side.
- **One-sided room** — if a side has zero supporters for a while,
  a flashing callout recruits for it ("⬇️ DOWN needs you").
- **Tie/race** — UP and DOWN gifts in the same tick resolve in
  arrival order; the counter clamps at 0 and at the target, and
  contributor credit is for steps actually applied.
- **Dragged off the summit** — any DOWN move below the target
  during the hold cancels it and resumes the climb.
- **Disconnect** — phase timers freeze; round, match score and
  match-win history persist and restore.
- **Gift/share/follow from an undeclared viewer** — counts for the
  default side (UP) and joins them to it. A paid gift always does
  something.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: step target, start step,
milestone spacing, steps per comment/like batch/gift tier per side,
default side for undeclared gifters, share/follow steps,
hold-the-summit on/off and length, rounds to win, celebration
length, one-sided callout delay, AI breeze on/off and cap.

## How to test

```bash
bash tests/run-all.sh 090-sky-tower
```

Or open `http://127.0.0.1:8901/games/090-sky-tower/?sim=1` and use
the simulator panel.

## Test sequence (`tests/sequences/090-sky-tower.json`)

Join prompt, UP/DOWN side picks with comment steps, a 20-like batch
pushing for the majority side, an UP eagle, a DOWN meteor shower, an
UP phoenix past several milestones, share and follow boosts, an
undeclared viewer's phoenix (counts UP) reaching the summit and
starting the hold, a DOWN meteor dragging the climber off, a second
phoenix back to the summit, the hold expiring for an UP round win,
and then round 2 starting with a comment step and an eagle — so the
screenshot shows the next round underway.

## Judgment calls

- **Join flow / gift table / structure** are not stated on the
  source page; the prompt's suggested defaults are implemented as
  editable settings. One **shared climber** was picked over one per
  side (the prompt offered either).
- **Undeclared gifter counts UP** (the prompt offered UP or a
  prompt-to-pick); `defaultGiftSide: 'down'` flips it. The same
  default covers undeclared shares, follows and likes.
- **Side switching** is allowed any time by typing the other word
  (the prompt is silent); the step itself stays rate-limited.
- **Like majority** is decided per 20-like batch from the likers'
  declared sides; a tied batch goes UP.
- **Contributor credit** counts steps actually applied after
  clamping, so a phoenix at step 950 credits 50, not 500.
- **Test scale**: target 1,000 steps (real: 10,000), start step 200
  (real option: 0 or 5,000), milestones every 100 (real: 1,000),
  hold-the-summit 2.5s (real: 30s), comment cooldown 1.2s (real:
  2s), one-sided callout after 8s (real: 30s) so the harness
  genuinely reaches the summit, gets dragged off, holds, wins the
  round and starts the next; real values are in the settings
  comments.
- **Music**: no audio files ship (offline rule); the engine synth
  plays gift chimes, milestone fanfares and summit celebrations.

## Deviation from the prompt

The prompt suggests a 3D (or 2D side-view) winding stone tower in
Unity/Godot with a tracking camera. This build is a **canvas stand-in** in the same spirit and native to
9:16: a tapered stone tower with brick courses, lit windows, vines,
climbing holds, milestone ledges and flags, a glowing summit platform
and meadow ground, a detailed climber (helmet, harness, backpack,
expressions for climbing/falling/holding) wearing the last mover's
photo medallion, UP/DOWN supporter crowds at the base, weather bands
by altitude, and drawn eagle/rocket/phoenix/meteor/meteor-shower/
black-hole gift flights across the frame — no external assets, fully
offline.
