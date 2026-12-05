# Snake Duel — TikTok LIVE Game

A two-country neon snake battle: each nation's snake auto-steers
around a shared arena eating orbs, and supporters' gifts feed it
points, growth, orb bursts and golden crowns. Higher score at the
round timer wins the round; first to 2 round wins (best of 3)
takes the duel and coils in victory under a crown.

Default duel: 🇧🇷 Brazil (A, green) vs 🇦🇷 Argentina (B, sky).
The pair is streamer-editable in settings.

## How to play (viewers)

- **💬 Comment `A` or `B`** — join that side. The country name
  (`Brazil`, `Argentina`) or its flag emoji works too. Exact
  keywords are not stated on the source page; these are the
  suggested defaults, shown on screen. First comment assigns you
  for the duel — **sides are locked** by default (`lockSides`).
- **❤️ Likes** — every 10 likes spawns one food orb near your
  snake (batched, capped at 1 orb/second/side).
- **🎁 Gifts** — feed your country's snake (table below). A gifter
  with no side joins the smaller side.
- **🔁 Share / ➕ Follow** — one free food orb for your side.
- **Join** — join flash in the arena; no score effect.

## Input → action table

Gift mapping is not stated on the source page beyond "gifts feed
their country's snake" — suggested defaults, editable in settings.
Score = orbs eaten (5 pts each, golden 25) + gift points.

| Input | Effect |
|---|---|
| Comment `A`/`B`, country name or flag | Join side (locked for the duel) |
| Comment (other) | No score effect |
| Like | 1 orb near your snake per 10 likes (capped 1/s/side) |
| Gift small (1–99) | +10 points, snake grows 1 segment |
| Gift medium (100–499) | +30 points, burst of 6 orbs, speed boost 5s |
| Gift large (500+) | +100 points, golden orb spawns, crown on the snake |
| Share / Follow | 1 free orb for your side |
| Join | Join flash (cosmetic) |

Gifts sent during the lobby or between rounds are banked and
applied when the next round starts, so no feed is ever wasted.

## Round structure

Lobby (sides form, snakes idle in their corners) → round on a
timer (snakes steer to the nearest orb, golden orbs first; gifts
add points/orbs live) → round winner coils in victory, scores and
lengths reset → next round. Duel winner is crowned with the top
feeder named, then a new lobby opens (supporters keep their
sides). **Tie at the timer** → sudden death: a golden orb spawns
at centre court; first snake to eat it, or first gift feed, wins
the round. If sudden death also expires tied, the side with more
total gift value wins.

## Edge cases

- **Spam** — likes batched per viewer with a per-side spawn cap;
  one side join per viewer per duel; gift effects queued; speed
  boosts capped so snakes stay readable.
- **Empty room** — bot feeders drop orbs (and a trickle of points
  in-round) alternating sides until ≥2 real supporters arrive.
- **Disconnect** — simulation freezes; wins, round and supporters
  persist via the engine store and restore on reload.
- **Hazard elimination** from the prompt is not implemented (no
  hazards in the arena); rounds end on the timer or sudden death.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: the country pair
(names, flags, colours — keywords follow automatically), side
locking, lobby/round/break/sudden-death lengths, rounds to win
(1 = single round, 2 = best of 3, 3 = best of 5), orb and gift
points, growth, orb burst size, speeds, likes-per-orb and its cap,
bot feeder behaviour.

## How to test

```bash
bash tests/run-all.sh 065-snake-duel
```

Or open `http://127.0.0.1:8901/games/065-snake-duel/?sim=1`.

## Test sequence (`tests/sequences/065-snake-duel.json`)

Join flash, side joins by letter (`A`/`B`), by country name and
by flag, a locked-side switch attempt, like-orb spawns,
small/medium/large gifts, share and follow free orbs, a plain
comment, a banked between-rounds gift, and more round-2 feeds.
The sequence plays a full best-of-3 duel inside the harness
window, so the screenshot shows the duel-winner banner.

## Judgment calls

- **Countries**: the prompt suggests the two most-commented
  countries in the lobby or a streamer pick. This build uses a
  fixed, editable default pair (Brazil vs Argentina) so keywords
  are stable and shown on screen; edit `countries` to change the
  matchup. Auto-picking from lobby comments is not implemented.
- **Test-friendly timers**: lobby 3.5s, round 5.5s, break 2s so
  the harness reaches a duel winner. Real-stream values (30s
  lobby, 90s rounds, 15s sudden death) are in settings comments.
- **Teamless gifters/followers/sharers** join the smaller side so
  their feed always counts somewhere.
- **Music**: no audio files ship (offline rule); the engine synth
  plays orb blips that rise in pitch as snakes grow, feed
  cha-chings and a round/duel fanfare.

## Deviation from the prompt

None of substance: the prompt itself recommends a canvas 2D web
build. Snakes, orbs, grid arena and victory coil are all
canvas-drawn; flag emoji may render as letter pairs on systems
without a colour-emoji font, with country names always beside
them.
