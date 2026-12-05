# 114 Blade Arena

A spinning saw-blade battle. Every viewer enters as a blade with
their profile photo as the hub and their name beneath; blades drift,
hunt and clash in a riveted steel pit, chipping each other's
durability with sparks on every hit. Last blade standing wins the
round — or, at timer expiry, the blade with the most durability
(ties on durability + knockouts share the crown). Champion is
crowned with top-3 + most-knockouts results, then the next round
auto-starts.

## How viewers play
- **Join:** tap (**like**) or comment **join** / **blade** (⚔️/🪚
  also work). One blade per viewer per round, spawning at the arena
  edge. Late joiners during battle enter smaller with 75% durability.
  Arena cap 24 — overflow queues for the next round, never drops.
- **Gifts power your blade:** small = 🌀 spin-up (faster spin +
  lunge), medium = 🔪 sharp edge (+60% damage for a while),
  large = 🛡️ shield ring (blocks one hit), 2000+ = 👑 golden blade
  (bigger, shielded, sharp, +durability). Unjoined gifters auto-join
  first. Per-blade power cooldown; extra gift powers queue FIFO and
  carry into the next round if your blade fell — paid gifts never drop.
- **Likes** spin your own blade faster (capped); every 20 likes from
  anyone gives a random blade a spin burst. **Comments** cheer your
  blade (spark + spin). **Follow** spawns you with a sparkle
  entrance. **Share** spawns you and raises a one-time shield.
  **Join** (entering the room) floats a welcome — tap or comment to
  actually spawn.
- **Streamer:** Space / Start button begins the battle (or next
  round from the ceremony) and pre-empts the lobby timer; `E` crowns
  the current leader now; auto-rounds toggle. Auto-rounds are the
  unattended fallback (lobby → battle → crown → next round, hands-
  free for OBS; the battle timer always crowns). Gifts never trigger
  the fallback. Below 2 blades the pit shows a waiting state with an
  ambient demo blade.

## Input → action (as implemented)
| Input | Effect |
|---|---|
| Like (tap) | Spawn your blade; further likes spin it faster |
| Comment "join" / "blade" | Spawn your blade at the edge |
| Other comment | Cheer spark + spin on your blade |
| Gift small | 🌀 spin-up |
| Gift medium | 🔪 sharp edge (+damage, timed) |
| Gift large | 🛡️ shield ring (blocks one hit) |
| Gift 2000+ | 👑 golden blade (size + shield + sharp + durability) |
| Follow | Sparkle-entrance spawn |
| Share | Spawn + one-time shield per round |
| Join | Welcome float (tap/comment to spawn) |

## SETTINGS (top of `game.js`)
`lobbyMs` / `lobbyMinMs` / `minBladesEarlyStart` 4 /
`minBladesToBattle` 2 / `battleMs` / `ceremonyMs` (test-shortened;
real values in comments — lobby 30 s, battle 3 min, ceremony 10 s),
`autoStartNextRound` (fallback on/off), `arenaCap` 24,
`bladeRadius`, `lateJoinRadius`, `lateJoinDurabilityFactor`,
`durability` (test 70, real 100), `baseDamage`, `clashCooldownMs`,
`bladeSpeedCap`, `steerAccel`, `baseSpin`, `spinBoostCap`,
`giftByTier`, `largeGiftPower` (`shield` default / `size`),
`goldenCoinsThreshold` 2000, `powerCooldownMs` (test 2 s, real 5 s),
`sharpMs`, `sharpDamageMul`, `spinGiftBoost`, `sizeGiftRadius`,
`likeBoostPerLike`, `likeBurstEvery` 20, `likeBurstBoost`,
`shareShieldOncePerRound`, `commentCooldownMs`, `rngSeed`,
`leaderboardRows`, `saveIntervalMs`.

## Judgment calls / defaults
- Large gift was "shield **or** size boost": default is the shield
  ring; `largeGiftPower: 'size'` flips it. The 2000+ golden blade
  (all powers at once) is an added top tier above large.
- Damage scales with attacker spin/sharpness and slightly with the
  **target's** size, so one dominant big blade still takes
  meaningful chip damage. Knockout credit goes to the last hitter.
- Eliminated viewers can't respawn mid-round (they cheer); their
  queued gift powers carry to their next-round blade.
- Wins / hall of champions / last champion persist 30 min across
  disconnects/reloads; the engine freezes events while disconnected
  and replays them on reconnect.
- Test-shortened timers/durability (real values in SETTINGS
  comments) so lobby + battle + crowning fits the harness sequence.

## Deviation
Prompt recommends Unity/Godot with optional 3D; this is a canvas
stand-in: top-down riveted pit, toothed saw discs drawn per blade
with photo hubs, spark particles, wobble/flash on damage, engine
synth audio only (clangs, power-up stings, shatter thud, fanfare),
fully offline.

## Test
`bash tests/run-all.sh 114-blade-arena` — sequence spawns blades by
comment, tap, follow and share, fires spin/sharp/shield/golden gifts
(including 2500 coins), bursts likes, cheers, and reaches a crowned
champion ceremony.
