# Mars Legion — TikTok LIVE Game

A crowd runner on Mars: the legion auto-runs between gates, chat votes
**1** or **2** at every gate (voting enlists you as a named soldier),
gifts drop reinforcements or an orbital strike, and a giant Titan
Walker waits at the end of every level. Win a level by dropping the
Titan to 0 HP with at least one soldier standing; lose if the legion
is wiped at a gate or in the arena. Wins advance to a harder level
(more gates, tougher Titan), losses restart at level 1 with the score
tally (Titans down / wipes) kept. Clearing the campaign level shows a
"campaign complete" ceremony, then a fresh campaign starts.

## How to play (viewers)

- **💬 Comment `1` or `2`** at a gate — +1 vote for that gate AND you
  enlist as a soldier (name + photo on your helmet chip, coloured by
  your gate). One vote per viewer per gate; repeat votes do nothing.
  The on-screen prompt reads "TYPE 1 or 2 TO VOTE — YOU JOIN THE
  LEGION" for the whole vote window.
- **💬 Comment `JOIN` or `ME`** — enlist without voting, any time.
  One soldier per viewer; repeat enlists do nothing.
- **❤️ Likes** — +1 legion morale each; every 100 likes drops one
  bonus soldier.
- **🎁 Gifts** — reinforcements / shield / orbital strike (table).
  A gifter who never enlisted is fielded as a named soldier first, so
  a paid gift always does something.
- **🔁 Share** — +2 soldiers (10s per-viewer cooldown).
- **➕ Follow** — your soldier spawns with a gold visor 👑 (or your
  existing helmet gets one).
- **Join** — welcome flash + the enlistment prompt in comms.

## Input → action table

| Input | Effect |
|---|---|
| Comment `1` / `2` | Vote for that gate + enlist (one vote per viewer per gate) |
| Comment `JOIN` / `ME` | Enlist without voting |
| Like | +1 morale; every 100 likes = +1 bonus soldier |
| Gift small (1–99) | 🪂 Pod drop: +2 reinforcement soldiers (suggested range 1–3) |
| Gift medium (100–499) | 🚀 +5 soldiers — or a 🛡️ shield wall, via `mediumGiftMode` |
| Gift large (500+) | ☄️ Orbital strike: −30 Titan HP — or clear the hazard ahead + shield, via `largeGiftMode` |
| Share | +2 soldiers |
| Follow | Gold-visor soldier 👑 |
| Join (room entry) | Enlistment prompt + welcome flash |

Gift effects run through a queue (300ms spacing) so a gift flood
stays readable. The orbital strike hits the Titan wherever the
legion is; before the arena it can cripple the Titan to 1 HP but not
kill it — the arena still has to be fought. In the arena it can land
the killing blow.

## The level loop

Run → gate vote (8s on a real stream) → majority gate opens, legion
gains/loses soldiers per the gate's effect (recruit camp vs shield
depot, supply drop vs armoury, cryo pods vs med bay — pairs cycle) →
next gate → Titan Walker arena: soldiers chip its HP every tick
(0.5 DPS each) while it stomps the ranks on a cadence (a shield wall
absorbs one stomp or one gate hazard). HUD: soldier count, level +
gate, phase timer, morale, Titans down, a big split vote bar with
live percentages/counts, the Titan HP bar, and a top-reinforcers
leaderboard (points for votes, enlists, likes, gifts, shares,
follows). The ceremony crowns the top 3 reinforcers.

## Edge cases

- **Empty room** — a 10-soldier AI legion auto-runs so the scene is
  never static; a gate with no votes defaults to a random choice.
- **Vote tie** — the gate with the earlier first vote wins
  (`tieBreak: 'earlierFirstVote'`; flip to `'coinFlip'` for a coin
  flip). The result and vote split are announced in comms.
- **Spam** — one vote per viewer per gate, one soldier per viewer,
  likes batched into morale, gift effects queued, share cooldown.
- **Casualties** — hazards and stomps hit anonymous reinforcements
  first, named viewers last; a named soldier who falls can re-enlist.
- **Disconnect** — phase timers and the Titan's stomp freeze; level,
  score tally, soldier count and boss HP are saved and restored.
- **Soldier cap** — the track shows the first 20 name chips (named
  viewers first) plus a "+N more" counter, so hundreds of soldiers
  stay readable.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: vote/join keywords,
auto-enlist on vote on/off, starting soldiers, run/vote/ceremony
lengths, gates per level and campaign length, the full gate-pair
table (gains, hazard losses, shields), tie-break rule, likes per
bonus soldier, the gift table (small/medium counts, medium mode,
large mode, strike damage), share soldiers, gold visor on/off, Titan
HP base + per-level scaling, soldier DPS, stomp cadence/kills.

## How to test

```bash
bash tests/run-all.sh 077-mars-legion
```

Or open `http://127.0.0.1:8901/games/077-mars-legion/?sim=1` and use
the simulator panel.

## Test sequence (`tests/sequences/077-mars-legion.json`)

Join flash, `JOIN` enlist, a 2–2 gate vote (both keywords, both
gates) with a repeat-vote no-op, 100 likes (bonus soldier), small /
medium / large gifts (pod drop, +5, orbital strike), a `ME` enlist
plus second-gate votes, share (+2), follow (gold visor), a plain
comment and a final small gift. The test-shortened timers carry the
legion through both gates into the Titan arena, and the screenshot
shows the level-clear ceremony.

## Judgment calls

- **Join keywords / gift mapping / win-lose** are not stated on the
  source page; `1`/`2` vote+enlist, `JOIN`/`ME`, the gift table and
  the Titan-HP win / legion-wipe lose are the suggested defaults, all
  editable settings.
- **Medium gift had two suggested jobs** (+5 soldiers OR shield
  wall): default is +5 soldiers; flip `mediumGiftMode` to `'shield'`.
  **Large gift likewise** (orbital strike OR clear hazard): default
  is the strike; flip `largeGiftMode` to `'clearHazard'`.
- **Test scale**: run 1.2s (real: 20s) and vote 2.8s (real: 8s
  suggested) so the harness genuinely reaches the arena and ceremony;
  real values are in the settings comments.
- **Pre-arena strikes** cripple to 1 HP instead of killing, so the
  boss fight always happens.
- **Music**: no audio files ship (offline rule); the engine synth
  plays vote chimes, pod pops, gift chimes, Titan thuds, a fanfare on
  victory and a sad sting on a wipe.

## Deviation from the prompt

The prompt calls for stylised **3D** (Unity/Godot, chase cam, GPU
instancing). This build is a **CSS/emoji stand-in**: gradient Mars
with mesas, a metallic track of marching soldier chips (avatar +
name, gate-coloured, gold visors), gate cards with a split vote bar,
and a stomping Titan Walker with an HP bar — no external assets,
fully offline.
