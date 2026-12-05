# Dish Pan-ic! — TikTok LIVE Game

A frantic dish-washing shift: the **streamer** scrubs, rinses and
stacks plates against the clock while viewer gifts throw
cockroaches, blackouts and earthquakes at the kitchen — and a
strict boss watches every plate. This is a streamer-played game
with viewer sabotage/help: the source page names **no join
keyword, so none is invented** — viewers participate through
likes, comments and gifts, not by joining a queue. The on-screen
instruction says it plainly: "Gifts sabotage the kitchen — likes
help wash!"

## Streamer controls (manual play is primary)

- **🧽 Scrub** — hold the SCRUB button, hold SPACE, or hold
  anywhere on the sink (mouse/touch). Manual scrubbing is the
  fastest input in the game.
- **🚿 Rinse** — tap the RINSE button or press R once the plate
  is 100% scrubbed.
- **🍽️ Stack** — tap the STACK button or press S / Enter once
  rinsed. The stack count rises and the next dirty plate arrives
  from the conveyor.
- **🪳 Shoo** — click/tap each cockroach; scrubbing is blocked
  until they are all gone.

**Idle assist (documented, default ON):** a kitchen helper
scrubs, rinses, stacks and shoos roaches *slowly*, and only
while the streamer has not touched the controls for
`assistIdleMs` (2.5s). It is labelled on screen, always slower
than manual play, and any manual input pauses it instantly. It
exists so an unattended OBS source (and the test harness) still
plays a shift; set `assistEnabled: false` for a pure manual
shift. It never replaces the streamer controls above.

## Objective, win / lose / end

Plates arrive on a conveyor at a rising rate; each must be
scrubbed → rinsed → stacked. **Pass:** finish the shift timer
with the plate target met and fewer than 3 failed plates — the
boss nods at inspection. **Fail:** timer ends short of target or
with 3+ failed plates. **Early end:** failed plates reach the
fail limit (5) and the boss blows up on the spot. A dirty plate
left waiting on the conveyor too long (`platePatienceMs`) is
failed by the boss and binned. After the results screen
(plates washed/failed, disasters survived, top saboteur and top
helper) a countdown starts the next shift.

## Input → action table

Gift mapping is not stated on the source page beyond "viewers'
gifts bring cockroaches, blackouts and earthquakes" — the
mapping below is the prompt's suggestion, exposed as settings.

| Input | Effect |
|---|---|
| Like | Batched scrub-power boost for a few seconds; liker credited as helper |
| Comment (any) | Boss reacts in his speech bubble; tiny hype tick (boss mood +1, setting `commentHype`) |
| Gift small (1–99) | 🪳 Cockroaches scatter over the sink — click to shoo before scrubbing resumes |
| Gift medium (100–499) | 🌑 Blackout: kitchen dark except the sink light, work slows |
| Gift large (500+) | 🌍 Earthquake: kitchen shakes, plates slide, one stacked plate falls and must be re-washed |
| Follow | ✨ Clean-plate bonus: one plate auto-rinses (banked if none is ready) |
| Share | ✨ Clean-plate auto-rinse bonus for the sharer |
| Join (room entry) | Welcome flash only — no queue, no join keyword |

Blackouts and earthquakes are **telegraphed** (warning banner
before they hit, `disasterTelegraphMs`). Concurrent disasters
cap at 2 with a pending queue capped at 5 (extras fizzle with a
feed note), and each gifter can trigger one disaster per 10
seconds. Disaster callouts and the saboteur/helper boards show
viewer name + photo.

## HUD

Shift timer, plates stacked vs target (progress bar + count),
failed-plate count vs fail limit, boss mood face + meter, scrub
power multiplier, conveyor of waiting dirty plates (urgent ones
glow red), current plate stage/scrub %, clean stack, disaster
warning banner, top saboteurs / top helpers, kitchen feed.

## Edge cases

- **Spam** — likes batched, disaster concurrency + queue caps,
  per-gifter disaster cooldown.
- **Empty room** — plates still arrive; the streamer (or the
  idle helper) plays a calm shift with no disasters.
- **Streamer idle** — dirty plates pile up and boss mood drops
  visibly; the idle assist keeps the shift moving slowly.
- **Disconnect** — the shift timer and all game timers pause
  while disconnected and resume on reconnect; shift number,
  session totals and saboteur/helper boards persist via the
  engine store.
- **Earthquake with an empty stack** — plates slide and shake,
  nothing falls.

## Streamer controls / settings

Edit `SETTINGS` at the top of `game.js`: shift length, plate
target, pass/fail limits, setup/results lengths, plate arrival
rate and patience, manual vs assist scrub rates, assist on/off
and idle delay, like scrub-boost strength, comment hype on/off,
gift → disaster mapping per tier, roach count, blackout/earthquake
durations, telegraph time, max concurrent disasters, disaster
queue cap, per-gifter cooldown, boss strictness (mood swings are
in code beside each event).

## How to test

```bash
bash tests/run-all.sh 068-dish-panic
```

Or open `http://127.0.0.1:8901/games/068-dish-panic/?sim=1`,
use the simulator panel for viewer events, and play the sink
with mouse/keyboard. The harness drives viewer events only; the
documented idle assist plays the shift so inspection/results are
genuinely reached.

## Test sequence (`tests/sequences/068-dish-panic.json`)

Join (welcome flash), comments (boss bubble + hype), like bursts
(scrub power), small gift (cockroaches), medium gift
(telegraphed blackout), share + follow (auto-rinse bonuses),
large gift (telegraphed earthquake, stacked plate falls to
re-wash), a second small gift from another gifter (queued while
two disasters are active), more likes/comments. The shift timer
expires inside the harness window, so the screenshot shows the
boss inspection results screen with stacked/failed counts,
disasters survived and top saboteur/helper.

## Judgment calls

- **Gift → disaster mapping** is the prompt's suggestion (small
  = roaches, medium = blackout, large = earthquake), editable.
  No opposite-job tier conflict was encountered.
- **Test scale:** setup 1.8s (real 15s), shift 18s (real 180s),
  target 5 plates (real 20), telegraph 1.2s (real 3s) so the
  harness genuinely reaches inspection/results. Real values are
  in `SETTINGS` comments.
- **Failed plates** come from dirty plates left waiting past
  `platePatienceMs`; the prompt's fail limit (5) and pass rule
  (fewer than 3 failed) are implemented as stated.
- **Auto-rinse bonus** banks as a token when no plate is ready
  to rinse, and applies to the next scrubbed plate.
- **Idle assist** defaults ON (labelled on screen, slower than
  manual, pauses on any manual input) so the shift plays
  unattended; manual controls remain the primary way to play.
- **Audio** is the engine synth (scrub/rinse pops, stack chime,
  disaster thuds, boss fanfare/sad trombone); no audio files
  ship (offline rule).

## Deviation from the prompt

The prompt suggests Unity/Godot for a 2D/light-3D kitchen. This
build is a **detailed 2D canvas stand-in** (graphics redo):
tiled kitchen with window, clock, menu board, jar shelf and
hanging pans; canvas boss character (suit, clipboard, mood
expressions, foot-tap, steam when angry) and washer character
(apron, rubber gloves, circular sponge scrubbing, panic/celebrate
reactions); soapy sink with faucet stream, plate dirt that fades
as you scrub, clean-plate stack, drawn clickable roaches,
blackout vignette and a shaking scene for earthquakes — no
external assets, works fully offline.
