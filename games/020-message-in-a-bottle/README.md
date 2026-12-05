# Message in a Bottle — TikTok LIVE Game

A calm comment-reading game on a sunset beach: every comment becomes a
bottle that washes up with the viewer's photo, and the streamer opens it
and reads the message out loud.

## How to play (viewers)

- **Comment (any text)** — spawns a bottle with your photo and the full
  comment text. Commenting is joining; no keyword needed. Bottles open
  in arrival order, oldest first.
- **🎁 Gift (any)** — sends a **golden bottle** that jumps the queue and
  gets opened next, with the gifter's name announced.
- **❤️ Like** — makes the waves sparkle and adds a glow to the newest
  bottle; no queue effect.
- **Follow** — a bottle with a "NEW FOLLOWER" ribbon.
  **Share** — a bottle with a "SHARED THE LIVE" ribbon.
  **Join** — welcome only.

## The loop

Comment → bottle washes up → waits in the queue along the bottom edge →
opened (by the streamer, or automatically) → message shown large in the
centre → bottle collected into the "read" pile → next bottle. Click any
waiting bottle to open it, click the open bottle (or the "OPEN NEXT
BOTTLE" button) to move on. **Auto-open mode is ON by default**: the
oldest bottle opens every 20s when the streamer is busy.

## Queue, spam, filters

- One visible bottle per user in the queue at a time — a second comment
  from the same viewer folds into their bottle as a ×2 count badge
  instead of a second bottle.
- At most 10 bottles are shown bobbing at once; extras are never
  dropped, just counted ("+N more bottles riding in…").
- **Profanity/keyword filter** (`SETTINGS.profanityFilter`, a short
  default list of common profanities): a comment matching a filtered
  word is held for review — never shown, counted in the "held" badge.
- **Session goal** (`SETTINGS.sessionGoal`, default 50 bottles read):
  a celebration overlay + fanfare when the read count reaches it. Set
  it to 0 for no goal.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: auto-open on/off
and interval, session goal, visible-bottle cap, opened-bottle display
duration, golden-bottle gift threshold, like → sparkle rate, the
profanity/keyword filter list, and queue-overflow behaviour.

## How to test

```bash
bash tests/run-all.sh 020-message-in-a-bottle
```

Or open `http://127.0.0.1:8901/games/020-message-in-a-bottle/?sim=1`
and use the simulator panel.

## Test sequence (`tests/sequences/020-message-in-a-bottle.json`)

Covers: join, two comments (two bottles with photo + full text), likes
(wave sparkle), a small / medium / large gift (three golden bottles
jumping the queue), share (ribbon bottle), follow (ribbon bottle), a
filtered comment ("damn…" — held, not shown), and a repeat comment
from the same viewer (collapses into the ×2 count badge). The harness
asserts game state changes after the sequence (queue, totals, held
count, sparkle).

## Judgment calls (decided for this build)

- Any comment spawns a bottle with photo + full text; gift = golden
  bottle jumping the queue; follow = "new follower" ribbon bottle;
  share = "shared the LIVE" ribbon bottle.
- Auto-open mode ON by default, oldest bottle every 20s.
- One visible bottle per user in the queue; extras collapse into a
  count badge.
- Filtered bottles are held, not shown; the filter list is an editable
  setting with a short default list of common profanities.
- Optional session goal, default 50 bottles, with a celebration when
  reached.
