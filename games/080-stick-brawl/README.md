# Stick Brawl — TikTok LIVE Game

A stickman battle royale: viewers drop into a circular arena as
stick fighters with their own profile photo as the head, every gift
is a special move, and the last fighter standing is crowned
champion — their photo fills the screen — before the next lobby
opens.

## How to play (viewers)

- **💬 Comment `FIGHT` or `ME`** (any comment also works) — drop
  into the arena as a stick fighter. Pin "TYPE FIGHT TO DROP IN".
  One fighter per viewer; repeat join words do nothing. Arena cap
  50; late joiners queue for the next round.
- **💬 Any comment** (once in) — your fighter throws a basic punch
  at the nearest opponent (rate-limited per viewer).
- **❤️ Likes** — every 20 likes heals the liker's fighter
  (setting `likeMode: 'speed'` gives a 5s speed boost instead).
- **🎁 Gifts are special moves** — small = spinning kick / dash
  punch for double damage; medium = a weapon (bat/sword/hammer)
  for 15s adding bonus damage to every hit; large = a super move:
  a ground slam damaging all nearby opponents (setting
  `superMode: 'shield-fireball'` swaps it for a shield plus a
  fireball). Specials have a 5s per-fighter cooldown, supers a 10s
  global cooldown; a move on cooldown falls back to the next-best
  attack so a paid gift always does something.
- **🔁 Share** — health top-up (10s per-viewer cooldown).
- **➕ Follow** — drop in at full health with a gold outline
  (existing fighters get the gold outline and a full heal).
- **Join** — prompt to type the join word.

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Comment `FIGHT` / `ME` / any | Drop in as stick fighter | Repeat = no-op; cap 50, then queue |
| Comment (joined) | 👊 Punch nearest, 12 dmg | Per-viewer rate limit |
| Like (per 20) | Heal +10 HP | `likeMode` can flip to speed boost |
| Gift small (1–99) | 🦵 Special move, 24 dmg | 5s per-fighter cooldown |
| Gift medium (100–499) | 🏏 Weapon 15s, +10 dmg/hit | Plus an immediate weapon swing |
| Gift large (500+) | 💥 Ground slam, 28 dmg nearby | 10s global cooldown; or shield+fireball |
| Share | Heal +15 HP | 10s per-viewer cooldown |
| Follow | Drop in gold, full HP | — |
| Join (room entry) | — | "TYPE FIGHT" prompt |

All values are suggested defaults (not stated on the source page)
and editable in `SETTINGS` at the top of `game.js`. Fighters also
auto-move toward the nearest opponent and trade light auto-punches,
so the arena never stands still between viewer inputs
(`autoMove: false` makes them idle without input).

## The round loop

Lobby (suggested 30s) while fighters drop in — the round waits
until at least 4 fighters have joined — then "FIGHT!": fighters
chase and brawl, eliminations shrink the field (KO'd fighters fall
greyed in the arena, elimination feed calls each knockout), the
final survivor is crowned champion with a full-screen photo
celebration and top-3 damage standings, then the next lobby opens
with everyone healed and the queue promoted in. A round time cap
ends a stalled brawl: highest remaining HP takes the crown.

HUD: phase banner (LOBBY / FIGHT / CHAMPION), round timer,
fighters remaining, round, last champion, healthiest-fighter HP
bar, top-damage leaderboard and the brawl/elimination feed. Each
fighter shows photo head, name, HP bar and damage dealt; hits
flash white and knock the target back.

## Edge cases

- **Spam** — punch rate limit per viewer, special/super cooldowns,
  share cooldown, one fighter per viewer.
- **Empty room** — AI stickmen (🤖) drop in and brawl if nobody has
  joined; a human typing FIGHT mid-brawl drops straight in.
- **One fighter only** — the lobby extends until at least 4
  fighters join (bots only fill a completely empty room).
- **Tie** — if the last two knock each other out together, or the
  round cap hits, the fighter with more remaining HP wins, then
  more damage dealt, then earlier drop-in. Shown on the champion
  card ("wins on health at the bell").
- **Disconnect** — round timers freeze; round number, championship
  wins and last champion persist and restore.
- **Gift from an unjoined viewer** — they drop in automatically,
  then the move fires. A gift in the lobby charges the fighter up
  (bonus HP / weapon / shield); a gift to a KO'd fighter revives
  them at half HP; a gift during the celebration rains on the
  champion. A paid gift always does something.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: join keywords, arena cap,
minimum fighters, lobby/fight/champion lengths, fighter health,
punch/special/super damage, weapon list/duration/bonus, super mode,
heal amounts and like mode, auto-move on/off, bot fighters,
champion prize text.

## How to test

```bash
bash tests/run-all.sh 080-stick-brawl
```

Or open `http://127.0.0.1:8901/games/080-stick-brawl/?sim=1` and
use the simulator panel.

## Test sequence (`tests/sequences/080-stick-brawl.json`)

Join prompt, drop-ins by both keywords (`FIGHT` and `ME`) to reach
the 4-fighter minimum, a repeat `FIGHT` no-op, the lobby timer
starting the fight, a comment punch, likes heal, small-gift special
move, medium-gift weapon, large-gift ground slam, share heal, a
follow gold drop-in mid-fight, another punch and special, and a
final plain comment punch. The test-shortened round cap then crowns
the healthiest fighter, so the screenshot shows the champion
celebration.

## Judgment calls

- **Join flow / gift table / structure** are not stated on the
  source page; the prompt's suggested defaults are implemented as
  editable settings.
- **Likes** heal (the prompt offered heal or speed);
  `likeMode: 'speed'` flips it. **Large gift** defaults to the
  ground slam; `superMode: 'shield-fireball'` flips it.
- **Tie** goes to more remaining HP (then damage, then earlier
  drop-in) rather than a sudden-death rematch, and is displayed.
- **Test scale**: lobby 3.5s (real: 30s), round cap 5.5s (real:
  3 minutes), punch cooldown 700ms (real: 2s) so the harness
  genuinely reaches the fight and the champion ceremony; real
  values are in the settings comments.
- **Revive on gift** and lobby charge-ups are additions so a paid
  gift is never wasted on a KO'd or waiting fighter.
- **Music**: no audio files ship (offline rule); the engine synth
  plays punch pops, KO thuds and a champion fanfare.

## Deviation from the prompt

The prompt suggests a 3D arena (Unity/Godot, orbiting camera,
ragdoll KO arcs). This build is a **canvas stand-in** in the same
spirit: sunset stadium with animated crowd tiers, floodlights and
ad boards, a ringed circular platform with braziers, detailed
stick fighters (jerseys with numbers, boxing gloves, headbands,
hair styles, determined/hurt/KO/cheering faces, photo heads when
available) with guard bounce, extended punch animation, impact
stars, damage numbers, knockback, drawn weapons, shield bubbles,
ground-slam shockwaves, greyed KO falls with circling stars, and
a champion podium with trophy and belt — original canvas art, no
external assets, fully offline.
