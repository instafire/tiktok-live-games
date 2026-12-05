# Hill Rush

A hill-climb car that only keeps moving while the chat feeds it gas, nitro, jumps and fuel. Run ends when the car runs out of fuel and rolls back; distance is the score; beat the stream's best distance to win the round. A new run starts automatically after a 10-second results screen.

## Controls (chat-driven)

| Input | Effect |
|---|---|
| Gift, small tier (1–99 coins) | Gas: +20% fuel |
| Gift, medium tier (100–499) | Nitro (5s, 2× speed) + one jump |
| Gift, large tier (500+) | Full tank |
| Like | Fuel trickle — 100 likes = 1% fuel |
| Comment | Plants a roadside flag with your name (first comment per viewer per run) |
| Follow | +5% fuel |
| Share | Brief nitro (2s) |
| Join | Welcome only |

## How to test

```bash
bash tests/run-all.sh 005-hill-rush
# or open http://127.0.0.1:8901/games/005-hill-rush/?sim=1 and use the dev panel
```

## What the sequence covers

`tests/sequences/005-hill-rush.json`: join, flag comment, 200 likes, a gift of each tier (gas / nitro+jump / full tank), follow, share. The harness asserts game state changed; the canvas shows the car climbing, fuel gauge, distance, best-distance flag, and top fuel donors.

## Checklist mapping

- (a) Fuel drains and the car stalls at 0% — fuel drains ~2.2%/s on flat, faster uphill; at 0 the car stops and the run ends.
- (b) A gas gift refills the gauge — small-tier gift adds 20%.
- (c) Nitro visibly speeds the car — medium gift: 2× speed for 5s with a flame, max 2 stacked.
- (d) A jump clears an obstacle — medium gift also queues a jump; hitting a rock unjumped costs 5% fuel.
- (e) New best distance updates the flag and persists — gold flag on the hill at the best distance, saved to localStorage (all-time by default).

## Notes / deviations

- The prompt assigns both nitro and jump to the medium tier, so one medium gift fires both (nitro + one queued jump) rather than splitting the tier.
- A fuel gift received after a run ends is banked into `pendingFuel` and applied to the next run, never lost.
- Disconnect freezes the car (engine queues events); it resumes on reconnect.
- All settings are editable in the `SETTINGS` object at the top of `game.js`.
