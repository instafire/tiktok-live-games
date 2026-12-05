# 110 Castle Road

A calm bike ride through four painted lands — green meadows, snowy
peaks, sea cliffs, sky islands — to the giant castle before sunset.
No traps, no win/lose: arrival is celebrated, then a new run begins.
Session totals: castles reached + distance travelled. Sunset lighting
progresses across the run and pauses at golden hour until arrival, so
it never goes fully dark mid-run.

## How viewers play
- **Gifts send magic:** small = 💨 tailwind (+speed, stacks to a cap),
  medium = 🛡️ shield bubble, large = 🎈 hot-air balloon scenic flight,
  2000+ coins = 🐉 sky dragon. Balloon/dragon queue FIFO instead of
  overlapping; effect timers pause at campfires; overflow carries
  into the next run — paid gifts never drop.
- **Comments** float as named petals/fireflies on the road; during a
  campfire rest, a comment seats you at the fire with name + avatar
  (one seat per viewer per rest, overflow counted).
- **Likes** fill the scenery meter (100 = petal bloom). **Follow**
  lights a named lantern on the path. **Share** bursts petals.
  **Join** floats a firefly welcome. No sign-up step.
- **Streamer:** autopilot rides unattended by default (prompt: either
  can ride); hold Space / Pedal to add speed, `C` calls a rest,
  autopilot toggle button. Gifts never trigger the fallback.

## Judgment calls / defaults
- Four gift effects on three engine tiers: dragon sits above a coin
  threshold (`dragonCoinsThreshold: 2000`), the rest map by tier in
  `giftByTier` — both editable in SETTINGS.
- Calm mode is locked on by default (prompt: no traps): wind gusts
  are visual only and the shield is cosmetic. Flip `calmMode: false`
  and gusts slow the rider unless a shield blocks one.
- Test-shortened scales (real values in SETTINGS comments): land
  distance/speed compressed so a full 4-land run + 3 campfires +
  arrival fits the harness; rest 2.4 s (real 60 s), tailwind 2.5 s
  (real 10 s), balloon 2.2 s (real 8 s), dragon 3 s (real 10 s),
  ceremony 4.5 s (real 15 s). For a real stream raise `landDistance`
  and lower `baseSpeed` to ~3–5 min per land.
- `rotateLandOrder` optionally starts each run one land later.
  Progress (land, distance, castles, lanterns, boards) persists
  30 min across disconnects/reloads.

## Deviation
Prompt recommends Unity/Godot painted 3D. This is a canvas stand-in:
parallax painted layers per land, emoji rider/balloon/dragon/castle,
engine synth audio only (soft chimes, no music/birdsong files),
fully offline.

## Test
`bash tests/run-all.sh 110-castle-road` — sequence rides all four
lands, seats commenters at three campfires, fires tailwind, shield,
balloon and dragon gifts, and reaches the castle arrival ceremony.
