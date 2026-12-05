# 111 Aquarium

A living tank where every viewer gets their own fish, named and
avatar-tagged. Gifts grow your fish goldfish → tropical → angelfish →
turtle → shark; big fish hunt fish two or more stages smaller; eaten
fish respawn as goldfish with a "times eaten" count. No global
game-over: the ecosystem persists, with periodic feeding frenzies
(double growth) and a biggest-fish crowning ceremony.

## How viewers play
- **Join:** no keyword required — your first comment, gift, like,
  follow, share or join spawns your fish with your name + photo.
  Commenting **`fish`** or **`me`** explicitly claims one. One fish
  per viewer; tank cap 40, extras queue visibly as "waiting to swim
  in" and their gift growth banks until they swim in.
- **Gifts grow YOUR fish:** small +8 growth, medium +20, large +55
  (a full stage jump), plus +1 per 50 coins. Growth applies at a
  capped rate; spam-gift excess banks as visible `+N` credit on your
  name pill. Unjoined gifters auto-claim a fish — paid gifts never
  drop (FIFO queue).
- **Hunting:** turtles and sharks chase fish 2+ stages smaller
  (small fish flee). A meal gives the predator +6 growth and starts
  its hunt cooldown; the prey respawns as a goldfish. Shark cap 3 —
  a fourth shark's growth banks just below shark size until a slot
  frees.
- **Likes:** every 100 likes drops food pellets; fish race to nibble
  (+2 growth for whoever reaches a pellet). **Share** = food burst.
  **Follow** = sparkle spawn (existing fish get +2 growth).
  **Later comments** make your fish do a bubble-ring flip, once per
  30 s.
- **Streamer:** `C` / button crowns the biggest fish now, `F` starts
  a feeding frenzy, `H` toggles hunting, Reset clears the tank.
  Frenzy/crowning timers are the unattended fallback
  (`autoEvents: false` makes them streamer-only); streamer input
  pre-empts them, gifts never trigger them. Five ambient AI fish
  keep an empty room alive. Fish sizes/crown persist 30 min across
  reloads.

## Input → action (as implemented)
| Input | Effect |
|---|---|
| Comment `fish` / `me` (or any first action) | Claim your fish |
| Later comment | Bubble-ring flip trick (30 s cooldown) |
| Gift small / medium / large | +8 / +20 / +55 growth (+1 per 50 coins), ×2 in frenzy |
| Big fish touches 2+-stages-smaller fish | Eats it; prey respawns as goldfish, predator cooldown |
| 100 likes | Food pellet drop, fastest fish nibbles +2 |
| Follow | Sparkle spawn (+2 growth if you already swim) |
| Share | Food burst |
| Join | Fish spawns with a welcome float |

## SETTINGS (top of `game.js`)
`stages` (names/emoji/thresholds/sizes), `growthByTier`,
`growthPerCoins`, `growthApplyPerSec`, `huntEnabled`, `huntStageGap`,
`huntMinStage`, `huntCooldownMs`, `respawnMs`, `eatGrowth`,
`sharkCap`, `tankCap`, `ambientFish`, `likesPerFoodDrop`,
`pelletsPerLikeDrop/Share/Frenzy`, `foodGrowth`, `autoEvents`,
`frenzyIntervalMs`, `frenzyMs`, `crownIntervalMs`, `ceremonyMs`,
`trickCooldownMs`, `leaderboardRows`.

## Judgment calls / defaults
- Every value the prompt flags as not stated / suggested default is a
  SETTINGS entry above (stage thresholds, gift growth, hunt gap and
  cooldown, respawn delay, tank/shark caps, food rules, frenzy and
  crowning cadence).
- Test-shortened timers (real values in SETTINGS comments): frenzy
  every 8 s (real 15 min) for 3.5 s (real 60 s); crowning every
  13.5 s (real hourly), ceremony 4.5 s (real 15 s); hunt cooldown
  6 s (real 20 s); respawn 3 s (real 10 s). For a real stream,
  restore the real values.
- Turtle is the stage-4 form (prompt: "turtle/ray" — turtle emoji
  reads better at size); turtles can hunt goldfish/tropical fish.
- Eaten fish lose banked credit along with their size; ambient fish
  are edible and respawn, but never appear on the leaderboard.

## Deviation
Prompt recommends Unity/Godot bright 3D. This is a canvas stand-in
with original vector art: layered tank (rock arch + ruin columns,
distant fish silhouettes, drifting jellyfish, god rays, coral, sea
fans, anemones, treasure chest, crab, foreground kelp), five detailed
stage characters (goldfish → shark, each with face, fins, idle swim
animation and hunt/flee/happy expressions), particles on gifts,
stage-ups, tricks and crowning, name pill + circular photo/initial
avatar over each viewer fish, engine synth audio only (bloops, gulp
thud, shark/crowning fanfare), fully offline.

## Test
`bash tests/run-all.sh 111-aquarium` — sequence claims fish by join,
`fish` and `me`, feeds the tank with likes/share/follow, grows Ava
through small/medium/large gifts into a shark that hunts, and
reaches the biggest-fish crowning ceremony.
