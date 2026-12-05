# Doomsday Express — TikTok LIVE Game

A survival train crossing a frozen night toward 100 km: protectors
keep it moving while saboteurs try to freeze, stop or blow it up,
and the chat votes on every crisis. The train advances steadily;
distance is the score. Protectors win by reaching 100 km (arrival
celebration); saboteurs win if train condition hits zero or the
train is stopped for a full stop-timer (wreck scene). A run timer
caps the run. After the results screen, the next run boards.

## How to play (viewers)

- **💬 Comment `PROTECT`** — join the protectors. **💬 Comment
  `SABOTAGE`** — join the saboteurs. First side comment assigns
  you for the run; side-switching is locked by default
  (`allowSideSwitch`). Names + photos appear in the side rosters.
- **🗳️ Crisis votes** — crises are telegraphed ahead, then comment
  **`1`** or **`2`** for the two options on screen. One vote per
  viewer per crisis; the tally bar updates live. A tied vote
  defaults to the protector option (`tieDefault`, editable).
- **❤️ Likes** — heat the train (+1 heat per 20 likes, +3% speed
  per heat). Likes default to the train's side; flip
  `likesFollowSide` to make saboteur likes chill the boiler.
- **🎁 Gifts** — effects differ by side (table below). A gifter
  with no side joins the smaller side.
- **➕ Follow / 🔁 Share** — small side-appropriate help (below).
- **Join** — a join flash at the station; no other effect.

## Input → action table

The source page publishes no gift→action mapping; these are the
prompt's suggested defaults, editable in `SETTINGS`. The
side-dependent mapping is intentional: the same tier does opposite
jobs depending on the gifter's side.

| Input | Protector | Saboteur |
|---|---|---|
| Comment `PROTECT` / `SABOTAGE` | Join protectors | Join saboteurs |
| Comment `1` / `2` in a crisis | Cast crisis vote | Cast crisis vote |
| Like | +1 heat per 20 likes (train speeds up) | Same by default (likes help the train); `likesFollowSide` makes them chill |
| Gift small (1–99) | Repair +8 condition | Freeze: speed ×0.35 for 3s, iced screen edges |
| Gift medium (100–499) | Boost +14 km and +2 heat | Brake sabotage: −8 condition, train stopped 1.8s |
| Gift large (500+) | Shield (blocks next sabotage) + overdrive +26 km | Explosion: −25 condition, blast effect |
| Follow | Repair +4 condition | Frost: slow the train briefly |
| Share | Boost +4 km | Sabotage −3 condition |
| Join (room entry) | Join flash only | Join flash only |

## The run loop

Boarding (sides form, train idles) → journey (train advances,
distance/condition/speed update continuously; a crisis fires on
the crisis interval — frozen tracks, blocked tunnel, saboteur on
the roof, boiler pressure, ice bridge — telegraphed ahead so
voting feels fair, then the 1/2 tally resolves and the winning
option applies) → arrival or wreck → results screen (distance
reached, condition, crises resolved, top protector and saboteur,
session wins) → countdown to the next run. Run-timer expiry:
past halfway the protectors hold, short of halfway the saboteurs
hold (see judgment calls).

## Edge cases

- **Spam** — one side join and one vote per viewer per crisis,
  chat cooldown, likes batched, gift effects queued, concurrent
  explosion effects capped at 2.
- **Empty room** — bot protectors and a bot saboteur fill empty
  sides, vote in crises and play small side actions, so the train
  still moves and crises resolve.
- **Shield** — a protector large gift blocks the next sabotage of
  any tier (freeze, brake or explosion), then is consumed.
- **Stop-timer** — consecutive stopped time accumulates toward
  the limit; moving again resets it.
- **Disconnect** — the train freezes and events queue in the
  engine; distance, condition, sides and wins are saved and
  restored on reconnect/restart.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: side keywords, side-switch
lock, target distance, base speed, boarding/results/run-cap/
stop-limit lengths, crisis list and frequency, telegraph and vote
windows, tie default, like behaviour (`likesHelpTrain` /
`likesFollowSide`), every repair/boost/freeze/brake/explosion
value per side and tier, follow/share help, explosion cap, bots
on/off.

## How to test

```bash
bash tests/run-all.sh 063-doomsday-express
```

Or open `http://127.0.0.1:8901/games/063-doomsday-express/?sim=1`
and use the simulator panel.

## Test sequence (`tests/sequences/063-doomsday-express.json`)

Join flash, side joins (`PROTECT` / `SABOTAGE`, plus lowercase
`protect`), likes heating the train, protector small repair,
saboteur small freeze, protector medium boost, crisis votes
`1`/`2`/`1` during the telegraphed crisis, protector large
shield/overdrive, saboteur medium brake (shield absorbs it),
saboteur large explosion, protector share boost, follow repair,
more likes, a second medium boost, a hype comment and a final
repair — carrying the train to 100 km, so the screenshot shows
the protectors' arrival results screen.

## Judgment calls

- **Side keywords** are not stated on the source page; `PROTECT` /
  `SABOTAGE` (plus `PROTECTOR`/`SABOTEUR` aliases) are the
  suggested defaults, shown on screen and editable.
- **Gift mapping** is the prompt's suggested side-dependent table,
  implemented verbatim as settings. Follow/share "small help for
  your side" is made side-appropriate: protector repair/boost,
  saboteur frost/sabotage.
- **Crisis options**: option 1 is the protector-leaning safe play
  (condition up, small distance), option 2 the risky play (big
  distance, condition down) — so the tied-vote protector default
  is option 1, per the prompt.
- **Run-timer expiry**: the prompt says "furthest distance wins",
  which is ambiguous between sides; implemented as protectors
  hold if the train is past halfway, saboteurs otherwise.
- **Scale is test-friendly** (boarding 3.5s, base speed
  3.6 km/s, crisis telegraph 2.5s / vote 4s, stop limit 8s, run
  cap 30s) so the harness genuinely reaches arrival; real-stream
  values (30s boarding, ~0.14 km/s, 45–60s crises, 10s telegraph,
  60s stop-timer, 15min cap) are in settings comments.
- **Votes during telegraph** count, so early voters are not
  punished; the tally bar shows from the telegraph onward.
- **Audio**: engine synth only (whistle, freeze crack beep,
  explosion thump, crisis sting, arrival fanfare); no music
  files ship.

## Deviation from the prompt

The prompt calls for cold cinematic 3D (Unity/Godot). This build
is a **canvas stand-in**: a detailed hand-drawn locomotive + three
lit passenger cars (conductor, passengers, rotating spoked wheels,
smoke, headlamp cone) crossing an aurora night with parallax
mountains, pine forest and snowfall; protector/saboteur crew
characters in winter gear react in the foreground (cheer, worry,
celebrate, slump), crises draw their hazard on the track, and
freeze/shield/explosion/repair/heat all have particle effects.
Distance/condition bars, side rosters and the live crisis vote
tally remain — no external assets, works fully offline.
