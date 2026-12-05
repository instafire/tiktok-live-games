# 118 Chicken Cross

A voxel road-crossing runner: the chicken hops lane by lane across
grass, roads with cars, rivers with logs and train tracks. Help gifts
make it fly forward; sabotage gifts send a car with the gifter's name
at it. Flattened, drowned or eagle-snatched ends the run with a recap;
reaching the far side is celebrated; either way a new chicken spawns.
Best distance, finishes and helper/saboteur boards persist.

## How viewers play
- **Gift mapping (default, `giftMode: 'cheapSabotage'`):** small gifts
  are sabotage — a named car speeds at the chicken's lane; medium
  gifts fly it forward 2 lanes, large 3 lanes, and 2000+ coins is a
  golden mega-flight of 5 lanes. Flip `giftMode` to `'cheapHelp'` to
  invert it: small helps (+2), medium/large send cars (large faster),
  2000+ sends a two-car wave. Which gifts help vs sabotage is not
  stated on the source page — this is the documented default.
- Any gift registers the gifter on the contributor strip (🪽 helper /
  🚗 saboteur, name + avatar). Concurrent named cars cap at 3; overflow
  queues FIFO and flights/hops queue too — paid gifts never drop, and
  queues carry into the next run.
- **Likes:** every 100 likes = one free forward hop (it waits for a log
  rather than drowning the chicken). **Share** = one free hop.
  **Follow** = a heart above the chicken. **Comment `go`** = cheer
  feather burst; other comments show in chat. **Join** = welcome.
- Rivers always have logs (never a zero-log river); riding a log drifts
  the chicken, and a help flight's wings carry over a logless river
  landing. Idle too long (12 s without progress) and the eagle swoops.
- **Streamer:** ↑/Space hop, ←/→ sidestep, ↓ step back, buttons, and an
  autopilot toggle. Unattended fallback: autopilot hops, waits for
  survivable gaps/logs and emergency-dodges named cars so an OBS
  source never stalls; streamer input always pre-empts (pausing
  autopilot 6 s) and gifts never trigger the fallback.

## Judgment calls / defaults
- No join keyword is stated, so there is no sign-up: gifts are the
  participation, `go` is the cheer keyword.
- The prompt's run is endless with distance as the score. A test-scale
  far-side finish (`goalLanes: 22`) gives the harness a genuine ending
  (victory ceremony, then a new chicken); set `goalLanes: 0` for the
  real endless mode, where `milestones` (real: 10/25/50) celebrate
  instead. Other test-shortened values, real ones in SETTINGS
  comments: ceremony 4.5 s (real 5 s), milestone at 10.
- Sabotage cars spawn on the chicken's current lane even on grass, so
  the threat is always real and always dodgeable by hopping; a
  one-lane dodge inside 1.6 columns counts as a near miss.
- Traffic speeds up slightly with distance (`difficultyRampPerLane`);
  trains telegraph with blinking crossing lights.

## Deviation
Prompt recommends Unity/Godot 3D voxel with an isometric follow cam.
This is a canvas stand-in: a character chicken (comb, scarf, flapping
wings, panic/squawk reactions, X-eye death with circling stars) hopping
dressed lane bands — checker grass with trees/flowers/rocks, speckled
asphalt with curbs, rivers with foam/lily pads/reeds and bark-ringed
logs, gravel tracks with crossing signals and a detailed train —
detailed cars with drivers, headlight beams and spinning wheels (named
sabotage cars get warning stripes and a name plate), hedge borders,
feather/exhaust/steam particles, a follow camera scrolling lane by
lane, engine synth audio only (hop bawks, horns, fanfare, sad
trombone), fully offline.

## Test
`bash tests/run-all.sh 118-chicken-cross` — sequence joins, cheers,
like-hops, follows, shares, a small sabotage car, medium/large help
flights and a 2500-coin golden flight, and the chicken reaches the
far side for the victory ceremony (or gets flattened trying).
