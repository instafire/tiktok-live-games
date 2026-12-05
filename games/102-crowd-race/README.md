# Crowd Race — TikTok LIVE Game

A crowd race up a vertical stadium track: viewers comment to join
as runners, and gifts give their runner boosts, jetpacks, karts
and rockets. First three across the finish banner take the podium.

## How to play (viewers)

- **💬 Comment (any)** — join as a runner: your name/photo rides
  above your athlete. Up to 20 runners; bot lanes are taken over
  first, late joiners on a full grid queue for the next race. The
  streamer may set a join word (e.g. `RUN`) in `SETTINGS.joinWord`.
- **🎁 Small gift** — boost: +30% speed burst.
- **🎁 Medium gift** — jetpack (fly over the pack, +45%) or kart
  (+60%). Default alternates per medium gift; fix it with
  `SETTINGS.mediumGiftMode: 'jetpack' | 'kart'`.
- **🎁 Large gift** — rocket: +100% speed with a flame trail.
- **❤️ Likes** — every 50 counted likes = +10% speed. Likes count
  at most 10/second per viewer (excess trickles in), so a like bot
  cannot teleport a runner.
- **🔁 Share** — one free boost for your runner.
- **➕ Follow** — join with a 5 m head start (or a boost if you are
  already running).
- **Join (room entry)** — prompted to comment to join the race.

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Comment (any) | Joins as a runner | Once per viewer per race; grid cap, rest queue |
| Gift small (1–99) | Boost +30% | Queued FIFO, one burst per 200 ms |
| Gift medium (100–499) | Jetpack +45% / kart +60% | Alternates by default (setting) |
| Gift large (500+) | Rocket +100% + trail | Queued FIFO, never dropped |
| Like (per 50 counted) | +10% speed | 10/s/viewer counting cap, excess trickles |
| Share | Free boost | Auto-joins if needed |
| Follow | 5 m head start | Boost instead if already running |
| Join (room entry) | "Comment to join" prompt | Cosmetic |

All magnitudes are suggested defaults (not stated on the source
page) and editable in `SETTINGS` at the top of `game.js`.

## The race loop

Join window ("comment to join") → countdown 3-2-1-GO → runners
climb the track in real time as supporters act → first three
across the line take the podium (finishes within 100 ms share the
place as a dead heat), or the race timer expires and the furthest
runners podium → results screen with times, dead heats, top
sponsors and the non-finishers still on the board → next join
window, queued runners in first. Non-finishers can rejoin by
commenting again.

Unattended fallback: bot runners fill 12 lanes and the join →
countdown → race → results loop runs itself (`autoStart: true`;
set false to wait for the streamer's Start button / Space).
Streamer controls: Start Race, Next Race (podium on current
order), Pause. Gifts never trigger the fallback.

HUD: leader distance + metres to go, leader, race timer, runner
mix, leader distance/boost gauges, positions rail (P1–P10) with
live boost icons, top sponsors, all-time wins, trackside feed.

## Edge cases

- **Spam** — likes count at 10/s/viewer with trickle-in; gift
  bursts queue at one per 200 ms; max 3 active boosts per runner,
  extras queue FIFO and carry over.
- **Paid gifts never drop** — an unjoined gifter auto-joins by
  taking over the last-place bot lane mid-race; on a full grid or
  during results the boost banks and reserves a next-race lane.
- **Empty room** — 12 bot runners race a full podium unattended.
- **Dead heat** — two finishes inside `deadHeatMs` (100 ms) share
  the place, announced on the results screen.
- **Disconnect / pause** — race clock, countdown and boost timers
  freeze and resume; wins persist across reloads.

## How to test

```bash
bash tests/run-all.sh 102-crowd-race
```

Or open `http://127.0.0.1:8901/games/102-crowd-race/?sim=1` and
use the simulator panel.

## Test sequence (`tests/sequences/102-crowd-race.json`)

Join prompt, four comments take lanes in the join window, Ava's
50 likes start counting in, Liam's small gift boosts, Maya shares
for a free boost, Zoe's medium gift jetpacks, Ethan follows in
with a head start, Ava's large gift rockets, Maya's medium gift
karts (alternating), more likes/claims/gifts through the race, and
the first three finishers trigger the podium ceremony for the
screenshot.

## Judgment calls

- **Medium gift's two jobs** (jetpack *or* kart): default
  alternates per medium gift so both show on stream;
  `mediumGiftMode` flips it to a fixed jetpack or kart.
- **Like cap vs like boost**: the prompt caps counted likes at
  10/s/viewer *and* prices a boost at 50 likes — excess likes
  trickle in over the following seconds instead of being dropped,
  so 50 tapped likes still earn the boost ~5 s later.
- **Mid-race joins** take over the last-place bot lane with its
  distance, so a late gifter's rocket lands now; comments on a
  full human grid queue for the next race, per the prompt.
- **Seeded pace** (`rngSeed`, mulberry32): same seed = same runner
  pace pattern, so the test podium is deterministic; the seed
  advances across races. `randomizeSeedOnLoad: true` for fresh.
- **Test scale**: base speed 14.2 m/s (real ~1.2 for 60–120 s
  races), join window 2.4 s (real 30 s), countdown 1.2 s (real
  3 s), boost 2.4 s (real 3–5 s), race timer 16 s (real 2 min),
  results 4.2 s (real 15 s) so the harness reaches a real podium;
  real values are in the settings comments.
- **Music**: no audio files ship (offline rule); the engine synth
  plays countdown beeps, the GO fanfare, boost whooshes and
  podium fanfares.

## Deviation from the prompt

The prompt's web/canvas recommendation is followed: a bright
cartoon stadium track runs vertically up the frame toward a
chequered finish gantry, with floodlights, animated grandstand
crowds, officials and a positions rail tracking P1–P10. Runners
are detailed canvas athletes (faces, hair/headbands, kit singlets
with bib numbers, run-cycle arms/legs, idle stretching, boost
sweat and speed trails); jetpacks, karts and rockets are drawn
rigs with flame trails. The podium ceremony keeps the scene
dominant under a compact card: top-3 athletes with medals on the
steps, winner lifting the trophy, confetti and clapping
teammates — CSS/canvas only, no external assets, fully offline.
The camera shows the whole 100 m instead of panning, so every
runner stays visible at phone size.
