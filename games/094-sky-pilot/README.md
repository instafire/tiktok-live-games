# Sky Pilot — TikTok LIVE Game

Fly an airliner from airport A to airport B and land safely while
viewers ride along as cabin passengers and damage or repair the plane
from inside the cabin. Hull at 0% or a hard landing loses the flight;
a safe touchdown earns the Flight Complete screen, then the next
route boards.

## How to play (viewers)

- **💬 Comment `BOARD`** (or `FLY`) — take a passenger seat with your
  name + photo, first-come-first-served up to 24 visible seats; late
  joiners go on the standby list shown above the cabin and board
  first on the next flight. Passengers stay aboard the whole flight.
- **🎁 Small gift** — 💥 a passenger bumps the controls, −5% hull,
  screen shake + turbulence.
- **🎁 Medium gift** — 🔧 mechanic repair, +15% hull.
- **🎁 Large gift** — 🚨 emergency repair, +40% hull (see Judgment
  calls — flip `largeGiftMode` to `'sabotage'` for 🌪️ −20% hull).
- **❤️ Likes** — every 100 likes feeds the engines: +2% thrust for
  5 s (the plane covers ground faster while boosted).
- **➕ Follow** — boards a passenger automatically.
- **🔁 Share** — cabin applause.
- **Join** — gate prompt to type BOARD.
- **⌨️ Streamer** — ↑/↓ trim the descent rate on final approach,
  click the scene to flare. Streamer input pre-empts the autopilot.

Repair can never exceed 100% hull; credit on the leaderboards is for
hull actually applied after clamping. Every damage/repair gets a
toast naming the viewer ("Maya bumped the controls!").

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Comment `BOARD` / `FLY` | Take a seat | Standby when full; standby boards first next flight |
| Comment (other) | Cheer from seat / BOARD prompt | 3s per-viewer cooldown |
| Like (per 100) | +2% thrust for 5s | Like-batched |
| Gift small | 💥 −5% hull + shake + turbulence | Damage cap queues extras |
| Gift medium | 🔧 +15% hull | Clamped at 100% |
| Gift large | 🚨 +40% hull | `largeGiftMode: 'sabotage'` → 🌪️ −20% |
| Gift, unseated viewer | Auto-boards, then applies | `autoBoardOnGift` flips it |
| Share | 👏 cabin applause | 10s per-viewer cooldown |
| Follow | Auto-board | `autoBoardOnFollow` flips it |
| Join (room entry) | — | "type BOARD" gate prompt |

All values are suggested defaults (not stated on the source page)
and editable in `SETTINGS` at the top of `game.js`.

## The flight loop

Boarding (route shown, seats fill) → takeoff roll and climb → cruise
with chat events → descent and final approach (live V/S readout) →
landing attempt → Flight Complete / Flight Lost recap (route, flight
time, passenger count, hull, top-3 repairers) → next route boards,
standby first. Routes rotate YYZ → YVR → YYC → YUL → YYZ.

Landing succeeds when the touchdown vertical speed is under the safe
threshold (900 fpm). V/S rises with missing hull and recent
turbulence, so a battered plane lands hard unless repaired — or the
streamer trims it in with ↑/↓. Hull reaching 0% mid-flight ends the
flight immediately.

HUD: phase, route, passenger count, landed/lost tally, hull bar,
distance-to-destination bar, altitude / speed / thrust / V/S gauges,
gift-queue count, cabin seat grid with photos, standby list, top
repairers, top damagers, flight feed.

## Edge cases

- **Spam** — damage gifts capped globally (extras **queue**, never
  drop); per-viewer gift cooldown also queues rather than dropping;
  gift effects play one at a time with a visible queue count.
- **Empty room** — bot passengers fill the cabin to 3 at takeoff and
  the autopilot flies + flares the landing, so the flight completes
  unattended. `autoPilotFlareFpm: 0` disables the fallback flare;
  gifts never trigger it.
- **Peaceful flight** — `peacefulFlight: true` turns damage gifts
  into applause.
- **Disconnect** — the flight clock freezes while disconnected and
  resumes on reconnect; landed/lost history persists.
- **Gift from an unseated viewer** — auto-boards them (or standby if
  full) and the effect still applies. A paid gift always does
  something.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: route list, boarding /
flight / recap lengths, capacity, hull start, damage/repair
magnitudes per tier, `largeGiftMode`, `peacefulFlight`, like-to-
thrust ratio, damage cap, safe V/S threshold (landing difficulty),
autopilot flare, bot fill.

## How to test

```bash
bash tests/run-all.sh 094-sky-pilot
```

Or open `http://127.0.0.1:8901/games/094-sky-pilot/?sim=1` and use
the simulator panel.

## Test sequence (`tests/sequences/094-sky-pilot.json`)

Join prompt, BOARD/FLY seating, a follow auto-boarding, share
applause, 100 likes for the thrust boost, a small damage gift, a
medium repair, an unseated viewer's large emergency repair
(auto-boards), cruise/descent chatter, the safe touchdown and Flight
Complete ceremony, then the next route's boarding with a fresh BOARD
— so the screenshot shows the next flight loading.

## Judgment calls

- **Large gift, two opposite jobs**: the prompt offers emergency
  repair (+40%) *or* dramatic sabotage (−20%). Default picked:
  **repair** — the biggest gift saves the plane. Flip
  `largeGiftMode: 'sabotage'` for the chaos version.
- **Join keyword / gift table / timers** are not stated on the
  source page; the prompt's suggested defaults are implemented as
  editable settings.
- **Landing model**: V/S = 380 fpm base + 7 fpm per missing hull %
  + 160 fpm while turbulence is fresh, minus the autopilot flare
  (or the streamer's trim). A plane at ≤ ~25% hull lands hard
  unless repaired or trimmed — accumulated damage, never one gift,
  loses the flight.
- **Test scale**: boarding 2.5s (real: 30s), flight 8s (real:
  4–8 min), recap 2.8s (real: 20s), damage cap 0.9s (real: 10s),
  per-viewer gift cooldown 0 (real: 30s) so the harness genuinely
  boards, flies, takes damage, repairs, lands and re-boards; real
  values are in the settings comments.
- **Music**: no audio files ship (offline rule); the engine synth
  plays seat pops, damage thuds, repair chimes and landing fanfare.

## Deviation from the prompt

The prompt suggests Unity 3D with exterior chase view, cockpit/cabin
cutaway and 3D passengers. This build is a **CSS/emoji stand-in**
native to 9:16: split presentation with the plane crossing a sky
panel (clouds, runway, shake on damage, pitch by phase) over a cabin
cross-section seat grid where each passenger shows their photo,
reacting via toasts and applause bursts — no external assets, fully
offline.
