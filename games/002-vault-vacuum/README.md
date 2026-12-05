# Vault Vacuum

Vacuum-tycoon: suck a pile of cash out of a bank vault, bank it, and spend it
on better machines up to the golden truck.

## Controls (chat)

No join keyword is required — every viewer participates through likes and
gifts. Commenting `ME` shows a welcome banner.

| Input | Effect |
|---|---|
| Like | Each like = +1 suction for 0.5s, stacking, applied in 0.5s buckets. The suction meter shows the live rate. |
| Comment | Drops a named cash bundle (+$10 to the pile) with the viewer's name and photo — 1 per viewer per 30s. |
| Gift small (1–99 coins) | +10% suction for 10s (stacks, capped at +100%). |
| Gift medium (100–499 coins) | Instant $250 cash bonus. |
| Gift large (500+ coins) | A helper machine (labelled with the sender's name/photo) that vacuums on its own for 30s. Max 5 at once; extras queue. |
| Follow | +$25 cash bonus + "thanks" banner. |
| Share | Golden sparkle burst. |
| Join | Welcome banner only. |

## Loop

- One continuous run, no rounds: vacuum the pile → cash rises → spend cash on
  the next machine → suction rises → the pile shrinks faster.
- Machine ladder (default prices/suction in `SETTINGS.machines`): Hand Vac
  (2/s) → Shop Vac ($250, 6/s) → Turbo Vac ($1,000, 15/s) → Mega Sucker
  ($3,000, 35/s) → Vault Hoover 9000 ($8,000, 80/s) → Golden Truck
  ($20,000, 200/s).
- Buying the golden truck shows the win screen (fanfare + top gifters). The
  run keeps going after "Keep vacuuming".
- When a pile empties, a fresh pile spawns at 1.5x value, so a long stream never
  dead-ends. Overflow vacuumed from an emptied pile is banked into the next
  pile, never lost.
- Empty room: the base machine still vacuums slowly, so the pile shrinks.
- Optional session timer (`SETTINGS.sessionTimerMs`, default off).

## Streamer controls

On-screen buttons: Buy next machine (also used when auto-buy is off), Pause,
Reset, Mute. All tunables live in the `SETTINGS` object at the top of
`game.js`: starting pile value, cash per unit vacuumed, machine ladder (names,
prices, suction rates), like → suction value, gift-tier → boost mapping,
auto-buy toggle, pile respawn multiplier, bundle value/cooldown, join word,
session timer, persistence window (cash + machine level kept 5 min across
disconnect/reload).

## How to test

```bash
bash tests/run-all.sh 002-vault-vacuum
```

The scripted sequence (`tests/sequences/002-vault-vacuum.json`) covers: a join,
`ME` comments, a plain comment (bundle drop), two like buckets, a gift of each
tier (Noah small, Zoe medium, Ethan large), a share, and a follow. The medium
gift's $250 bonus plus vacuumed cash buys the Shop Vac under auto-buy, proving
the ladder. The harness asserts game state changed and saves a screenshot to
`tests/screenshots/002-vault-vacuum.png`.

Manual checks (open with `?sim=1` for the simulator panel):

- (a) Send likes — the suction meter jumps and the pile shrinks visibly faster.
- (b) Bank $250+ — the Shop Vac is bought automatically and suction rises to 6/s.
- (c) Reach the golden truck — the win screen appears. For a quick check, set
  the Golden Truck price to `100` in `SETTINGS.machines` and reload.
- (d) Let a pile empty — a fresh, bigger pile spawns immediately.
- Disconnect/reconnect: the sim panel's Disconnect freezes events; cash and
  machine level are saved every 15s and restored for 5 min after a reload.
