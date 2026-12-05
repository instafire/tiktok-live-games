# Gold Magnet

A giant magnet drags gold coins out of a vault while the chat helps with lightning or sabotages with resets, extra gold and jail. Objective: remove all the gold. Reaching 0 clears the vault with a fanfare and opens a bigger one (10,000 → 15,000 → 20,000 → +5,000 each). No lose condition; sabotage only slows progress.

## Controls (chat-driven)

| Input | Effect |
|---|---|
| Like | +1 pull power for 0.5s each; coins visibly stream faster |
| Gift, small tier (1–99 coins) | Extra gold: +100 coins poured back in |
| Gift, medium tier (100–499) | Alternates lightning / jail (see below) |
| Gift, large tier (500+) | Reset: +500 coins back, 60s cooldown, never above the vault's starting total |
| Comment | Drops a coin stamped with your name into the vault (1 per viewer per 30s) |
| Follow | +10 coins pulled instantly |
| Share | Sparkle burst |
| Join | Welcome only |

## How to test

```bash
bash tests/run-all.sh 007-gold-magnet
# or open http://127.0.0.1:8901/games/007-gold-magnet/?sim=1 and use the dev panel
```

## What the sequence covers

`tests/sequences/007-gold-magnet.json`: join, named-coin comment, 100 likes, a gift of each tier (extra gold / lightning / reset), a second medium gift (jail), follow, share. The harness asserts game state changed.

## Verifying the 0-coin win path

Reaching 0 from 10,000 in a scripted test is impractical, so the starting vault size is overridable with a URL param:

```
http://127.0.0.1:8901/games/007-gold-magnet/?coins=50&sim=1
```

Open that URL, hit "Run demo sequence" in the dev panel (lightning −50, follow −10, likes, base pull) and the vault clears, the win screen shows top helpers/saboteurs, and the next vault (15,000) opens after 10s. Verified manually this way.

## Checklist mapping

- (a) Likes visibly speed the coin stream — each like adds pull power; the pull rate readout and coin stream speed rise.
- (b) A lightning gift pulls a burst — medium gift #1: −50 coins at once with a flash.
- (c) A jail gift stops pulling for its full duration — medium gift #2: cage drops over the magnet for 10s with a countdown, pull rate reads 0.
- (d) A reset adds back only the configured chunk — large gift: +500, capped at the vault total, 60s cooldown.
- (e) Reaching 0 shows the win screen and opens the next vault — see "Verifying the 0-coin win path" above.

## Notes / deviations

- The prompt assigns lightning, jail AND extra gold across the tiers with medium tier carrying both lightning and jail. There is only one medium tier, so medium gifts alternate deterministically: 1st = lightning, 2nd = jail, 3rd = lightning, … — documented here and in `game.js`. Both mechanics fire in the test sequence.
- Jail during a lightning strike: the lightning resolves first, then the jail applies (tracked via `lightningPending`).
- Empty room: slow base auto-pull (2/s) so the counter still falls. Coin count persists 5 minutes across reloads.
- All settings are editable in the `SETTINGS` object at the top of `game.js`.

## Art (presentation redo)

Canvas scene: hard-hat magnet mascot (face, arms, N/S poles with stuck coins,
mood reactions — dizzy when jailed, shocked on lightning, annoyed on
reset/extra-gold, excited at high pull), guard cat with flashlight and a
raccoon thief with loot sack in the foreground corners, giant vault door,
brick chamber, lamps, treasure shelves, layered coin mound with gold bars,
gems, twinkles and named stamped coins, magnetic field arcs, detailed jail
cage with padlock, branched lightning, coin rain and win confetti. All
original canvas art, no external assets; mechanics unchanged.
