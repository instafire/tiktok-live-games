# 112 Midnight Delivery

A 2 AM horror chase: a delivery rider races dark streets pursued by
ghosts, and chat picks a side — **HAUNT** him or **PROTECT** him.
Rider reaches the delivery point (or survives the round timer) =
PROTECT wins the round; ghosts drain his nerve to zero = HAUNT wins.
First side to 3 round wins takes the night, then a new night begins.
Sides and series persist across rounds and reloads (30 min).

## How viewers play
- **Join a side:** comment **`HAUNT`** or **`PROTECT`**
  (case-insensitive, anywhere in the message). Your name joins that
  side's roster; commenting the other word switches sides
  (`sideSwitchAllowed`). Every HAUNT comment also sends one ghost
  (cap 15 concurrent, excess queues and carries over — including
  into the next round). Every PROTECT comment adds +2% rider speed
  for 5 s (stacks to +20%) and repairs 2 nerve.
- **Gifts help YOUR side** (see judgment call below):
  - HAUNT small = one **big ghost**; medium = **ghost wave ×3**;
    large = **horde ×6 + fog** that slows the rider.
  - PROTECT small = **speed boost** + nerve; medium = **light
    barrier** (2 charges, repels ghost contact); large = **holy-light
    blast** repelling every ghost + speed + nerve (converts to a
    barrier if no ghosts are out, so it is never wasted).
  - A gifter with no side is auto-backed to PROTECT and joins that
    roster — paid gifts never drop (FIFO queue; protect effects
    gifted during side-pick/results bank and land at chase start).
- **Likes:** every 100 likes flares the streetlights, +5% rider
  speed (stacks to +20%). **Follow** joins you to the smaller side
  (or keeps your side). **Share** fires a burst for your side
  (HAUNT: 2 ghosts; PROTECT: barrier + speed); sideless sharers
  auto-back PROTECT. **Join** prompts you to pick a side.
- **Streamer:** `S` / button starts the chase early (otherwise it
  auto-starts — the unattended fallback, `autoStart: false` disables
  it); ↑/↓ or W/S steers the rider and pre-empts the autopilot
  dodging fallback (`autopilot: false` disables that); Space / Horn
  scatters nearby ghosts (6 s cooldown); Reset starts a fresh night.
  Gifts never trigger the fallbacks.
- **One-sided rooms:** ambient ghosts drift out of the fog whenever
  fewer than 2 ghosts are active, so a protect-only room still gets
  a chase and the rider can still win on distance/timer.

## Input → action (as implemented)
| Input | Effect |
|---|---|
| Comment `HAUNT` | Join/switch to HAUNT + spawn 1 ghost (queued at cap) |
| Comment `PROTECT` | Join/switch to PROTECT +2% speed 5 s, +2 nerve |
| Gift, HAUNT side | small big ghost · medium wave ×3 · large horde ×6 + fog |
| Gift, PROTECT side | small speed · medium barrier ×2 · large holy blast |
| Gift, no side | Auto-back PROTECT (see below), gift applies |
| 100 likes | Streetlight flare, +5% speed |
| Follow | Join smaller side (or keep yours), +points |
| Share | Burst for your side |
| Join | Welcome + pick-a-side prompt |

## SETTINGS (top of `game.js`)
`deliveryDistance`, `baseSpeed`, `roundTimerMs`, `sidePickMs`,
`resultsMs`, `seriesWins`, `autoStart`, `riderHealth`,
`scareDamage`, `ghostCap`, `ghostBaseSpeed`, `bigGhostSpeedBonus`,
`ambientGhostFloor`, `ambientGhostIntervalMs`, `horrorIntensity`,
`sideSwitchAllowed`, `commentCooldownMs`, **`giftSideMode`**,
**`unjoinedGiftSide`**, `followJoinSide`, `protectCommentSpeedPct/Ms/
Repair`, `protectSpeedCapPct`, `likesPerStreetlight`, `likeSpeedPct/
Ms/CapPct`, `shieldMs`, `fogMs`, `fogSpeedFactor`, `autopilot`,
`hornCooldownMs`, `leaderboardRows`.

## Judgment calls / defaults
- **Gift side (source page does not state it):** default is
  `giftSideMode: 'gifter'` — a gift helps the gifter's own side,
  with HAUNT gifts sending ghosts/fog and PROTECT gifts sending
  barrier/speed/holy light. Flip `giftSideMode` to `'protect'` or
  `'haunt'` to make every gift help that side. Sideless gifters
  auto-back `unjoinedGiftSide: 'protect'` (the rider is the
  protagonist; flippable to `'haunt'` or `'balance'`) instead of
  being prompted away, so paid gifts never drop.
- Catch rule: ghost contact costs 16 of 100 nerve (barrier charge
  blocks it); nerve 0 = caught. Delivery is checked before a catch
  each tick, so reaching the door on the same tick a ghost touches
  him counts as delivered (shown in results copy).
- Test-shortened scales (real values in SETTINGS comments):
  side-pick 2.5 s (real 30 s), round timer 25 s (real 3 min),
  results 5 s (real 12 s), rider speed 38 m/s test scale (real
  ~2.4 m/s over the stated 400 m), like-speed 5 s (real 10 s),
  ambient ghosts every 4 s (real 9 s). For a real stream restore
  the real values; the chase then fills the 3-minute timer.

## Deviation
Prompt recommends Unity/Godot third-person 3D chase cam. This is a
canvas 2.5D side-chase stand-in with original vector art: layered
night street (sleepy crescent moon, bats, skyline, houses with lit
windows and chimney smoke, bare trees, picket fence, flickering
streetlights with moths, wet road with puddles/crosswalk/hydrant,
fog banks), a detailed rider (helmet, scarf, jacket, expressions —
scared when ghosts close in, celebrating on delivery) on a scooter
with spinning wheels, headlight beam and glowing delivery box,
expressive sheet ghosts with reaching arms (big ghost crowned,
carries its sender's photo/initial), protector paper-lantern orbs
with names orbiting the rider, particles for gifts/holy light/
scares/confetti, heartbeat thuds as ghosts close in, engine synth
audio only, fully offline.

## Test
`bash tests/run-all.sh 112-midnight-delivery` — sequence picks both
sides by keyword, likes/follow/share, HAUNT small gift (big ghost),
PROTECT medium gift (barrier), PROTECT large gift (holy blast), an
unjoined gifter auto-backed to PROTECT, a side switch, and reaches
the delivered results screen.
