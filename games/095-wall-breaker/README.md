# Wall Breaker — TikTok LIVE Game

First-person wall breaking: likes and gifts punch through brick block
by block, the vacuum sucks up the rubble and empties it into the
drain for credits — with gold and gems hidden inside the wall. Clear
a wall and a new, thicker one spawns. Chill progression, no fail
state; the streamer sets a session goal ("break 3 walls tonight").

## How to play (viewers)

- **❤️ Likes punch the wall** — each like is 1 punch point; every
  25 likes triggers a visible 👊 fist impact that cracks through
  blocks. Partial like banks punch after a short lull so no like is
  ever wasted. The puncher's name + photo tags the block they hit.
- **💬 Comment `BREAK`** — join the demolition crew list; your avatar
  rides the next blocks you help break. No join is needed to
  contribute — every like and gift counts.
- **💬 Comment `VACUUM`** — trigger a vacuum sweep of the rubble pile
  for credits, credited to you (per-viewer cooldown).
- **🎁 Small gift** — 👊 heavy punch (10 punch points, cracks a block).
- **🎁 Medium gift** — 🔨 sledgehammer swing, breaks one full block
  instantly.
- **🎁 Large gift** — 🏗️ wrecking-ball strike, breaks a 3×3 section
  (9 blocks) with a zoom punch-in; may reveal gold/gems.
- **➕ Follow** — bonus punch. **🔁 Share** — dust-cloud flair.
- **🥇 Gold / 💎 gems** hide inside specific blocks: whoever breaks
  that block gets the credit burst and a gold-framed toast.

Broken blocks fall as rubble; the auto-vacuum continuously sucks
rubble into the drain and the credits counter rises. Wall completion
banks the remaining rubble plus a level bonus, celebrates, and
spawns the next wall with +25% block health.

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Like (each) | 1 punch point | Batched; 25 = fist impact |
| Comment `BREAK` | Join crew list | Avatar tags your blocks |
| Comment `VACUUM` | Sweep rubble → credits for you | Cooldown per viewer |
| Comment (other) | Cheer | 3s per-viewer cooldown |
| Gift small | 👊 10 punch points | Overflow carries to next block |
| Gift medium | 🔨 Breaks exactly 1 block | |
| Gift large | 🏗️ Breaks 3×3 (9 blocks) | Expands to nearest intact if sparse |
| Share | 💨 dust cloud | 10s per-viewer cooldown |
| Follow | 👊 bonus punch (10 pts) | Also joins crew |
| Join (room entry) | — | "type BREAK" prompt |

All magnitudes are suggested defaults (not stated on the source
page) and editable in `SETTINGS` at the top of `game.js`.

## The loop

Wall stands with integrity % → likes/gifts punch blocks (cracks
spiderweb: 🕸️ cracked, 💥 heavy crack) → blocks crumble to rubble →
vacuum collects rubble into the drain → credits rise → gold/gem
finds burst → integrity hits 0% → celebration, credits banked, next
wall spawns thicker. Session counter tracks total credits and walls
broken against the session goal; hitting the goal gets the 🏆
ceremony and play continues endless.

HUD: wall/level number, credits, walls broken vs goal, crew count,
wall integrity bar, vacuum gauge (rubble pile + credits waiting),
rubble/vacuum/drain floor strip, top-5 demolition crew, top-5
treasure finders, demo feed with the last event toasts.

## Edge cases

- **Spam** — gift impacts queue FIFO, at most one per 300 ms, so a
  gift flood renders as a rapid sequence; gifts sent during the
  celebration queue onto the next wall. A paid gift never drops and
  never whiffs (the wrecking ball expands to the nearest intact
  blocks if its 3×3 is sparse).
- **Empty room** — a slow auto-punch keeps the wall cracking until
  the first crew member joins (`autoPunchMs: 0` disables; gifts
  never trigger it).
- **Disconnect** — wall health, level, rubble and credits persist
  and restore on reconnect; the tick freezes while disconnected.
- **Tie** — not applicable; it's a shared wall.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: blocks per wall, block
health + scaling, punch points per like, likes per impact, gift
break power per tier, gold/gem values, vacuum speed/rate, credits
per rubble, auto-vacuum on/off, session goal, auto-punch. Reset via
the simulator panel (`?sim=1`) or `window.__tiklive.reset()`.

## How to test

```bash
bash tests/run-all.sh 095-wall-breaker
```

Or open `http://127.0.0.1:8901/games/095-wall-breaker/?sim=1` and use
the simulator panel.

## Test sequence (`tests/sequences/095-wall-breaker.json`)

Join prompt, BREAK crew joins, 25 likes for the fist impact, a small
heavy punch, a medium sledgehammer breaking exactly one block, a
follow bonus punch, a VACUUM sweep banking rubble credits, share
dust, then three wrecking balls (the first revealing hidden gold for
its sender) demolishing wall 1 — ceremony, credits banked — and
wall 2 spawning thicker with a fresh BREAK + fist impact, so the
screenshot shows the next wall underway.

## Judgment calls

- **Join flow / magnitudes** are not stated on the source page; the
  prompt's suggested defaults are implemented as editable settings.
- **Punch overflow carries** into the next intact block, so points
  are never wasted at a block boundary; crew credit is for damage
  actually applied.
- **Treasure placement** is deterministic per wall (seeded by level
  + block index) so every wall hides gold and a gem; the finder is
  whoever breaks that block, credited in the toast, feed and
  treasure board.
- **Test scale**: wall 6×4 = 24 blocks at 20 HP (real: 8×6 = 48
  blocks, ~3–5 min per wall), celebration 2.8s (real: 8s), vacuum
  cooldown 1s (real: 30s) so the harness genuinely demolishes a
  wall, banks credits and spawns the next; real values are in the
  settings comments.
- **Music**: no audio files ship (offline rule); the engine synth
  plays punch thuds, vacuum pops, credit cha-chings and the
  wall-down fanfare.

## Deviation from the prompt

The prompt suggests Unity 3D first-person with destructible blocks,
debris physics and hands/sledgehammer in frame. This build is a
**canvas stand-in** in the same spirit and native to 9:16: a dusk
demolition site with a detailed brick wall (sub-brick courses,
spiderweb cracks, HP pips, treasure glowing inside broken blocks,
breaker name tags), a swinging wrecking-ball crane, scaffolding,
floodlights and string lights, a named demolition crew in hard hats
and hi-vis vests who idle, swing and cheer, a character vacuum whose
hose sucks rubble into the drain for coin bursts, and fist /
sledgehammer / wrecking-ball impact animations with debris, dust,
hearts and confetti — no external assets, fully offline.
