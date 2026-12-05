# Sand Breaker — TikTok LIVE Game

Viewers bury a tropical island in sand blocks printed with their own
profile photo and name; the streamer digs the field clear with a
shovel before the pile hits the limit. Chat wins by burying the
streamer, the streamer wins by clearing the field (or surviving the
round timer), then the next field loads with the score carried over.

## How to play (viewers)

- **💬 Any comment** — +1 sand block with your photo drops onto the
  field. No join word needed; pin "EVERY COMMENT BURIES ME IN SAND".
- **❤️ Likes** — every batch of 10 likes adds +1 block, credited to
  the liker.
- **🎁 Gifts** — small +5 blocks, medium +15 as a cluster, large +40
  as a sandstorm dump with a screen shake.
- **🔁 Share** — +3 blocks. **➕ Follow** — +5 gold-trimmed blocks.
- **Join** — prompt that commenting adds sand.
- Blocks land at max 5/second through a visible drop queue. The
  queue **never silently drops a block**: anything still falling when
  a round ends carries into the next round.

## Streamer controls (digging)

- **Click a block** — dig that block. **Shift+click** — charged dig
  (clears a small radius around it).
- **SPACE** — dig the top (most recently landed) block. **Hold
  SPACE** (~0.6s) and release — charged dig, up to 5 blocks.
- Digs inside a 2.5s window chain a combo counter in the HUD.
- **Unattended fallback**: auto-dig removes the top block every
  ~1.1s so an OBS-only / hands-off stream never stalls
  (`autoDigEnabled: false` disables it). Any streamer dig pre-empts
  it and pauses auto-dig for 4s.

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Comment | +1 🧱 photo block | 1s per-viewer rate limit |
| Like (per 10) | +1 🧱 block for the liker | Remainder carries |
| Gift small (1–99) | +5 🧱 | |
| Gift medium (100–499) | +15 🧱 cluster | |
| Gift large (500+) | +40 🧱 sandstorm + shake 🌪️ | |
| Share | +3 🧱 | 10s per-viewer cooldown |
| Follow | +5 gold-trimmed 🧱✨ | |
| Join (room entry) | — | "EVERY COMMENT BURIES ME IN SAND" prompt |
| Streamer click / SPACE | Dig 1 block | Hold SPACE / Shift+click = charged dig ×5 |

All values are suggested defaults (not stated on the source page)
and editable in `SETTINGS` at the top of `game.js`.

## The round loop

Field starts with a small base pile → viewers add blocks, streamer
digs, block count swings → **field cleared** (streamer wins),
**pile hits the limit** (chat wins, "BURIED!"), or **timer expires
under the limit** (streamer wins on "survived";
`timerWinMode: 'none'` makes the timer just extend so only
clear/limit end the round) → celebration screen with the top-3
buriers → next field, score carried over. The banner turns red
"⚠️ DANGER" at 75% of the limit.

HUD: phase, round timer, blocks vs limit, dug count + combo, score
(streamer ⛏️ – chat 🌊), pile-vs-limit progress bar, falling-queue
length, top-5 buriers leaderboard and the sand feed. Each block
shows the sender's circular photo (initial fallback) and name;
follow blocks are gold-trimmed.

## Edge cases

- **Empty room** — an AI "🌊 Tide" trickles +1 block every 4s after
  6s without a human event, and auto-dig keeps clearing, so the
  field never looks dead and rounds keep cycling.
- **Spam** — per-viewer comment rate limit, like-batching, share
  cooldown, drop queue capped at 5 landings/second with the queue
  length shown on screen.
- **Pile-limit race** — blocks land and digs resolve in arrival
  order; the landing that reaches the limit ends the round, and a
  dig in the same tick that already cleared space prevents it.
- **Gift during the celebration** — blocks queue and land in the
  next round; a paid gift is never wasted.
- **Disconnect** — round/celebration timers freeze; round, score,
  total dug and contributor list persist and restore.

## Streamer settings

Edit `SETTINGS` at the top of `game.js`: pile limit, starting pile,
round timer on/off + length + survived mode, blocks per
comment/like batch/gift tier/share/follow, drop-rate cap, dig power,
charged-dig size and hold time, combo window, auto-dig on/off +
cadence + pause, tide trickle.

## How to test

```bash
bash tests/run-all.sh 087-sand-breaker
```

Or open `http://127.0.0.1:8901/games/087-sand-breaker/?sim=1` and
use the simulator panel (click blocks / press SPACE to dig by hand).

## Test sequence (`tests/sequences/087-sand-breaker.json`)

Join prompt, comments dropping photo blocks, 10 likes = +1 block,
small/medium gifts, share, follow gold blocks, a large-gift
sandstorm (+40, shake), more comments and likes. The queue (5/s)
outruns the auto-dig fallback, the pile hits the test limit, the
"BURIED — CHAT WINS" celebration fires, and the next round starts
with the leftover queue still falling — so the screenshot shows
round 2 with the score at ⛏️ 0–1 🌊.

## Judgment calls

- **Join flow / gift table / structure** are not stated on the
  source page; the prompt's suggested defaults are implemented as
  editable settings.
- **Timer** defaults to the prompt's "survived" win;
  `timerWinMode: 'none'` flips it to clear/limit only.
- **Follow blocks** are all five gold-trimmed (the prompt's "with a
  gold-trimmed block" read as the set).
- **Queue carry-over**: blocks still falling at round end land in
  the next round rather than vanishing — the prompt's "queue must
  not silently drop them" taken literally. Chat momentum can bury
  the streamer twice in a row; that is the joke working as intended.
- **Auto-dig fallback** is an addition for unattended OBS use (the
  prompt assumes a streamer at the mouse); it is a setting, default
  on, and streamer input always pre-empts it.
- **Test scale**: pile limit 44 (real: 500), starting pile 12
  (real: 40), round timer 15s (real: 3 minutes), celebration 2.5s
  (real: 8s) so the harness genuinely reaches the buried ending and
  the next round; real values are in the settings comments.
- **Music**: no audio files ship (offline rule); the engine synth
  plays landing thuds, dig pops, a win fanfare and a sad slide on a
  burying.

## Deviation from the prompt

The prompt is a first-person 3D game (Unity/Godot, mouse-look,
raycast digging, photo-texture atlas). This build is a **CSS field
view stand-in**: turquoise sea and palms at the edges, a grid field
of sand blocks each printed with the sender's circular photo and
name tag, and the shovel swinging at the bottom of the frame —
clicking a block is the raycast dig, SPACE digs the aimed/top
block. No external assets, fully offline.
