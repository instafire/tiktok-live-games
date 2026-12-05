# Hill Clash — TikTok LIVE Game

A two-team hill-climb tug-of-war: viewers join LEFT or RIGHT, their
vehicles line up on the slopes, and every like, gift, share and
follow pushes the clash-point flag toward the enemy side. First team
to 2 round wins takes the match.

## How to play (viewers)

- **Comment `LEFT` or `RIGHT`** — joins that team and spawns your
  vehicle on your slope. One team per viewer per match; typing the
  other team's word does not switch you.
- **Any other comment, like, share, follow, or join without a team
  word** — auto-balances you to the smaller team (ties go LEFT)
  and spawns a vehicle. The on-screen prompt shows both words.
- **❤️ Likes** — +1 push to your team each, batched every 0.5s,
  capped at 20 push units per second per team, so one tapper
  cannot solo the hill.
- **🎁 Small gift** — turbo vehicle: 3× push for 10s.
- **🎁 Medium gift** — monster truck: 5× push for 15s.
- **🎁 Large gift** — earthquake: shoves the clash point 10% toward
  the enemy instantly (20% in overtime).
- **🔁 Share** — +5 push. **➕ Follow** — spawns a vehicle and
  +5 push.
- **Join** — auto-assigns to the smaller team, spawns a vehicle.

## The loop

Round starts with the clash point at centre → vehicles push
continuously (each vehicle 1×/s, gift vehicles at their
multiplier) while likes/shares/gifts add instant push → the round
ends when the marker is pushed fully into the enemy zone (±100) or
the timer ends (team holding the enemy half wins) → 5s
intermission, marker resets to centre → next round. First to 2
round wins takes the match; after an 8s match-end screen a new
match starts automatically.

## Overtime and ties

- Clash point exactly at centre when the timer ends → 30s overtime
  (10s in the test default) with **double** push values.
- Still tied after overtime → the team with more **unique pushers**
  that round wins; a perfect tie replays the round.

## Edge cases

- **Empty team** — a team with no humans still fields 2 weak NPC
  vehicles (0.3× each) so the game can be demoed; a populated team
  that stalls can still lose to the NPCs, but any real pushing
  beats them.
- **Gift vehicle cap** — max 3 active gift vehicles per team; a
  further gift refreshes the gift vehicle with the shortest time
  left instead of adding a fourth.
- **Vehicle cap** — 12 visible vehicles per team; extra members
  still add push power and are counted as "+N more pushing".
- **Disconnect** — the clash point and the timer freeze; both
  resume on reconnect.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: team names,
words and colours, round/intermission/overtime lengths, match
length (first to N), like push value and per-second cap, gift
multipliers/durations and earthquake strength, NPC count and
strength, vehicle caps, push-to-position conversion rates,
auto-balance on/off.

## How to test

```bash
bash tests/run-all.sh 041-hill-clash
```

Or open `http://127.0.0.1:8901/games/041-hill-clash/?sim=1` and use
the simulator panel.

## Test sequence (`tests/sequences/041-hill-clash.json`)

Covers: join, `LEFT`/`RIGHT` joining, auto-balance (a liker with
no team word lands on the smaller team), likes (push + per-second
cap), small / medium / large gifts (turbo, monster truck,
earthquake), share, follow (vehicle + push), a plain comment, and
more likes. The short test round (15s) ends within the harness
window.

## Judgment calls

- **Round length is 15s in the test default**
  (`roundLengthMs: 15000`) so the harness sees a round end; the
  real stream value is 90s — set it there. Intermission is 5s
  (real 15s) and overtime 10s (real 30s) for the same reason.
- **Like cap** is 20 push units per second per team (the prompt
  says "capped per second per team" without a number).
- **Gift vehicle cap overflow** refreshes the oldest gift vehicle
  rather than dropping the gift; the gifter still gets leaderboard
  credit.
- **Tie at exactly centre** uses a ±0.01 position deadband, since
  the position is a float driven by continuous push.

## Deviation from the prompt

The prompt recommends Unity/Godot for a 3D hill. This build is a
**CSS-drawn stand-in**: a gradient sky, a CSS-triangle hill with a
summit, and emoji vehicles with photo-avatar badges in team-coloured
rings — no external assets, works fully offline.
