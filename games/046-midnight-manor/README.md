# Midnight Manor — TikTok LIVE Game

A haunted-manor survival game: the chat's survivors light the
Great Lamps and escape before the Night Warden catches them all.

## How to play (viewers)

- **💬 Any comment** — joins you as a survivor in the manor hall
  on your first comment, with your name and photo. Further
  comments cheer (3-second per-viewer cooldown). If the streamer
  sets a `joinWord` (e.g. `JOIN` or `ME`), only comments with that
  word join you.
- **❤️ Likes** — 10 likes = +1% of the current lamp (batched, so
  floods land as one tick), with a visible spark burst every 50
  likes.
- **🎁 Small gift** — +5% lamp.
- **🎁 Medium gift** — +15% lamp and a speed boost for every
  survivor (10 s; boosted survivors dodge the Warden's catch).
- **🎁 Large gift** — instantly lights one Great Lamp.
- **🔁 Share** — +10% move speed for 10 s for your survivor
  (max one active boost; you dodge a catch while boosted).
- **➕ Follow** — you spawn holding a lit candle and start ahead:
  +5% lamp the moment you arrive.
- **Join (room entry)** — your ghostly face appears at a manor
  window (cosmetic only).

## The loop

Lobby (viewers join, 3 s in the test default; 30 s on a real
stream) → the round starts once at least one survivor is in →
survivors light 3–5 Great Lamps (3 in the test default) through
likes and gifts while the Night Warden patrols → all lamps lit,
the escape door opens and the survivors escape (win) → results
screen showing survivors vs caught → next round (caught survivors
return, lamps reset).

**Lose conditions:** the Warden catches every survivor, or the
round timer expires with lamps unlit (60 s in the test default;
3–5 minutes on a real stream). The Warden's catch rate scales up
as lamps light (catch interval × (1 − 0.12 × lamps lit)), so late
rounds stay tense.

**Tie:** if the last lamp lights at the same moment as the last
catch, it counts as an escape win — lamp lighting resolves
immediately, before any catch timer runs, and the win is checked
before catches every tick.

## Edge cases

- **Empty room** — ambient mode: lamps light slowly on their own
  (1%/s) while nobody is in, so the scene never looks dead. The
  round only starts once ≥ 1 survivor joins, and the lobby clock
  starts when the first survivor arrives.
- **Sabotage gifts** — off by default (`sabotageEnabled: false`).
  When the streamer enables them, a gift at or above
  `sabotageGiftCoins` (2000) dims the current lamp by 10% and
  summons the Warden closer (next catch comes sooner).
- **Caught survivors** — removed from the hall and shown on the
  caught list; they return next round.
- **Spam** — per-viewer 3 s cheer cooldown and like batching keep
  floods readable; survivor chips cap at 50 visible with the rest
  counted as "+N in the hall".
- **Disconnect** — state freezes and the round resumes on
  reconnect; it never resets mid-round.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: number of
Great Lamps (3–5), lobby / round / results lengths, likes per
percent and spark-burst size, the gift→lamp mapping, follow candle
boost, share speed boost, sabotage on/off + threshold, Warden
catch interval and scaling, join word (`null` = any comment),
comment cooldown, ambient lamp rate, survivor cap, leaderboard
size (top 3).

## How to test

```bash
bash tests/run-all.sh 046-midnight-manor
```

Or open `http://127.0.0.1:8901/games/046-midnight-manor/?sim=1` and
use the simulator panel.

## Test sequence (`tests/sequences/046-midnight-manor.json`)

Covers: three viewers joining as survivors by comment (including
a `join` word), likes (100 → +10% lamp), small / medium / large
gifts (+5%, +15% + speed, instantly light a lamp), share (speed
boost for a survivor), follow (candle spawn + lamp boost), a join
event (ghost face at the window), two more large gifts to light
the remaining lamps and open the escape door, a survivor cheer,
and 50 more likes for the spark burst. The harness sees all three
lamps lit, the door open, and the escape result.

## Judgment calls

- **Test defaults are faster than a real stream** so the harness
  can see a round end: lobby 3 s (real 30 s), round 60 s (real
  3–5 min), results 8 s (real 15 s), 3 lamps (real 3–5), Warden
  catch every 9 s (real 20 s, scaling with lamps lit).
- **Any-comment join is the default** (`joinWord: null`); the
  join-keyword alternative is one setting away.
- **Follow "starts ahead"** is implemented as a lit candle badge
  plus +5% lamp progress on arrival.
- **Speed boosts matter**: a boosted survivor (share or medium
  gift) dodges the Warden's catch, so the boost is a real
  mechanic, not just a badge.

## Deviation from the prompt

The prompt recommends Unity/Godot for a stylised-realistic 3D
manor. This build is a **full canvas scene** (original art, no
external assets, works fully offline): a gothic hall with stone
walls, arched moon windows (ghost faces of joining viewers appear
in them), banners, cobwebs, checkered floor and rug, mist and bats.
The Great Lamps hang as chained lanterns whose candle flames and
glow grow with progress; the escape door is chained and padlocked
until it swings open onto dawn light rays. Survivors are detailed
characters (varied hair/outfits/scarves, scared/happy/excited
expressions, candle holders for followers, speed lines when
boosted, cheer speech bubbles, caught survivors as framed ghosts),
and the Night Warden looms at right — high collar, cape, cravat,
medallion, claw hands, lantern, red eyes and fangs — lunging on
catches and recoiling in shock when the survivors escape.
