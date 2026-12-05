# 104 — Dead Run

A zombie endless run: one survivor sprints through a ruined city toward
the safe zone while the chat's gifts spawn named zombies — or arm the
survivor. Reach the safe zone to win; lose all 3 hearts and the run ends
with distance as the score. Each completed run starts a longer route.

## How to play (chat)

| Input | Effect |
|---|---|
| Comment `RUN` | Join the supporter rail; top supporter's photo becomes the hero's badge |
| Gift (small) | Spawns a zombie carrying the sender's name + photo |
| Gift (medium) | **Brute zombie** (2 shots to drop) — default; see opposite-job note |
| Gift (large) | **Horde wave** (5 zombies) — default; see opposite-job note |
| Like | Stamina trickle: every 50 likes = +5% speed for 5 s (batched, stacks) |
| Share | Aid drop: bandage (+1 ❤️) if hurt, else +3 ammo (per-viewer cooldown) |
| Follow | +25 m head start banked for the next run |
| Join | Prompted to gift or share (cosmetic) |

The survivor auto-runs, auto-fires at zombies in range while ammo lasts,
and auto-jumps/slides obstacles (unattended fallback, `autoDodge`
setting). The streamer can pre-empt with the Jump/Slide/Shoot buttons or
arrow keys / Space. Obstacles and stray zombies keep an empty room
watchable and ending naturally.

## Opposite-job tiers (judgment call)

The prompt gives medium gifts two opposite jobs (brute zombie **or** arm
the survivor) and large gifts two opposite jobs (horde **or** supply
drop). Defaults pick the sabotage side, matching the concept line
("gifts spawn named zombies"). Flip `mediumGiftMode: 'arm'` and/or
`largeGiftMode: 'supply'` in `SETTINGS` (top of `game.js`) to make those
tiers help instead. `calmMode: true` converts horde gifts into supply
drops. Paid gifts never drop: hordes over the global cap queue FIFO,
and gifts sent during the results ceremony carry into the next run.

## Settings

All suggested defaults are editable in `SETTINGS` at the top of
`game.js`: route length/growth, speed + ramp, hits to death, ammo/armour,
gift modes, horde size/cap, likes-per-boost, aid magnitudes, follow head
start, obstacle/stray rates, seeded RNG (`rngSeed`,
`randomizeSeedOnLoad`). Test-shortened values (300 m route, 38 m/s) carry
the real-stream values (1,000 m, ~6 m/s, +250 m/run, 15 s horde cap,
60 s rescue cooldown) in comments.

## Deviation

The prompt asks for a moody 3D ruined city (Unity/Godot, chase cam).
This build is a CSS/emoji stand-in: dusk skyline, scrolling road,
bright readable hero, named zombie entities approaching from the
horizon, safe-zone marker, distance/hearts/speed HUD, last-events feed.
Audio is engine synth only (groan-ish low tones, shots, thuds, fanfare).

## Test

`bash tests/run-all.sh 104-dead-run` — the sequence joins the rail,
spawns a zombie, a brute and a horde, boosts with likes, drops aid,
banks a follow head start, and runs to the safe-zone ceremony.
