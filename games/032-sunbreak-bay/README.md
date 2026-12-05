# Sunbreak Bay — TikTok LIVE Game

A cartoon beach crime-city sandbox on a South Beach map: every
viewer lives in the city as a citizen with their photo and types
what their citizen does — rob the bank, become a cop, drive a
taxi. Citizens earn Bay Cash; the richest at day end is crowned
Kingpin of the Bay (or Top Cop, if they played lawfully).

## How to play (viewers)

- **Any comment moves you in** — your citizen spawns on the map
  with your name and photo badge. Then type an action:
  - `rob bank` — walk to the bank, 20 s channel (test: 5 s),
    60% success, payout $100–$300 (grows as the day goes on).
    Failure = jail for the rest of the day.
  - `rob store` — smaller job: 70% success, $40–$80.
  - `become cop` / `cop` — patrol the bay; cops auto-race to the
    bank to arrest a robber mid-robbery (+$150, robber jailed).
  - `drive taxi` / `taxi` — pick up tourists at the rank, drive
    them to a drop-off, fare $20–$50 on arrival.
  - `work` — a shift at the store, +$20.
  - `hide` — lay low, −30 heat.
  - `escape` — jailed citizens try to break out (50% chance).
- **One role at a time**; switching roles has a 10 s cooldown,
  and one action command per viewer per 10 s.
- **❤️ Likes** — +1 hype per like (batched, capped at 50 hype /
  minute per viewer); 10 hype = +$10 Bay Cash.
- **🎁 Gift** — small = getaway car (one failed robbery
  auto-escapes); medium = a crew of two (+$40 on your next
  robbery); large = HEIST — the bank vault opens for 30 s for the
  whole chat, robberies pay extra.
- **🔁 Share** — spawns a tourist NPC who tips the nearest taxi
  driver (+$10).
- **➕ Follow** — local badge + $25 starting cash.
- **Join** — your citizen walks in from the edge of the map.

## The loop

Continuous sandbox in "days" (10 minutes, test default 60 s):
citizens wander the map → viewer issues a command → citizen walks
to the location and performs a short animated action with a visible
progress ring → outcome resolves → cash/heat updates. At day end
the richest citizen is crowned, the board resets, and a new day
starts. Jailed citizens are freed at day end. Eight NPC citizens
wander and do ambient actions so the map is never dead, and
tourists drift in on a slow timer.

## Ties and edge cases

- **Day-end tie**: equal Bay Cash breaks by earliest earner, then
  by most actions completed.
- **Disconnect**: the day timer freezes, citizen positions are
  kept, play resumes on reconnect.
- **Unknown commands** do nothing and never error — the game shows
  a hint with the command list instead.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: day length,
robbery success rates and payout ranges, taxi fare range, cop
reward, jail/escape rules, gift effects, hype conversion and caps,
role-switch and command cooldowns, max citizens on screen, NPC
count, citizen walk speed.

## How to test

```bash
bash tests/run-all.sh 032-sunbreak-bay
```

Or open `http://127.0.0.1:8901/games/032-sunbreak-bay/?sim=1`
and use the simulator panel.

## Test sequence (`tests/sequences/032-sunbreak-bay.json`)

Covers: join, `rob bank` (walk + channel), `become cop` (auto-
intercept of the robbery in progress), `drive taxi`, `work`,
likes (hype → cash), small / medium / large gifts (getaway car,
crew, heist), `rob store`, share (tourist spawn), follow (badge
+$25), `hide`, and a command-less comment (hint, no effect). The
sequence runs past the short 60 s test day so the harness also
sees a real day end and a Kingpin crowned.

## Judgment calls (decided for this build)

- **Day length is 60 seconds** (`SETTINGS.dayLengthMs: 60000`) —
  deliberately short so the test harness can trigger a day end.
  For a real live stream, set it to `10 * 60 * 1000` (10 minutes).
  Bank robbery channel is 5 s in test, 20 s real.
- **One gift tier, one job**: the prompt gives each tier a single
  effect (small = getaway car, medium = crew, large = heist) — no
  conflicting assignments needed resolving.
- **Cop arrests are automatic**: a cop does not need to type a
  second command — any idle cop races to the bank the moment a
  robbery starts, and arrests on arrival if the robbery is still
  running. This is what makes the checklist item "cop arrest
  interrupts a robbery mid-channel" testable.
- **"Police raid" finale button** from the prompt is not a
  separate control in this build — the day timer ends the day; a
  streamer can end it early by resetting the day from the
  simulator panel.

## Deviation from the prompt

The prompt calls for a cartoon 3D beach city (Unity/Godot). This
build is a **2D canvas South Beach map**: smiling sun tracking the
day, clouds, gulls, ocean waves with a sailboat, sand with
umbrellas/towels/beach ball and pastel deco hotels, boardwalk,
streets with crosswalks and lamps, detailed art-deco bank (columns,
coin pediment, open vault + alarm during a heist) / police station
(badge, patrol car with sirens) / store (striped awning) / taxi rank
(two taxis) / jail (bars in front of prisoners, watchtower
spotlight), swaying palms, benches and flower beds. Citizens are
detailed characters — faces, hair/hats, role outfits (cop uniform,
robber mask + loot bag, taxi checker shirt, chef apron, tourist
camera + suitcase), walk swing, channeling/jail expressions, name
and cash pills, progress rings, getaway car and crew figures —
depth-sorted on the map. All canvas-drawn, original art, no
external assets, fully offline. Viewer photos are shown as circular
badges on leaderboard rows and in the feed.
