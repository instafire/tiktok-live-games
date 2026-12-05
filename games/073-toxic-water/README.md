# Toxic Water — TikTok LIVE Game

Parkour over murky toxic water: jump from block to block to reach
the exit without touching the water — monsters live in it, and
gifts push you, lock you up, or release them. The streamer plays
(**SPACE** or click/tap to jump); viewers interfere. Reaching the
exit records a clear time and starts a longer, harder course;
falling in ends the run with a monster grab.

## How to play

- **Streamer: SPACE / click** — jump to the next block. Later
  blocks sink if you linger on them; the halfway 🚩 block is a
  checkpoint.
- **🎁 Gifts are sabotage** — there is no join keyword (the source
  page names none, so none was invented): viewers participate
  through gifts, likes and comments. The instruction on screen:
  "Gifts push me, lock me up — or release the monsters!" Gifter
  name + photo appear on the sabotage callout.
- **❤️ Likes / 🔁 Share / ➕ Follow** — a steady buff for the
  runner (helpers list).
- **💬 Comment** — cheers and taunts float over the course.
- **Join** — welcome flash only.

## Input → action table

The per-gift mapping is not stated on the source page beyond
"gifts push you, lock you up and release them"; the table below is
the suggested default, editable in `SETTINGS`.

| Input | Effect |
|---|---|
| Gift small (1–99) | 💨 Push: a shove that knocks the runner's balance; balance ≥ 100% lost = fall. Balance recovers over time |
| Gift medium (100–499) | 🔒 Lock-up: warning banner, then a cage for 3s — cannot jump (countdown shown) |
| Gift large (500+) | 🐙 Release the monster: warning banner, then a monster lunges at the runner's block — jump within 2.6s or get grabbed |
| Like (per 10) | 💚 Steady buff 4s: pushes halved, balance recovers twice as fast, small balance restore |
| Share / Follow | 💚 Steady buff (share has a 10s cooldown) |
| Comment | Floating cheer/taunt text (escaped, truncated, 3s per-viewer cooldown) |
| Join | Welcome flash, no game effect |

Hazards are capped at 2 concurrent with up to 5 queued, and one
hazard per gifter per 10 seconds, so the course stays fair. A gift
sent during the overview/results phases queues and lands when the
run starts — a paid gift always does something; a gift on cooldown
or into a full queue still gets a callout and saboteur credit.

## The run loop

Course overview (route shown briefly) → run: jump block to block
while blocks wobble and later blocks sink, gifts trigger pushes,
lock-ups and monsters live, HUD shows run timer, block progress
bar to the exit, best time and hazard warnings. Clear: reaching
the 🚪 exit records the time (best-time leaderboard kept), shows a
results card, and the next course generates longer with faster
sinking. Fail: falling in (push, monster grab, sinking block) or
the run timer expiring ends the run; restart is from the
checkpoint if reached (`checkpointEnabled`), else from the start.
Difficulty rises gradually course to course, not in spikes.

## Edge cases

- **Spam** — likes batched, hazard queue capped (2 concurrent, 5
  pending), one hazard per gifter per 10s, comment floaters cooled
  down per viewer.
- **Empty room** — the course still runs with no hazards: a calm
  run for the streamer, monster eyes drifting under the surface.
- **Tie** — none apply; results are times.
- **Disconnect** — run/cage/monster/steady timers freeze; course,
  clears, falls and best time are saved and restored.
- **Motion comfort** — jumps are snappy, the camera (fixed side
  view) never shakes; pushes nudge the runner, not the frame.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: run timer, block count /
growth per course, sink timing, like steady-buff strength, the
gift→push/lock-up/monster mapping values, max concurrent/queued
hazards, hazard cooldown and warning time, checkpoint on/off, and
the autopilot fallback (below). Mute via the simulator panel /
engine audio bus.

## How to test

```bash
bash tests/run-all.sh 073-toxic-water
```

Or open `http://127.0.0.1:8901/games/073-toxic-water/?sim=1`, send
gifts from the panel, and jump with SPACE.

## Test sequence (`tests/sequences/073-toxic-water.json`)

Join flash, a floating cheer comment, likes for a steady buff, a
small-gift push, another comment, a medium-gift lock-up cage,
share and follow steady buffs, a large-gift monster release
(during the cage — jump the moment it opens), another push, more
likes, a comment, a second cage, a final push and comment. The
screenshot shows the run mid-course with hazards landing.

## Judgment calls

- **No join keyword** — the prompt explicitly says not to invent
  one for this streamer-played interference game.
- **Gift mapping / hazard caps / checkpoint** are the suggested
  defaults, all editable settings.
- **Autopilot fallback**: the streamer jumps, but an unattended
  OBS source (and the test harness, which cannot press SPACE)
  would stand on block 0 until the timer died. If the streamer
  hasn't jumped within `autoJumpMs` (1.05s), the runner hops
  automatically; streamer jumps always pre-empt it, and setting
  `autoJumpMs: 0` makes jumps streamer-only. The autopilot cannot
  jump while caged, so lock-ups and monsters stay lethal.
- **Test scale**: overview 1.8s (real: 10s suggested), run timer
  20s (real: 3 minutes) so a course genuinely clears or fails
  inside a viewing window; real values are in the settings
  comments.

## Deviation from the prompt

The prompt's defining view is **first-person 3D** (Unity/Godot);
this build is a **CSS/emoji side-view stand-in**: murky green toxic
water with bubbles, glowing slicks and monster eyes, floating
concrete blocks, fog, a runner, cage and monster, progress bar to
the exit and hazard warning banners — no external assets, fully
offline. Jump thuds, cage clangs, monster growls and the clear
fanfare come from the engine synth; there is no heartbeat track.
