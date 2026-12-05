# Phone Flip Parkour

A toy phone drives itself across 15 floating brick courses above the clouds.
Likes are the fuel, chat steers, and one big gift can send the whole run back
to Course 1.

## How it plays

- **Likes** charge the battery: 1 like = 1% battery. The phone only moves
  while battery > 0 and drains ~2% per second. Battery caps at 100%; overflow
  becomes a short speed boost.
- **Comments** steer: `left` / `L` / ⬅️ / 👈 or `right` / `R` / ➡️ / 👉.
  The most-voted direction in each 2-second window nudges the phone sideways
  (one vote per viewer per window; ties = straight). The live vote split is
  shown at the bottom. Steer off a platform edge, or crawl into a gap too
  slowly, and the phone falls.
- **Gifts**: small = +25% battery; medium = 5 s auto-balance (cannot fall);
  large = full reset to Course 1 (30 s cooldown) — or, if
  `SETTINGS.largeGiftAction` is changed to `'skip'`, skip to the next course.
- **Follow** = +10% battery. **Share** = 3 s speed boost. **Join** = welcome only.
- **Fall** = back to the start of the current course (or Course 1 if
  `SETTINGS.fallPenalty` is `'run'`). **Win** = finish Course 15: 15 s
  celebration, then the run restarts at Course 1. A per-run clock and a
  best-time record are shown at the top; the phone's screen shows the top
  liker's name.
- **Empty room**: battery drains, the phone stops, and a "tap LIKE to charge"
  prompt appears. The phone never auto-falls while stalled.
- **Disconnect**: the phone freezes; it resumes on reconnect. Progress
  (best time, wins, falls, resets) persists for 5 minutes.

## Note on the gift mapping

The source prompt gives the large gift two jobs at once: the help table says
"high tier = skip to next course" while the lose condition says the highest
gift tier RESETS the run. The reset is the source-stated lose condition, so
it is the default (`largeGiftAction: 'reset'`); change that one setting to
`'skip'` to flip the large gift to the help behaviour instead.

## Controls / settings

All settings live in the `SETTINGS` object at the top of `game.js`:
course count, start battery, drain rate, like→charge value, vote window,
nudge size, gift help values, reset tier + cooldown, fall penalty,
celebration length, auto-restart, stall prompt time, speeds, follow/share
values. Mute via the `?sim=1` panel.

## How to test

```bash
cd tiktok-live-games
python3 -m http.server 8901
# open http://127.0.0.1:8901/games/003-phone-flip-parkour/?sim=1
bash tests/run-all.sh 003-phone-flip-parkour
```

Test checklist: (a) likes raise the battery bar; (b) a `left` vote majority
steers left; (c) a fall returns the phone to the course start; (d) a large
gift resets to Course 1 and the 30 s cooldown blocks a second reset;
(e) finishing Course 15 shows the win screen.

## What the sequence covers

`tests/sequences/003-phone-flip-parkour.json`: join, likes (battery rises),
`left` votes (steering), a small gift (+battery), a medium gift
(auto-balance), a follow (+battery), a share (speed boost), a `right` vote,
and a large gift (full reset to Course 1 with cooldown).
