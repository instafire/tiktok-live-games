# Chest Cove — TikTok LIVE Game

A find-the-token game: chests fall onto a sunny island cove, the
explorer hero opens them one by one, and one chest secretly holds
the Golden Token. Whoever added that chest is the Token Finder and
the round ends.

## How to play (viewers)

- **🎁 Small gift** — adds 1 chest with your name and photo on it.
- **🎁 Medium gift** — adds 3 chests.
- **🎁 Large gift** — adds 5 chests plus a **golden chest**, which
  never holds the token but pays a +50 coin bonus when opened, so
  big gifts stay rewarding even without the token.
- **❤️ Likes** — every 25 likes adds 1 chest, capped at 1 per
  5 seconds. Likes never remove chests.
- **🌊 Removal gift** — a gift of **2000+ coins** removes the
  OLDEST chest from the beach instead of adding (a wave sweeps it
  away). The token chest can **never** be removed, only opened —
  this protection is always on and not toggleable.
- **💬 `OPEN` + chest owner name** (e.g. `OPEN Ruby`) — votes for
  which chest the hero opens next. Most-voted chest opens first,
  one vote per viewer per round.
- **🔁 Share** — +1 chest. **➕ Follow** — +1 chest with your name
  on it. **Join** — no effect on chests.

## The loop

Chests fall onto the beach with a bounce → the hero walks to the
next chest (most-voted first, spawn order as fallback) → opens it
with a lid-shake and a sparkle (empty: coin puff; golden: coin
bonus; token: golden celebration) → if the token is found, the
chest's owner is crowned Token Finder, the round ends with an
8-second celebration (15 s on a real stream), and a new round
starts with a fresh token hidden → if not, the hero moves on.
Ambient spawns (one chest per 3 s in the test default, 20 s on a
real stream) keep the beach populated even without gifts. A round
cap of 8 chests in the test default (30 on a real stream) prevents
an endless round: at the cap no new chests spawn and the hero opens
rapidly until the token is found.

## Edge cases

- **Token hiding** — the token hides in the 3rd viewer-added chest
  of the round by default (`tokenSpawnNumber: 3`, deterministic so
  the harness can see a token find; set it to 0 for a random 1–5
  each round). Golden and ambient chests never hold it. If every
  chest is opened without finding the token, it re-hides in the
  next spawned chest.
- **Removal gift vs token chest** — removal always skips the token
  chest; if it is the only chest left, the feed says it is
  protected and nothing is removed.
- **Visible cap** — at most 24 chests render on the beach; further
  adds queue and appear as chests are opened or removed.
- **Vote spam** — one `OPEN` vote per viewer per round.
- **Empty room** — ambient spawns keep the game running and the
  hero opens chests on its own, so a solo stream still finds the
  token.
- **Tie** — two chests opened in the same tick cannot both hold
  the token; there is only one token chest.
- **Disconnect** — the hero freezes and the gift queue holds;
  everything resumes on reconnect.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: gift-to-chest
counts, the golden-chest coin bonus, like-to-chest rate and cap,
the removal-gift coin threshold (0 disables removal), share/follow
chests, open order (`'vote'` or `'spawn'`), hero open interval and
rapid interval, round chest cap, ambient interval, celebration
length, visible chest cap, token spawn number, leaderboard size.

## How to test

```bash
bash tests/run-all.sh 045-chest-cove
```

Or open `http://127.0.0.1:8901/games/045-chest-cove/?sim=1` and use
the simulator panel.

## Test sequence (`tests/sequences/045-chest-cove.json`)

Covers: join (no effect), a chat comment, small / medium / large
gifts (1, 3, 5 + golden chest), likes (50 → like-chest),
`OPEN Ruby` and `OPEN Zoe` votes, share, follow, a 2000-coin
removal gift (oldest non-token chest swept away), more likes, and
a final 10-second wait so the hero opens through to the token —
the harness sees `roundsCompleted` increment and the Token Finder
crowned.

## Judgment calls

- **The large gift tier has two jobs in the prompt** (add 5 chests
  + golden, and the removal variant). Default: large gifts below
  the removal threshold ADD chests; a gift at or above
  `removalCoinThreshold` (2000 coins) REMOVES the oldest chest
  instead. Set the threshold to 0 to disable removal, or lower it
  (e.g. 500) so every large gift removes.
- **Open order defaults to vote** (`openOrder: 'vote'`) with
  spawn-order fallback when no votes exist; set it to `'spawn'`
  for strict oldest-first.
- **Test defaults are faster than a real stream** so the harness
  can see a token find: hero opens every 1.2 s (real 4 s), ambient
  chest every 3 s (real 20 s), round cap 8 chests (real 30),
  celebration 8 s (real 15 s).

## Deviation from the prompt

The prompt recommends Unity/Godot for a 3D cove. This build is a
**full canvas scene** (original art, no external assets, works
fully offline): a layered island cove — smiling sun, clouds, gulls,
distant island, sailboat, animated turquoise sea with foam shoreline,
rocky cove arms, palm trees, signpost, shells and a crab — with
detailed wooden/gold chests (planks, curved lids, bands, locks,
owner avatar badges, name plates, vote hearts) that drop in with a
bounce, and a detailed explorer hero (pith helmet, backpack, strap,
magnifying glass, walk cycle, searching/excited/sad expressions) who
walks to each chest. Opening shakes the lid, then the chest bursts
open with coin glow; empty/golden/token reveals have distinct
particles and floating text, removal gifts sweep in as a wave, and
the celebration crowns the Token Finder beside the hero under the
floating Golden Token with confetti rain.
