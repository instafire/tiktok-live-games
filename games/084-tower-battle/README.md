# Tower Battle — TikTok LIVE Game

Two towers race to the goal line: a block slides above each tower,
the streamer drops it with a key at the right moment (or the
auto-drop fallback drops it unattended), overhang is trimmed, a
full miss tumbles away. Viewers join RED or BLUE and their
comments, likes and gifts help their tower — or quake the rival's.
Best-of-3 matches: first to 2 round wins takes the match.

## How to play (viewers)

- **💬 Comment `1` or `RED`** — join the red tower. **`2` or
  `BLUE`** — join the blue tower. Pin "TYPE 1 FOR RED — TYPE 2 FOR
  BLUE". Switching sides is allowed in the lobby only.
- **💬 Any comment** (once joined) — nudges your tower's sliding
  block toward centre (rate-limited per viewer).
- **❤️ Likes** — every 20-like batch steadies your side's block:
  slower slide, easier landing, for one drop.
- **🎁 Gifts** — small = wider next block; medium = 🔒 lock the top
  block (survives a quake) + ♻️ refund token (a missed block is
  placed instead of lost); large = 🌋 QUAKE the rival tower, its
  top block topples unless locked.
- **🔁 Share** — steadies your side for one drop.
- **➕ Follow** — join the trailing side (if new) with a wide block.
- **Join** — prompt to type a side word.

## Streamer controls

- **⌨️ `A` / `←`** drops RED, **`L` / `→`** drops BLUE; on-screen
  DROP buttons do the same. A streamer drop is full-skill: the
  block lands exactly where it is, so timing matters and a bad
  drop can miss entirely.
- **Auto-drop fallback** (`autoDrop: true`): each block drops by
  itself after a timer, aiming toward centre, so both towers keep
  growing unattended. A streamer key always pre-empts the timer.
  Set `autoDrop: false` for a pure streamer-keys game. More
  supporters = faster auto-drop timer for that tower, so recruiting
  chat literally builds faster.

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Comment `1`/`RED`, `2`/`BLUE` | Join that tower | Switch in lobby only |
| Comment (joined) | 🎯 Nudge block to centre | Per-viewer rate limit |
| Like (per 20) | Steady slide, one drop | Unjoined liker steadies trailing side |
| Gift small (1–99) | Wider next block | `smallGiftMode: 'speed-rival'` flips to sabotage |
| Gift medium (100–499) | 🔒 Lock top block + ♻️ refund | `midGiftMode: 'wobble-rival'` flips to sabotage |
| Gift large (500+) | 🌋 Quake: rival top block falls | `largeGiftMode: 'crane'` = perfect-place own block |
| Share | Steady slide, one drop | 10s per-viewer cooldown |
| Follow | Wide block (joins trailing side) | — |
| Join (room entry) | — | "TYPE 1 / 2" prompt |
| Streamer `A`/`←`, `L`/`→` | Drop RED / BLUE now | Pre-empts auto-drop |

All values are suggested defaults (not stated on the source page)
and editable in `SETTINGS` at the top of `game.js`. Perfect drops
(landing within the perfect window of centre) flash 🎯 and make
the next block wider. Blocks narrow as overhang is trimmed; if a
block gets thinner than `minBlockWidth`, the next crate arrives
full width again so a tower can never soft-lock.

## The round loop

Lobby while viewers pick sides → BUILD: blocks slide and drop on
both towers, heights race to the goal line → first tower to the
goal wins the round (celebration card with top supporters) → next
round, towers reset, supporters and match score carry over →
first to 2 round wins takes the match, then a fresh match starts.

HUD: phase banner, lobby/celebration timer, both heights vs goal,
match score, tallest-tower progress bar, supporter counts per
tower, top-supporters leaderboard and the battle feed.

## Edge cases

- **Empty room** — AI supporters (🤖) pick sides and auto-drop
  builds both towers; a human typing 1/2 joins mid-battle.
- **One-sided room** — the unsupported tower still grows via
  auto-drop, just slower (fewer supporters = longer timer).
- **Spam** — nudge rate limit per viewer, share cooldown, one side
  per viewer.
- **Tie** — both towers at the goal on the same drop: taller tower
  wins, then the earlier goal timestamp. Shown on the win card.
- **Disconnect** — timers freeze; match score, match wins and the
  supporter roster persist and restore.
- **Gift from an unjoined viewer** — they auto-join the trailing
  side, then the gift fires. A paid gift always does something.

## Settings

Edit `SETTINGS` at the top of `game.js`: side words/names, goal
height, rounds per match, lobby/celebration lengths, auto-drop
on/off and timer, slide speed/amplitude, block widths, perfect
window/bonus, nudge size, likes-per-steady, the three gift-mode
flips, bot supporters.

## How to test

```bash
bash tests/run-all.sh 084-tower-battle
```

Or open `http://127.0.0.1:8901/games/084-tower-battle/?sim=1` and
use the simulator panel (plus `A`/`L` keys to drop by hand).

## Test sequence (`tests/sequences/084-tower-battle.json`)

Join prompt, side joins by number and by name (3 RED vs 2 BLUE),
lobby timer starting the battle, a comment nudge, 20-like steady,
small-gift wide block, medium-gift lock+refund, large-gift quake
on BLUE, share steady, follow wide block, more nudges and a small
gift. RED's bigger crowd auto-drops faster and reaches the
8-block goal first in both rounds, so the sequence produces a
2–0 match win and the screenshot shows the match celebration.

## Judgment calls

- **Join flow / gift table / structure** are not stated on the
  source page; the prompt's suggested defaults are implemented as
  editable settings.
- **Gift jobs**: where a tier had a help and a sabotage reading,
  defaults are help for small (wide) and medium (lock+refund) and
  sabotage for large (quake); each flips via `smallGiftMode`,
  `midGiftMode`, `largeGiftMode` (`'crane'` perfectly places an
  own block instead of quaking).
- **Who drops**: both — streamer keys/buttons with full-skill
  landing, plus an aiming auto-drop fallback (setting to disable)
  so the game runs unattended; supporter count speeds the timer,
  which is how chat recruitment matters.
- **Test scale**: goal 8 blocks (real: 15–20), lobby 1.4s (real:
  20s), between-round celebration 1.2s (real: 8s), nudge cooldown
  800ms (real: 1.5s) so the harness genuinely reaches a match win;
  real values are in the settings comments.
- **Music**: no audio files ship (offline rule); the engine synth
  plays landing thuds, perfect chimes, quake rumbles and fanfares.

## Deviation from the prompt

The prompt suggests bright 3D towers (Unity/Godot, camera pulling
back as they grow). This build is a **CSS stand-in** in the same
spirit: two side-by-side tower wells with a dashed goal line,
gradient blocks that narrow as overhang is trimmed, a sliding
block with steady/wobble outlines, tumbling missed/quaked blocks,
shake on quake and a full-width winner card — no external assets,
fully offline.
