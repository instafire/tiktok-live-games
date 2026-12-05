# Helix Duel — TikTok LIVE Game

Two helix towers side by side, blue vs red. Viewers pick a side and
push their ball down their tower while sabotaging the rival. First
ball to the base wins the round; best of 3 rounds wins the match.

## How to play (viewers)

- **💬 Comment `LEFT` or `RIGHT`** (or `A` / `B`) — pick a tower;
  your photo joins that side's supporter rail. Sides lock mid-round;
  switch between rounds.
- **🎁 Small gift** — ⬇️ drop your ball.
- **🎁 Medium gift** — 🥷 steal a floor: the rival ball is pushed
  back up one floor.
- **🎁 Large gift** — 💥 reset the rival ball to the top (cooldowns
  apply; a blocked reset becomes a mega-drop of your own ball).
- **❤️ Likes** — every 100 likes for your side drops your ball one
  floor (per-side like meters shown).
- **➕ Follow** — +1 floor drop for your side. **🔁 Share** — burst.
- **Join** — LEFT/RIGHT prompt.

Gifting without picking a side auto-backs the trailing side (and
joins you to it) — a paid gift always does something. Flip
`defaultGiftSide` to `'left'`/`'right'` to change that. Gifts sent
between rounds bank a drop into the next round's opening.

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Comment `LEFT`/`A` | Join blue side | Locked mid-round |
| Comment `RIGHT`/`B` | Join red side | Locked mid-round |
| Like (per 100/side) | +1 floor drop | Per-side meters, batched |
| Gift small | ⬇️ Drop own ball | |
| Gift medium | 🥷 Steal rival floor | Rival ball up 1 |
| Gift large | 💥 Reset rival to top | Cooldowns; else mega-drop |
| Follow | +1 floor for your side | Auto-backs if unjoined |
| Share | Visual burst | |
| Join (room entry) | — | LEFT/RIGHT prompt |

All values are suggested defaults (not stated on the source page)
and editable in `SETTINGS` at the top of `game.js`.

## The match loop

Countdown → both balls drop floor by floor as each side's chat acts
→ sabotage callouts → first ball to the base wins the round → recap
(score, floors, steals) → towers reset. Best of 3; match win shows
the champion ceremony with each side's top gifter, then a fresh
match. HUD: per-side score + fan count, round and match score,
round timer, per-side progress bars and like meters, supporter
rails, top gifters per side, duel feed. The last actor's photo rides
on their side's ball.

A round that stalls auto-drops both balls until someone finishes, so
a duel can never deadlock (`autoDropMs` adds an empty-room drop
interval; gifts never trigger the fallback).

## Edge cases

- **Spam** — per-viewer and per-side global reset cooldowns; a
  blocked reset converts to a mega-drop, never a dropped gift.
- **Draw** — both balls finishing within the same 1-second window
  draws the round and replays it, nobody scores.
- **Unjoined gifter/liker/follower** — auto-backs the trailing side.
- **Disconnect** — timers freeze; match-win history persists. One
  side's chat going quiet just means the stall rule carries them.
- **Side switching** — between rounds only.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: side names, floors per
tower, rounds to win, gift magnitudes, `largeReset: false` (large
gift drops your own ball instead of resetting), reset cooldowns,
like-to-drop ratio, default side for unjoined gifters, stall timers.
**R** resets the match. Two-streamer note: both chats feed the same
event bus; viewers self-sort with LEFT/RIGHT (see
`docs/CONNECTOR.md` for dual-account ingestion).

## How to test

```bash
bash tests/run-all.sh 093-helix-duel
```

Or open `http://127.0.0.1:8901/games/093-helix-duel/?sim=1` and use
the simulator panel.

## Test sequence (`tests/sequences/093-helix-duel.json`)

Join, LEFT/RIGHT picks, small drops both sides, medium steal, 100
likes dropping blue, follow drop, large reset of red, blue wins
round 1; red wins round 2 (share included); round 3 with an `A`
join, steal, reset, follow and like-drop — blue wins the match 2–1
and the champion ceremony shows.

## Judgment calls

- **Join keywords / gift mapping / best-of-3** are the prompt's
  suggested defaults as editable settings.
- **Unjoined gifter auto-backs the trailing side** (the prompt
  offered most-recent-side or a split prompt; trailing keeps duels
  close and never wastes a gift). `defaultGiftSide` flips it.
- **Steal = rival ball up one floor** (platform removal rendered as
  lost progress, exactly one floor per steal).
- **Test scale**: 8 floors (real: 25), small drop 2 floors (real:
  1), 0.7s countdown (real: 3s), 1.3s recap (real: 10s), reset
  cooldowns 8s/3s (real: 60s/10s), stall after 6s (real: 60s) so
  the harness plays a full best-of-3 to the match ceremony; real
  values are in the settings comments.

## Deviation from the prompt

The prompt suggests 3D towers in Unity/Godot. This build is a **CSS
stand-in** in the same spirit and native to 9:16: two platform-stack
towers with alternating gaps, glossy bouncing balls wearing the last
actor's photo, centre VS badge, and per-side tinting — no external
assets, fully offline.
