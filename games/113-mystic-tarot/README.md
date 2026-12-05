# 113 Mystic Tarot

A gentle tarot reading table. Viewers type 🔮 or ask a question,
join the queue, and get a 3-card spread (past / present / future)
dealt face-up one by one with meanings, then a warm verdict banner.
No win/lose — readings run continuously until the streamer ends
the LIVE. All card meanings and verdicts are original template text
written for this game, entertainment-framed and positive-leaning
only: never health, death, money-loss or relationship-ending.

## How viewers play
- **Join:** comment **🔮** (anywhere in the comment) or any question
  ending in **?**. Your name + photo + question show above the cards
  for your whole reading. One active request per viewer; asking
  again tells you your queue position (#N).
- **Gifts:** small = 🕯️ candle offering (energy, and you auto-join
  the queue); medium (100+) = 👑 VIP queue jump to the front;
  large (500+) = jump **plus** a 5-card VIP spread (past / present /
  hidden gift / gentle challenge / future). Gifting during your own
  reading upgrades it to 5 cards live. Paid gifts never drop —
  gifters auto-join, overflow keeps its position and carries over.
- **Likes** fill the candle-energy meter; a full meter flares the
  candles and stamps a 💜 heart on the current reading. Likes during
  a reading count toward the **reading of the hour** spotlight.
- **Comments** during someone else's reading float as named stars;
  they never interrupt. **Follow** queues a one-card welcome pull.
  **Share** bursts stars + energy. **Join** floats a moon welcome.
- **Streamer:** Space / Next-card button deals the next step and
  pre-empts the timer; `N` skips a reading; `Q` hides/shows question
  text (privacy); auto-advance toggle. Auto-advance is the
  unattended fallback (shuffle → flips → verdict → next, hands-free
  for OBS); gifts never trigger it.

## Input → action (as implemented)
| Input | Effect |
|---|---|
| Comment with 🔮 or ending in ? | Joins reading queue (one per viewer, position shown) |
| Other comment | Floating star with your name |
| Gift small (<100) | Candle energy + auto-join queue |
| Gift medium (100–499) | Queue jump to front |
| Gift large (500+) | Queue jump + 5-card VIP spread |
| Like | Candle energy; full meter = flare + heart stamp |
| Follow | One-card welcome pull queued |
| Share | Starburst + energy |
| Join | Moon welcome float |

## SETTINGS (top of `game.js`)
`spreadSize` 3, `vipSpreadSize` 5, `welcomeSpreadSize` 1,
`queueMax` 10 (overflow keeps position, never drops),
`queueDisplayMax`, `shuffleMs` / `flipMs` / `verdictMs` / `idleGapMs`
(test-shortened; real values in comments — flip 9 s ≈ 30–45 s
readings, verdict 8 s), `autoAdvance` (fallback on/off),
`giftMode` (`jump` default / `upgrade-only` / `off`),
`giftJumpThresholdCoins` 100, `giftVipThresholdCoins` 500,
`giftGapMs`, `smallGiftEnergy`, `energyPerLike`, `energyGoal` 100,
`shareEnergy`, `welcomePullOnFollow`, `commentCooldownMs`,
`showQuestion`, `questionMaxChars`, `verdictStyle: 'gentle'`,
`blocklist`, `rngSeed`, `saveIntervalMs`.

## Judgment calls / defaults
- Gift job was unstated ("jump **or** upgrade"): default does both
  by tier — medium jumps, large jumps + upgrades. `giftMode:
  'upgrade-only'` flips to upgrade-without-jump; `'off'` makes gifts
  energy-only (gifter still auto-joins).
- Deck: an original 22-card deck (The Wanderer, The Lantern, The
  Moon Garden…) instead of traditional major arcana, so meanings are
  fully original and no card is frightening. Each card has a glow
  score; the spread average picks a bright / warm / gentle-pause
  verdict band. "Wait" verdicts are kind, never ominous.
- Blocked or link-spam questions display as "a secret question 🤫";
  a bare 🔮 displays as "a question held in the heart 💜".
- Queue, counts, recent readings and reading-of-the-hour persist
  30 min across disconnects/reloads; engine freezes events while
  disconnected and replays them on reconnect.
- Test-shortened pace (real values in SETTINGS comments) so a full
  reading + VIP verdict fits the harness sequence.

## Deviation
Prompt suggests Unity/Godot or web; this is the web build: CSS
velvet table, flickering candle emoji, gold-foil flip cards, a
stylised reader who nods on each reveal, engine synth audio only
(flip chimes, warm fanfare / soft minor note), fully offline.

## Test
`bash tests/run-all.sh 113-mystic-tarot` — sequence asks a question,
queues 🔮 + question + welcome pull, fills candle energy to a heart
stamp, fires small/medium/large gifts (jump + VIP upgrade), sends a
blocklisted question (sanitised), and reaches a dealt spread with
the verdict banner shown.
