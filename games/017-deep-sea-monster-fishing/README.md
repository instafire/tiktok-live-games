# Deep Sea Monster Fishing — TikTok LIVE Game

A co-op tug-of-war: the whole chat reels a giant sea monster up from the
deep before the fishing line snaps.

## How to play (viewers)

- **No join step** — everyone in the chat is on the same team pulling
  together. Your first like/comment of the round marks you as a "puller"
  and your contribution counts toward the round leaderboard.
- **❤️ Like** — reels in (small pull per like; likes are batched into a
  continuous reel rate, not per-event physics).
- **💬 Comment** — a stronger pull than a like (−2 m), per-viewer cooldown
  ~3 s to stop spam.
- **🔁 Share** — cools the line (−15 heat), per-viewer cooldown ~10 s.
- **🎁 Gift** — depth bomb / rescue sub by tier:
  - **Small gift** — depth bomb 💣: stuns the monster, pauses heat gain
    for 5 s.
  - **Medium gift** — bigger bomb + partial line cooling (−30 heat).
  - **Large gift** — rescue submarine 🚢: hauls the monster up 30 m and
    fully cools the line.
- **Follow** — one-off pull burst (−5 m). **Join** — welcome only.

## Objective, win, lose

Pull the monster to the surface (depth 0) = **catch** 🎉, top puller named
by name, next round starts deeper with faster heat gain. If line heat hits
100 the line **snaps** 💥, the monster escapes, the top puller is still
named, and the next round starts one depth level shallower. Line heat rises
constantly and faster at greater depth. In an empty room heat still rises
slowly and the monster slowly sinks back, so the round stalls rather than
auto-winning ("chat needed").

## Top puller and ties

The round leaderboard ranks viewers by total metres pulled. Ties are broken
by **earliest to reach the tied total**. Recent gifters' names float up as
bubbles.

## Round structure

Round loop: monster appears at a starting depth → chat reels while heat
builds → shares and gifts manage heat and add bursts → monster surfaces =
catch + celebration + top puller named → next round deeper. Suggested round
length 2–5 minutes depending on chat activity.

## Edge cases

- **Spam:** per-viewer comment (3 s) and share (10 s) cooldowns, like
  batching — a single user cannot solo the round.
- **Disconnect:** depth and heat freeze; the round resumes on reconnect.
- **Tie:** earliest to reach the tied total wins the top-puller spot.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: starting depth per
round and depth increase per catch, heat build rate, like/comment pull
values, share cooling value, gift→bomb/sub mappings and thresholds, snap
penalty (one level shallower), round-end length, music and sound-effect
volumes (mute via `TikLive.audio.setMuted(true)` from the `?sim=1` panel),
reset (`TikLive.registerGame` reset, or the Reset button in the `?sim=1`
panel).

## How to test

```bash
bash tests/run-all.sh 017-deep-sea-monster-fishing
```

Or open `http://127.0.0.1:8901/games/017-deep-sea-monster-fishing/?sim=1`
and use the simulator panel.

## Test sequence (`tests/sequences/017-deep-sea-monster-fishing.json`)

Covers: join (no sign-up), likes (reel rate), comment (strong pull),
a small gift (depth bomb stun), a medium gift (bomb + cooling), a large
gift (rescue sub haul + full cool), share (line cooling), follow (pull
burst). The harness asserts game state changes after the sequence.
