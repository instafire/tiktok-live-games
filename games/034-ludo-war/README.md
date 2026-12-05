# Ludo War — TikTok LIVE Game

Four neon colour teams share one Ludo board. Viewers join a team by
commenting its colour, likes fill a shared dice meter that rolls the
dice for the team whose turn it is, and the first team to get all 4
pins home wins. The Restart House (pulsing red squares) sends any pin
that lands on — or passes — it straight back to base.

## How to play (viewers)

- **Comment a colour word** — `RED`, `BLUE`, `GREEN`, `YELLOW` (also
  the team emoji 🔴🔵🟢🟡 or the single letter R/B/G/Y) to join that
  team. First colour comment spawns your pin (with your photo) in
  that team's base. One team per viewer per game — switching teams
  mid-game is not allowed.
- **❤️ Likes** — every 10 likes (configurable) fills the dice meter
  and triggers a roll for the team whose turn it is. The dice tumbles
  on screen and the team's pin moves step by step with a hop.
- **Comment a number 1–4** — votes for which pin to move when a
  choice exists (majority wins; one vote per viewer per turn). With
  no votes, the game auto-picks: a capturing move first, else the
  furthest-along pin.
- **🎁 Gift small** — +1 bonus step on your team's next roll.
- **🎁 Gift medium** — your team rolls again immediately.
- **🎁 Gift large** — 🛡 shield on one of your team's pins for a full
  round (blocks one capture).
- **🔁 Share** — +5 dice-meter charge. **➕ Follow** — +10 charge.
- **Join / comment without a colour** — auto-assigned to the smallest
  team.

## The loop

Turns run Red → Blue → Green → Yellow. Each turn: the dice meter
fills from likes (or the turn cap hits — the dice rolls anyway, minimum
1), the chosen pin hops along the track, captures and Restart House
checks resolve, and the turn passes. A 6 leaves base and grants an
extra roll. An exact roll is required to enter home. Landing on an
opponent's pin (except on a safe ★ start square) sends it back to its
base. A team with no viewers auto-rolls after 5s. When a team gets all
4 pins home, the winner screen shows and a new game auto-starts after
20s.

## Ties and edge cases

- **Two teams finishing on the same turn** — the team that finished
  first in turn order wins (shared victory is not enabled; the first
  finisher ends the game immediately).
- **No pin can move** (e.g. no 6 and all pins in base) — the turn
  passes with a feed note.
- **Empty room** — empty teams auto-roll; with no viewers at all the
  game idles on the join screen, turns ticking by on their own.
- **Disconnect** — board state is saved to localStorage on every
  move, join and roll; on reconnect the exact board, turn and dice
  charge are restored and the current turn resumes.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: likes per roll,
turn time cap, empty-team turn time, pins per team, Restart House
square positions (absolute track indices 0–51) and on/off (empty the
list), capture on/off, team switching, auto-move rule
(`capture-first` / `furthest`), gift effects, share/follow charge,
winner delay.

## How to test

```bash
bash tests/run-all.sh 034-ludo-war
```

Or open `http://127.0.0.1:8901/games/034-ludo-war/?sim=1`
and use the simulator panel.

## Test sequence (`tests/sequences/034-ludo-war.json`)

Covers: join, colour-word joins for all four teams (word, emoji,
letter), 10 likes → a dice roll, a pin-vote comment ("2"), small /
medium / large gifts (bonus step, roll again, shield), share (+5
charge), follow (+10 charge), and a colour-less comment (auto-assign
to the smallest team). The short test turn cap (8s) means several
turns elapse during the sequence.

## Judgment calls (decided for this build)

- **Turn cap is 8s in the test default** (`SETTINGS.turnCapMs: 8000`)
  so the harness sees turns end; the prompt suggests 15s for a real
  stream.
- **Restart House "back to start" = back to base.** The prompt's test
  checklist says "landing on the Restart House resets the pin", so a
  hit pin returns to its base (steps −1), not to its start square.
- **Vote numbers are 1–4** (one per pin). The prompt says comments
  1–6 vote for a pin; with 4 pins, 5 and 6 have no pin to pick and
  are ignored.
- **Vote window is the turn itself.** Votes are collected during the
  current turn and tallied when the dice is rolled (the prompt's
  5-second window is the same idea at real-stream turn lengths).
- **Shield lasts one full round** = until 4 turns later (the shielded
  team's next turn has ended).
- **Pin photos:** pins draw the viewer's photo when a photo URL is
  available, falling back to the viewer's initial in a coloured
  circle — never a broken image.

## Deviation from the prompt

None material. The board is a canvas-drawn neon Ludo board (no
external images); pins are CSS/canvas-drawn tokens with photo or
initial badges, as specified.
