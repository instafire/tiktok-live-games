# Graphics rework progress
Bar: games 119/120 (detailed canvas characters, layered scene, particles, polished UI).
001-020 prior rework judged below bar (letter chips, empty arena) — redo all 001-118. 119/120 skip.
Local synced to repo main 88a9c1c2 on 2026-12-05.

| Batch | Games | Status | Commit |
|---|---|---|---|
| 1 | 001-010 | done, PASS | 33bef94 |
| 2 | 011-020 | done, PASS | 20cef40 |
| 3 | 021-030 | done, PASS | 0af21c4 |
| 4 | 031-040 | done, PASS | ab98064 |
| 5 | 041-050 | done, PASS | e4a640c |
| 6 | 051-060 | done, PASS | 2cdf253 |
| 7 | 061-070 | done, PASS | 8585d1d |
| 8 | 071-080 | done, PASS | 1a36f2e |
| 9 | 081-090 | done, PASS | 5e57f5b |
| 10 | 091-100 | done, PASS | 42bab70 |
| 11 | 101-110 | done, PASS | 6801e9c |
| 12 | 111-118 | done, PASS | 577d296 |

## Pass 2 audit (2026-12-05, sample 001/060/118 vs 119/120)
Still trash: (1) characters posed/static, same expression regardless of state, repetitive clones; (2) scene is backdrop, not stage — no parallax depth, ambient motion weak; (3) UI clutter: duplicated stats (header+panels+feed say same thing), feed/leaderboard bury scene, no single hero element readable in 1s; (4) events land as number changes — no anticipation/follow-through, floating score, shake, hit-stop; (5) no tension language: close race/near-miss/comeback invisible; end states are text boxes not celebrations+recap; (6) attract mode doesn't teach format in most.
Pass-2 criteria: juice (squash/stretch, shake, particles w/ gravity, floating text, combos), state expressions + look-at + idle variety, parallax+ambient, hero UI + count-up counters + rank animation, persistent action prompt + tension callouts + recap card + attract teaching, synth SFX tiers. Mechanics/scoring/persistence/tests unchanged.

## Pass 2 (2026-12-05) — feel + presentation, all 120
Juice layer per game: hero count-up, tension callouts, combos, floating text, gravity particles, shake/squash, attract teaching, recap, tiered SFX+mute, feed declutter. Mechanics unchanged. All 120 harness PASS, screenshots inspected. Known weak: overlay/mascot expressions vs in-scene rigs in some batches, hero duplicates one HUD stat, floats can overlap in gift floods, attract/recap often code-verified only.
