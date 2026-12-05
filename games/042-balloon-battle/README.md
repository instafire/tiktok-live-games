# Balloon Battle — TikTok LIVE Game

A hot-air balloon battle of countries: viewers comment their country
to join its balloon, gifts and likes power it up, cannons fire by
themselves at the leader, and the first balloon to the top wins.

## How to play (viewers)

- **Comment your country** — name, abbreviation, or flag emoji all
  work (`Brazil`, `BR`, `BRASIL`, 🇧🇷). First country comment
  assigns you to that country's balloon. Typing a different country
  switches teams (one switch per race). ~48 countries are built in;
  the alias table is at the top of `game.js`.
- **🎁 Small gift** — +2 altitude. **🎁 Medium gift** — +8 altitude
  and a flame burst. **🎁 Large gift** — +25 altitude and a super
  burner (+1/s for 5s).
- **❤️ Likes** — +0.2 altitude each to your country, batched every
  0.5s, capped at 5 altitude per second per country so a like flood
  cannot end the race in seconds.
- **🔁 Share** — +3 altitude. **➕ Follow** — +5 altitude. Likes,
  gifts, shares and follows from viewers who have not picked a
  country are acknowledged in the feed with a country prompt but add
  no altitude.
- **Join** — shows the country prompt; no altitude.
- **💥 Cannons** — every 8s each balloon's cannon auto-fires at the
  current leader, knocking 3 altitude off (never below 0). The
  leader's own cannon fires at the second-place balloon.

## The loop

Lobby (countries form; countdown starts early once 2+ countries are
racing) → 3-2-1 countdown → race (balloons rise with gift/like
power, cannons auto-fire, altitude bars climb, leader wears a
crown) → first balloon across the finish line triggers results
once → results screen with full standings and the winning flag →
next race (teams persist; viewers can switch countries between
races). Altitude is a single shared 0–1000 track.

## Solo country: time trial

If only one country is racing when the lobby ends, the race runs as
a **time trial** against a target time (3 min) instead of declaring
an instant win. Reach the top in time and the finish time is
announced; run out of time and the results show the best altitude.

## Edge cases

- **Unrecognised country words** are ignored (the alias list is
  editable; add the word there).
- **Country switch limit** — one switch per viewer per race.
- **More than 8 countries** — extra countries merge into a 🌍
  World team.
- **Tie at the finish** — two balloons crossing on the same tick:
  the higher altitude wins; if exactly equal, the one with more
  unique supporters wins.
- **Timer mode** — optional (`raceTimerEnabled`): the race also
  ends on a 5-minute timer with the highest balloon winning.
- **Disconnect** — altitudes and the timer freeze; both resume on
  reconnect.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: finish altitude
(race length), lobby/countdown/results lengths, auto-start
threshold, time-trial target, timer mode, like/gift altitude values
and per-second caps, super-burner rate/duration, cannon interval
and damage, max countries, and the country alias table.

## How to test

```bash
bash tests/run-all.sh 042-balloon-battle
```

Or open `http://127.0.0.1:8901/games/042-balloon-battle/?sim=1`
and use the simulator panel.

## Test sequence (`tests/sequences/042-balloon-battle.json`)

Covers: country joining by name (`Brazil`), by flag emoji (🇧🇷
joins the same team), two more countries (`USA`, `Canada`), likes
(batched + capped), small / medium / large gifts (lift, flame
burst, super burner), follow (+5), share (+3), a country switch
(`USA` → `Canada`), and more likes. The shortened test finish
altitude lets the harness see a race finish and results screen.

## Judgment calls

- **Finish altitude is 100 in the test default**
  (`finishAltitude: 100`) so the harness sees a finish; the real
  stream value is 1000 — set it there. Lobby is 6s (real 30s) and
  results 8s (real 20s) for the same reason.
- **Super burner** adds +1 altitude/s for 5s on top of the large
  gift's +25 (the prompt names the burner without a rate).
- **Like cap** is 5 altitude per second per country (the prompt
  asks for a cap without a number).
- **Gifts/likes from country-less viewers** add no altitude — there
  is no balloon to lift — but get a feed prompt to comment a
  country. This keeps altitude attributed to a team.

## Deviation from the prompt

The prompt suggests Unity/Godot or web Canvas for the sky scene.
This build is **CSS/emoji-drawn stand-ins**: a gradient sky with
sun, clouds and mountains, flag-badge balloons that rise with
altitude, the top-3 supporters' avatars in each basket, and
per-country altitude bars — no external assets, works fully
offline.
