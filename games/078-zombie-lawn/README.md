# Zombie Lawn — TikTok LIVE Game

A lane-based garden-defence battle: villain viewers send zombies
bearing their own photo to eat the brains in the house, hero viewers
plant fighting vegetables, and the lawn decides the winner. Heroes
win a round by surviving until the timer ends or destroying every
zombie (after the last wave); villains win the moment a zombie
reaches the house and the brains are gone. Rounds are best-of-3 per
match, with an intermission that shows the score and lets viewers
switch sides.

## How to play (viewers)

- **💬 Comment `ZOMBIE`** — enlist with the villains; your gifts send
  zombies with your photo + name. **💬 Comment `PLANT` or `HERO`** —
  enlist with the heroes; your gifts plant defenders. Joining has no
  combat effect by itself. Typing the other side's word switches
  sides **only between rounds** (intermission), never mid-round —
  mid-round switch attempts are blocked and announced. Repeating your
  own side word does nothing.
- **❤️ Likes** — every batch of 10: heroes bank +1 ☀️ sun, villains
  bank +1 🦴 horde. Banked sun (5) auto-fires a sun burst damaging
  every zombie; banked horde (5) auto-sends a free zombie. Likes
  from viewers with no side feed the heroes (`unenlistedLikeSide`).
- **🎁 Gifts** — field a unit for your side (table below). A gifter
  with no side is auto-enlisted to the weaker side
  (`unenlistedGiftSide: 'balance'`), so a paid gift always fields a
  unit — even at the unit cap, where it converts to a sun burst
  (heroes) or a horde toughening (villains).
- **🔁 Share** — +1 free basic unit for your side (10s cooldown).
- **➕ Follow** — a basic unit with gold trim 👑 and your name
  (once per viewer per round).
- **Join** — the pick-a-side prompt appears in the feed.

## Input → action table

| Input | Hero side 🌻 | Villain side 🧟 |
|---|---|---|
| Comment side word | Join heroes | Join villains |
| Like (per 10) | +1 ☀️ sun (5 = sun burst) | +1 🦴 horde (5 = free zombie) |
| Gift small (1–99) | 🫛 Pea Shooter | 🧟 Zombie |
| Gift medium (100–499) | 🌽 Corn Cannon (multi) or 🥔 Wall Potato (`mediumHeroUnit`) | 🛡️ Armoured Zombie or 🧟‍♂️ Fast Zombie (`mediumVillainUnit`) |
| Gift large (500+) | 🎃 Pumpkin Champion or ☀️ sun burst (`largeHeroMode`) | 🧌 Giant Zombie or wave of five (`largeVillainMode`) |
| Share | Free Pea Shooter | Free Zombie |
| Follow | Gold-trim Pea Shooter 👑 | Gold-trim Zombie 👑 |
| Join (room entry) | Pick-a-side prompt | Pick-a-side prompt |

Plants auto-fire peas at the nearest zombie in their lane; zombies
shamble down their lane (top → house at the bottom) and stop to eat
plants in the way. Plants are placed in the lane under most pressure;
zombies sneak down the least-defended lane. Caps: 15 plants /
18 zombies concurrent.

## The round loop

Planting phase (20s on a real stream; gifts field units, nothing
moves yet) → battle (3 minutes real): AI zombie waves shamble in
from the fog on a schedule while viewers keep feeding their side →
round ends on house breach, lawn cleared, or timer expiry →
intermission ceremony (15s real) with the score, top hero and top
villain, and the side-switch window. HUD: round timer, brains,
plant/zombie counts, H–V score, sun/horde energy bars, top
contributors per side. An alarm fires when a zombie nears the house.

## Edge cases

- **Empty room** — AI plants start on the lawn and AI zombie waves
  spar at a slow pace, so the lawn is alive with no viewers.
- **One-sided room** — if a side has no players, the AI trickles
  units to that side (checked every `trickleMs`).
- **Spam** — likes batched per viewer, one unit per gift, unit caps
  enforced (overflow converts, never vanishes), share cooldown, one
  gold unit per follower per round.
- **Timer tie** — the prompt suggests both "heroes win on timer" and
  "more units standing wins"; default is heroes
  (`timerExpiryWinner: 'heroes'`), flip to `'moreUnits'` for the
  other rule.
- **Disconnect** — the round timers freeze; match score, round and
  sides persist and resume.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: side keywords, side-switch
rule, lanes, planting/battle/intermission lengths, rounds per match,
house brains (breaches to end a round), timer-expiry rule, starting
sun/horde, likes per energy, sun-burst and horde-spawn costs/damage,
unenlisted like/gift side rules, medium/large unit choices per side,
full unit stat table (HP, damage, speed, fire rate), unit caps, AI
plants/waves/trickle.

## How to test

```bash
bash tests/run-all.sh 078-zombie-lawn
```

Or open `http://127.0.0.1:8901/games/078-zombie-lawn/?sim=1` and use
the simulator panel.

## Test sequence (`tests/sequences/078-zombie-lawn.json`)

Join prompt, both sides enlist (`PLANT`/`HERO` vs `ZOMBIE`), a
mid-round side-switch attempt (blocked) and a repeat-side no-op,
hero and villain like batches (sun banked, horde free zombie),
small/medium/large gifts on **both** sides (shooter, zombie, corn
cannon, armoured zombie, pumpkin champion, giant zombie), share
free unit, follow gold-trim unit, a late hero enlist + gift, and a
plain comment. The test-shortened timers run planting → battle →
round-end ceremony inside the harness window.

## Judgment calls

- **Join keywords / gift mapping / win-lose** are not stated on the
  source page; `ZOMBIE` vs `PLANT`/`HERO`, the unit table, and
  breach/timer/cleared round endings are the suggested defaults, all
  editable settings.
- **Medium/large gifts had two suggested jobs per side** (wall vs
  multi-shooter, fast vs armoured, champion vs sun burst, giant vs
  wave of five): defaults are multi-shooter, armoured, champion and
  giant; each flips via its setting.
- **Energy actually spends**: banked sun/horde auto-convert at the
  threshold (burst / free zombie) instead of gating gift plants, so
  a paid gift is never refused for lack of energy.
- **Test scale**: planting 2.5s (real: 20s), battle 9.5s (real:
  3 minutes), waves every 2.2s (real: 25s) so the harness genuinely
  reaches the ceremony; real values are in the settings comments.
- **Music**: no audio files ship (offline rule); the engine synth
  plays plant pops, zombie thuds, the near-house alarm beep, a
  fanfare for heroes and a sad sting for a breach.

## Deviation from the prompt

The prompt calls for cartoon **3D**. This build is a **CSS/emoji
stand-in** in the same layout the prompt specifies for 9:16: a
striped 5-lane lawn running top-to-bottom, fog and gravestones at
the top where zombies enter, the house with a glowing brain at the
bottom, photo+name badges on every unit, HP bars, pea-shot effects
and gold-trim followers — no external assets, fully offline.
