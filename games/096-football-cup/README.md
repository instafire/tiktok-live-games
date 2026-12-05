# Football Cup — TikTok LIVE Game

A non-stop football match between two national teams (Brazil vs
France by default). Viewers join a team in the chat and their gifts
send a player with their photo on a run at goal. Most goals at full
time wins the cup; level scores go to golden-goal overtime, then the
next match's team-pick window opens.

## How to play (viewers)

- **💬 Comment `BRAZIL`** 🇧🇷 or **`FRANCE`** 🇫🇷 — join that team.
  Country name, common spellings (`BRASIL`) and the flag emoji all
  work. Your name + photo joins the supporter rail (stands) and your
  gifts are credited to your team. Switching teams is only allowed
  between matches, during the team-pick window.
- **🎁 Small gift** — 🏃 a player run with your photo, ~40% goal chance.
- **🎁 Medium gift** — ⭐ a star-player run, ~70% conversion.
- **🎁 Large gift** — 🎯 a penalty-kick moment, guaranteed goal.
- **❤️ Likes** — your team's like total fills its momentum meter;
  full meter = 🔥 10-second attack surge (+20% conversion).
- **➕ Follow** — adds you as a fan in the stands in team colours.
- **🔁 Share** — crowd-wave effect.
- **Join** — stadium prompt to pick a team.

Goals flash ⚽ GOAL! with the scorer's photo large, the scoreboard
and last-goal strip update, and saved runs get the 🧤 groan.

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Comment `BRAZIL` / `FRANCE` / flag | Join team | Switch only between matches |
| Comment (other) | Chant for your team | 3s per-viewer cooldown |
| Like | Fills your team's momentum | Full = attack surge |
| Gift small | 🏃 Run, ~40% goal | Sender's photo on the player |
| Gift medium | ⭐ Star run, ~70% goal | |
| Gift large | 🎯 Guaranteed goal | Penalty-kick moment |
| Gift, unjoined viewer | Auto-backs the smaller team, run plays | `defaultGiftTeam` flips it |
| Share | 🌊 crowd wave | 10s per-viewer cooldown |
| Follow | Fan in the stands | Auto-joins smaller team if unjoined |
| Join (room entry) | — | Pick-a-team prompt |

Conversion rates are suggested defaults (not stated on the source
page) and editable in `SETTINGS` at the top of `game.js`, along with
the team pair and join keywords.

## The match loop

Kickoff with the scoreboard live → play runs continuously, gift runs
queued at least ~3 s apart so replays stay readable → goals/saves
resolve with the scorer's photo → at full time the winner is crowned
(cup tally, top scorer, top-3 scorers podium) → team-pick window
(switching unlocked) → next match kicks off. Level at full time:
✨ golden-goal overtime — next goal wins; still level after the OT
cap, it's a draw and both teams share the crown.

HUD: flags + score + fan counts, match clock, phase, match number
and cup tally, gift-run queue count, momentum meters per team,
supporter rails with photos, top scorers per team, match feed,
last-goal strip.

## Edge cases

- **Spam** — goal events queue FIFO with a minimum gap; a gift flood
  produces a queue of runs, never overlapping replays. Runs queued
  at full time carry into the next match — a paid gift never drops.
- **Empty room** — bot runs alternate teams so goals still happen
  until fans join (`autoRunMs: 0` disables; gifts never trigger it).
- **Tie** — golden goal, then a shared-crown draw at the OT cap.
- **Disconnect** — the match clock freezes while disconnected and
  resumes on reconnect; cup history persists.
- **Gift/like/follow from an unjoined viewer** — auto-backs/joins
  the smaller team so the action always counts for someone.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: team pair (names, flags,
join keywords), match length, conversion per gift tier, run gap,
momentum fill + surge length/bonus, golden-goal on/off and OT cap,
default team for unjoined gifters, bot-run fallback. Reset via the
simulator panel (`?sim=1`) or `window.__tiklive.reset()`.

## How to test

```bash
bash tests/run-all.sh 096-football-cup
```

Or open `http://127.0.0.1:8901/games/096-football-cup/?sim=1` and
use the simulator panel.

## Test sequence (`tests/sequences/096-football-cup.json`)

Join prompt, BRAZIL / FRANCE / flag-emoji team joins, 100 likes
filling Brazil's momentum into a surge, a French small-gift run, a
Brazilian medium star run, a large guaranteed goal, share crowd
wave, a follow into the stands, a second large goal, full time with
Brazil ahead on guaranteed goals alone (winner ceremony), then the
team-pick window with a fresh FRANCE join — so the screenshot shows
the next match loading.

## Judgment calls

- **Join keywords / conversion rates / match length** are not stated
  on the source page; the prompt's suggested defaults (country name
  or flag, 40/70/100%, 10-minute matches) are implemented as
  editable settings.
- **Like attribution**: like batches credit the most recent liker's
  team (the engine aggregates floods); unjoined likers auto-join
  the smaller team (`autoJoinOnLike` flips it).
- **Unjoined gifter auto-backs the smaller team** so a paid gift
  always produces its run (`defaultGiftTeam: 'a'/'b'` flips it).
- **Test scale**: match 9s (real: 10 min), run gap 1.1s (real: 3s),
  surge 3s (real: 10s), celebration 2.8s (real: 20s), team-pick
  2.5s (real: 30s), golden-goal cap 4s (real: 2 min) so the harness
  genuinely reaches full time, crowns a winner and opens the next
  pick window; real values are in the settings comments.
- **Music**: no audio files ship (offline rule); the engine synth
  plays run beeps, goal fanfares, save groans and the cup anthem.

## Deviation from the prompt

The prompt suggests a stylised 3D stadium in Unity with a broadcast
tracking camera. This build is a **canvas stand-in** in the same
spirit and native to 9:16: a floodlit night stadium with tiered
crowd stands (team-colour halves, crowd wave, camera flashes), a big
screen, waving national flags and ad boards, a striped perspective
pitch with full markings and netted goals, two detailed 10-player
teams in kit with faces, hair, numbers and run/cheer/sad poses, a
referee, named supporters with scarves on the rail and a glowing
cup — gift runs sprint the sender's named player at goal with the
ball, goalkeepers dive, goals burst confetti and saves deflect —
no external assets, fully offline.
