# Moon Sweep — TikTok LIVE Game

A moon-cleaning game: viewers land as astronauts with their name and
profile photo on the helmet and sweep a dusty sector clean patch by
patch, while gifts bring turbo brooms, giant robots and a black
hole, and meteors re-dirty swept ground. Clean 100% of a sector to
plant the flag; 3 sectors make a session.

## How to play (viewers)

- **💬 Comment `MOON` or `ME`** (any comment also works) — land as an
  astronaut and sweep your first patch. Pin "TYPE MOON TO LAND".
- **💬 Any comment** (once landed) — sweep a patch of dust
  (2 grid cells, rate-limited per viewer).
- **❤️ Likes** — every batch of 10 likes powers all brooms for 5s
  (double sweeping; stacks with turbo up to a ×2 cap).
- **🎁 Small gift** — turbo broom for 15s (double sweeping) plus an
  immediate sweep.
- **🎁 Medium gift** — a giant robot lands, sweeps a wide strip, then
  keeps sweeping for its duration. Capped at 3 concurrent robots;
  overflow converts to a turbo broom so a paid gift always works.
- **🎁 Large gift** — a black hole. **Default: helpful** — it vacuums
  a large dusty area clean. Setting `blackHoleMode: 'sabotage'`
  flips it to suck progress away (re-dirties swept ground).
- **☄️ Meteors** — sabotage hazard behind `meteorEnabled` (default
  on, low frequency): a strike re-dirties only swept ground.
- **🔁 Share** — a supply crate drops with a bonus broom sweep.
- **➕ Follow** — land with a gold-visored suit (existing astronauts
  get the gold visor fitted) plus a sweep.
- **Join** — prompt to type the join word.

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Comment `MOON` / `ME` / any | Land as astronaut + sweep | Repeat join word sweeps, no double landing |
| Comment (landed) | 🧹 Sweep 2 cells | Per-viewer rate limit; ×2 while powered/turbo |
| Like (per 10) | ⚡ All brooms powered 5s | Double sweeping |
| Gift small (1–99) | ⚡ Turbo broom 15s | Plus immediate sweep |
| Gift medium (100–499) | 🤖 Robot sweeps a strip, then ticks | Cap 3 concurrent |
| Gift large (500+) | 🕳️ Black hole vacuums 10 cells clean | `blackHoleMode: 'sabotage'` re-dirties instead |
| Meteor (ambient) | ☄️ Re-dirties 4 swept cells | `meteorEnabled`, low frequency |
| Share | 📦 Supply crate bonus sweep | 10s per-viewer cooldown |
| Follow | Land with gold visor + sweep | — |
| Join (room entry) | — | "TYPE MOON" prompt |

All values are suggested defaults (not stated on the source page)
and editable in `SETTINGS` at the top of `game.js`.

## The round loop

Astronauts spawn on a dusty 8×6 sector grid → sweeping reveals dark
clean ground and raises the cleanliness percentage → gifts add
robots and black holes, meteors knock progress back → at 100% the
flag-planting celebration fires with the top sweepers, then the next
sector loads with fresh dust. After sector 3 the session completes
and a new session starts at sector 1. Crew, swept counts, sector and
flags persist across disconnects.

HUD: cleanliness % (big bar), sector x/3, crew count, robots x/3,
flags planted, next-gift hint, top-sweepers leaderboard and the moon
feed. Each astronaut shows photo helmet, name, patches swept, gold
visor and turbo state.

## Edge cases

- **Spam** — per-viewer sweep rate limit, like-batching, robot cap,
  share cooldown.
- **Empty room** — AI astronauts (🤖) land and sweep slowly so the
  percentage still moves; a human typing MOON joins them.
- **Meteor / black-hole overlap** — effects flip cells in arrival
  order; a cell never double-counts (already-clean cells are skipped
  by cleaning effects and vice versa).
- **Astronaut cap** — 24 shown on the sector; extras still sweep and
  appear on the leaderboard.
- **Disconnect** — sector, grid, crew and flags persist and restore.
- **Gift from an unlanded viewer** — they land automatically, then
  the gift fires. A gift during the celebration rains on the flag
  crew. A paid gift always does something.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: join keywords, grid size,
sectors per session, cleanliness goal, sweep value, like batch and
broom-power duration, turbo duration, robot cap/duration/strip,
black-hole mode and size, meteor on/off + frequency + size, crate
value, astronaut cap, bot crew.

## How to test

```bash
bash tests/run-all.sh 081-moon-sweep
```

Or open `http://127.0.0.1:8901/games/081-moon-sweep/?sim=1` and use
the simulator panel.

## Test sequence (`tests/sequences/081-moon-sweep.json`)

Join prompt, landings by both keywords (`MOON` and `ME`) plus a plain
comment landing, likes powering brooms, a powered comment sweep,
small-gift turbo broom, turbo comment, medium-gift robot strip,
large-gift black-hole vacuum, share supply crate, follow gold-visor
landing, and finishing comments — the sector reaches 100%, the flag
celebration fires, and the next sector loads.

## Judgment calls

- **Join flow / gift table / structure** are not stated on the source
  page; the prompt's suggested defaults are implemented as editable
  settings. Objective picked: clean 100% of a sector, 3 sectors per
  session (the prompt's suggested structure), shown on screen.
- **Black hole** defaults to helpful (vacuums dust clean) per the
  prompt; `blackHoleMode: 'sabotage'` flips it.
- **Meteors** are ambient sabotage (default on, 45s low frequency)
  rather than a gift tier, since all three gift tiers already have
  jobs; `meteorEnabled: false` disables them.
- **Power + turbo** stack to a ×2 cap instead of ×4, so one viewer
  cannot solo a sector in two comments.
- **Test scale**: grid 8×6 (real: 12×9), robot 6s (real: 20s),
  celebration 4.5s (real: 10s), sweep cooldown 700ms (real: 1s) so
  the harness genuinely completes a sector; real values are in the
  settings comments.
- **Music**: no audio files ship (offline rule); the engine synth
  plays sweep swishes, robot thuds, black-hole fanfare and the
  sector-complete fanfare.

## Deviation from the prompt

The prompt suggests low-poly 3D (Unity/Godot, texture-mask dust,
instanced astronauts, drifting camera). This build is a **CSS
stand-in** in the same spirit: starry sky with Earth and a lander,
a dusty sector grid where pale dust flips to dark clean ground with
sparkles, astronauts with circular photo helmets and brooms, giant
robot and spinning black-hole emoji actors, flag celebration with
top-sweeper standings — no external assets, fully offline.
