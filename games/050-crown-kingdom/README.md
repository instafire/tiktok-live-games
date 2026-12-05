# Crown Kingdom — TikTok LIVE Game

A medieval village the whole chat builds together: every viewer
moves in as a peasant with a small house, earns rank points, rises
from Peasant to Royal Court, and the top two are crowned King and
Queen at the end of each reign.

## How to play (viewers)

- **Any comment** — moves you into the village as a Peasant with
  your name, photo and a small house/plot, and earns +1 rank point
  per comment (5s per-viewer cooldown). Set `joinWords` (e.g.
  `['JOIN', 'ME']`) to require a keyword instead.
- **❤️ Likes** — every 10 likes = +1 rank point (tracked per
  viewer; likes only count once you are a villager).
- **🎁 Gifts** — 1 coin ≈ 1 rank point, and each gift adds a
  building piece to the village (small = fence post, medium =
  market stall, large = tower wing). Gift points also grow the
  village.
- **🔁 Share** — +10 rank points and a house upgrade (🏠 → 🏡 →
  🏘️ → 🏰).
- **➕ Follow** — a new follower moves in with a head start of
  +20 rank points; an existing villager gets +20 points.
- **Join** — arrives at the village gates (cosmetic).

## Rank ladder

Peasant (0) → Villager (50) → Guard (150) → Knight (300) →
Noble (600) → Royal Court (1000). All thresholds are settings.
Ranks never fall; inactivity decay exists as a setting and is off
by default.

## The loop

Points accumulate all stream → the village grows through stages
as total contribution passes milestones (Hamlet 0 → Village 500 →
Town 2000 → Kingdom 5000) → every reign a crowning ceremony names
the top two by rank points as King and Queen; they sit on the
thrones for a 60-second celebration, then the next reign begins.
Villagers keep their ranks between reigns.

## Edge cases

- **Ties for a throne** — whoever reached the score first takes
  it (tracked by each villager's last point-gain time); the other
  takes the remaining throne or waits for the next crowning.
- **No crowning until ≥2 villagers** — if the timer fires with
  fewer than two real villagers, it retries in 5s.
- **Empty room** — three AI villagers (Bramble, Wren, Tomas)
  keep the square alive. AI villagers never rank, never appear
  on the leaderboard, and never take a throne.
- **Disconnect** — the crowning timer freezes; ranks are saved
  every 30s (and on every event) and restored on reconnect or
  restart.
- **Comment spam** — point-earning comments are limited to one
  per viewer per 5s; extra comments still join/chat but earn no
  points.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: join words,
points per input, comment cooldown, rank thresholds, crowning
interval and celebration length, village growth milestones,
inactivity decay on/off, villager cap, save interval, AI
villagers.

## How to test

```bash
bash tests/run-all.sh 050-crown-kingdom
```

Or open `http://127.0.0.1:8901/games/050-crown-kingdom/?sim=1` and use
the simulator panel.

## Test sequence (`tests/sequences/050-crown-kingdom.json`)

Covers: join, comments creating villagers (+1 pt each), likes
(+1 pt per 10), small / medium / large gifts (points + building
pieces), share (+10 pts + house upgrade), follow (new villager at
+20 pts), more comments and likes. The short test crowning
interval (12s) fires inside the harness window, so the sequence
also proves a crowning names a King and Queen from the top two by
points.

## Judgment calls

- **Crowning interval is 12s in the test default**
  (`crowningIntervalMs: 12000`) so the harness sees a crowning;
  the real stream value is 10 min — set `crowningIntervalMs:
  600000`. Celebration is 8s (real 60s).
- **Join is any comment by default** (`joinWords: []`), the
  prompt's suggested default; set `joinWords: ['JOIN', 'ME']` to
  require a keyword.
- **Gift → building:** the prompt says a gift "adds a building
  piece to the village" without sizing it. Every gift adds one
  building piece; the piece's flavour (fence post / market stall /
  tower wing) scales with the gift tier.
- **Village growth** counts total contribution (all rank points
  ever earned, including gift coins), so gifts grow the village
  exactly as the prompt describes.
- **Follow for an existing villager** adds +20 points rather than
  resetting anything — the "head start" only applies at move-in.

## Deviation from the prompt

The prompt recommends Unity/Godot for a 3D village. This build is
**original canvas art**: a castle with towers, flags and banners,
two ornate thrones with crowned King/Queen, and a cobbled market
square of detailed villagers whose outfit/accessory shows their
rank (straw hat → guard shield → knight armour → noble cape →
royal crown) beside a house plot that grows with share upgrades.
Gift building pieces appear as fence posts, market stalls and a
growing tower wing — no external assets, works fully offline.
Viewer photos, when present, draw as the villager's face.
