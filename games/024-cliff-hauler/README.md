# Cliff Hauler — TikTok LIVE Game

A truck-driving challenge: haul an exaggerated long trailer along a
narrow foggy cliff road high above a valley. Chat builds guard rails
or sends goats, rockfalls and fog. Reach the delivery point without
falling off.

## How to play (viewers)

- **🎁 Gift, small tier** — a **guard rail segment** ahead of the truck
  (help). This is the resolved default for the small tier — see
  "Judgment calls" below.
- **🎁 Gift, medium tier** — a hazard, alternating **goat** (wanders
  onto the road, blocks and knocks the trailer) / **rockfall** (rocks
  drop ahead, hitting one whips the trailer sideways).
- **🎁 Gift, large tier** — the **road-crew convoy**: 3 rail segments,
  fog cleared, rocks cleared.
- **❤️ Like** — tiny speed boost, batched (4s per like bucket).
- **Comment** — roadside ticker only.
- **Follow** — one **free rail segment**.
- **Share** — ticker only.
- **Join** — welcome only.

Gifted rails and hazards carry the sender's name tag on the road.

## The loop

Truck starts at the road start → auto-drives along the cliff edge
(the streamer can also steer with the on-screen buttons or ←/→ keys)
→ chat gifts add rails and hazards → survive to the next checkpoint
→ the road gets narrower and foggier → reach the end = delivery,
fanfare, next run harder. One run is 3–6 minutes; 3 checkpoints per
run. Falling restarts from the last checkpoint after a short penalty;
the delivery counter (completed runs tonight) is the session score.

## Hazards, limits, fairness

- Hazards are rate-limited per type (goat 5s, rockfall 4s, fog 6s);
  a gift inside the cooldown is counted as rate-limited, never
  silently dropped — no insta-kill, no permanent fog (fog caps at
  0.85 and thins back to baseline).
- Rails cap at 6 segments ahead of the truck.
- Empty room: the Road Crew bolts on a baseline rail every 12s while
  fewer than 2 are ahead, so the run stays winnable; hazards are rare
  (only gifted ones exist).
- Disconnect: the truck pauses and resumes on reconnect; the run,
  rails and hazards persist.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: road length and
checkpoint count, truck speed and steering sensitivity, gift → rail /
hazard mappings and tier thresholds, hazard rate limits, fog baseline,
auto-drive vs manual steering (`SETTINGS.autoDrive`), and
checkpoint-restart vs full-restart (`SETTINGS.checkpointRestart`).

## How to test

```bash
bash tests/run-all.sh 024-cliff-hauler
```

Or open `http://127.0.0.1:8901/games/024-cliff-hauler/?sim=1`
and use the simulator panel.

## Test sequence (`tests/sequences/024-cliff-hauler.json`)

Covers: join, comment (ticker), likes (speed boost), a small gift
(rail placed), two medium gifts (goat, then rockfall via alternation),
a large gift (road-crew convoy), follow (free rail), share (ticker),
and 20 hazard gifts in 10 seconds (rate limit respected — most are
counted as rate-limited, hazards never flood the road).

## Judgment calls (decided for this build)

- **Small tier does double duty in the prompt** (rail = help, fog =
  hazard). Default: small tier = **guard rail (help)**; fog is a
  medium-tier hazard alongside goat/rockfall (reachable in code via
  `sendFog`, and assigned to the small tier if
  `SETTINGS.smallTierIsHelp` is flipped to `false`).
- Medium tier alternates goat / rockfall (`SETTINGS.mediumTierAlternates`);
  flip it off and every medium gift is a goat.
- Large tier is not assigned in the prompt: large = road-crew convoy
  (3 rails + fog/rocks cleared), the "big help" counterpart to the
  medium hazards.
- One continuous road with distance checkpoints (3000 m, checkpoints
  at 750 / 1500 / 2250 m); falling restarts from the last checkpoint
  (`SETTINGS.checkpointRestart`, flip to `false` for full restart).
- Cliff drop is on the left; the mountain wall on the right bounces
  the truck back with a speed penalty instead of a fall.
- Auto-drive ON by default; the streamer steers by nudging with the
  buttons / arrow keys, which works in either mode.
- A checkpoint restart carries a 2s no-fall grace period so the truck
  cannot instantly re-fall on the same stretch of edge.
