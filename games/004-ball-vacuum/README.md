# Ball Vacuum

A funfair ball pit and one vacuum hose. Suck up every ball — zero balls left
is the win, and the next round brings even more balls.

## How it plays

- **Likes** speed the vacuum: each like = +1 suction for 0.5 s (1 s
  bucketing). The hose always runs slowly on its own, so an empty room still
  clears.
- **Comments** drop a ball in your colour with your name on it: 1 per viewer
  per 20 s. The room caps at 300 balls (oldest unnamed balls are the ones a
  flood would push out; excess comment balls are ignored, no error).
- **Gifts (help)**: small = vacuum a burst of 5 balls; medium = 10 s double
  suction; large = a second hose for 30 s.
- **Gifts (sabotage)**: a gift whose text contains a sabotage word
  (`clog`, `sabotage`, `boom`, `block`, `jam` — editable in
  `SETTINGS.sabotageKeywords`) is sabotage instead: small/medium = drop 10
  extra balls; large = clog the hose for 5 s (no suction) with a 20 s
  cooldown.
- **Follow** = drop a golden ball (bonus when vacuumed). **Share** = confetti
  + 3 balls vacuumed. **Join** = welcome only.
- **Win**: balls hit 0 → carnival fanfare, win screen, then a fresh room
  (100, then 150, then 200 balls, +50 per round after that). If the hose is
  clogged when the last ball would go in, the win waits until the clog clears.
- **Optional round timer** (`SETTINGS.roundTimerSec`, default 0 = off):
  "clear the room in 5 minutes or the balls refill".
- **Disconnect**: ball count, round and totals persist for 5 minutes and are
  restored on reload.

## Note on the gift mapping

The source prompt maps the same gift tiers to both help and sabotage (small
= burst 5 *and* +10 balls; large = second hose *and* clog). Both cannot fire
from one gift, so gifts default to help and a sabotage keyword in the gift
text flips that gift to sabotage. Retune the keyword list, or swap the
defaults, in `SETTINGS`.

## Controls / settings

All settings live in the `SETTINGS` object at the top of `game.js`: starting
ball count, round scaling, base suction, like→suction value, comment
cooldown + room cap, gift burst / double / second-hose values, sabotage
amounts + clog duration/cooldown, sabotage keywords, share value, optional
round timer. Mute via the `?sim=1` panel.

## How to test

```bash
cd tiktok-live-games
python3 -m http.server 8901
# open http://127.0.0.1:8901/games/004-ball-vacuum/?sim=1
bash tests/run-all.sh 004-ball-vacuum
```

Test checklist: (a) likes speed the vacuum (suction badge + faster count
drop); (b) a comment drops a named ball; (c) reaching 0 balls triggers the
win screen and a new round; (d) a sabotage gift (gift text `clog`) adds balls
or clogs the hose; (e) the ball cap holds under a comment flood.

## What the sequence covers

`tests/sequences/004-ball-vacuum.json`: join, two comments (named balls),
likes (suction boost), a small gift (burst of 5), a medium gift (double
suction), a follow (golden ball), a share (confetti + 3 vacuumed), a large
gift (second hose), and a large gift with text `clog` (hose clog, cooldown).
