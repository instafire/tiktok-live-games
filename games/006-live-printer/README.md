# Live Printer

A row of 3 cute printers that prints every single LIVE interaction — gift, follow, like, share, join, comment — onto paper, live, with the viewer's photo and name. Ambient game, no win/lose. Every 100 prints the pile is "collected" with a celebration and the count resets.

## Controls (chat-driven)

| Input | Effect |
|---|---|
| Comment | Prints a slip with photo + name + message (identical spam text from one viewer within 10s prints once) |
| Gift, small tier | Standard slip |
| Gift, medium tier | Gold-border slip |
| Gift, large tier | Big poster print + fanfare |
| Follow | Green "NEW FOLLOWER" slip |
| Like | One tally slip per 100 likes, naming the top liker in that batch |
| Share | Share slip with a "SHARED!" stamp |
| Join | Welcome slip, first 10 joiners per minute (rest counted silently) |

## How to test

```bash
bash tests/run-all.sh 006-live-printer
# or open http://127.0.0.1:8901/games/006-live-printer/?sim=1 and use the dev panel
```

## What the sequence covers

`tests/sequences/006-live-printer.json`: 70 distinct comments, a 500-like flood (batched into 5 slips), 10 follows, 5 shares, gifts of each tier, 10 joins, and a duplicate-spam comment pair that collapses to one print — 106 prints total, so the 100-print milestone fires during the sequence.

## Checklist mapping

- (a) A comment prints with correct photo, name, text — the active slip shows all three at phone-readable size.
- (b) A gift prints a larger slip — medium = gold border, large = poster-size slip.
- (c) 500 rapid likes produce batched prints, not 500 slips — one slip per 100 likes.
- (d) Duplicate spam text collapses — same viewer + same text within 10s prints once.
- (e) The 100-print milestone fires — the sequence generates 106 prints; the pile is collected with a celebration and the counter resets.

## Notes / deviations

- Print queue is capped at the latest 20 jobs (oldest like/join jobs dropped first) so a disconnect backlog never buries the printer; the queue count ("printing N more…") is always visible.
- All settings are editable in the `SETTINGS` object at the top of `game.js` (`milestoneInterval` included, so the milestone can be reached faster in tests).
