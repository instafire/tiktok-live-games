# Sky Rope — TikTok LIVE Game

A tightrope walk between two rooftops at dusk: keep the walker
balanced all the way across while chat sends pigeons, balls, wind and
storms to knock them into the safety net.

## How to play (viewers)

- **🎁 Gift, small tier** — **pigeon or ball** (hazard): a pigeon
  flies at the walker, or a ball is thrown — either bumps the walker
  and nudges the balance meter. By default small gifts alternate
  pigeon / ball (`SETTINGS.giftSmallHazard: 'alternate'`).
- **🎁 Gift, medium tier** — **wind** (hazard): a gust pushes the
  walker sideways for a few seconds.
- **🎁 Gift, large tier** — **storm** (hazard): rain, strong gusts
  and lightning flashes — heavy, sustained balance disruption.
  Storms have a global cooldown.
- **❤️ Likes** — steady the walker slightly (batched likes pull the
  balance meter back toward centre).
- **💬 Comments** — skyline ticker only; no balance effect.
- **Follow** — brief balance boost (pulls the balance meter toward
  centre).
- **Share / Join** — ticker only.

Every hazard carries the sender's name, and the walker wobbles
visibly toward the side the hazard hits.

## The loop

Walker steps onto the rope → streamer balances (mouse left/right or
← → keys) → chat gifts fire hazards that knock the balance → walker
crosses (win) or falls into the net (attempt lost). **3 attempts per
round**; falling costs an attempt and restarts from the near rooftop;
3 falls ends the round and a new round starts with a longer, windier
rope. Crossing takes 60–120s; the balance meter drifts and must be
kept centred — hitting either edge is a fall.

## Streamer controls

Move the mouse left/right across the canvas (or hold ← / →, or the
on-screen LEAN buttons) to correct the sway. The walker only advances
while the balance is inside the safe zone.

Edit the `SETTINGS` object at the top of `game.js`: rope length +
baseline wind per round, attempts per round, gift → hazard mappings +
tier thresholds, hazard rate limits per type, balance difficulty
(drift speed, recovery speed), like → steady strength, auto-balance
assist level, net-catch visual.

## How to test

```bash
bash tests/run-all.sh 029-sky-rope
```

Or open `http://127.0.0.1:8901/games/029-sky-rope/?sim=1`
and use the simulator panel.

## Test sequence (`tests/sequences/029-sky-rope.json`)

Covers: join, comment (ticker only), two small gifts (pigeon, then
ball — the alternation), a medium gift (wind gust), likes (steady),
a large gift (storm), a second large gift inside the storm cooldown
(blocked), follow (balance boost), share, and a final comment. The
harness asserts game state changes after the sequence (balance,
hazards fired, totals).

## Judgment calls (decided for this build)

- **3 attempts per round** (prompt's suggested default); falling
  costs an attempt and restarts from the near rooftop; 3 falls ends
  the round, next round longer/windier.
- **Small tier carries two hazards in the prompt (pigeons AND
  balls).** Both are hazards, not opposites, so the default is
  `'alternate'`: small gifts alternate pigeon, ball, pigeon, ball…
  `SETTINGS.giftSmallHazard` can be pinned to `'pigeon'` or
  `'ball'`.
- **Hazards are rate-limited per type** (pigeon/ball 3s, wind 5s,
  storm 20s global) so the walker can't be insta-dropped.
- **Empty room**: baseline wind is gentle and the walker can cross
  on streamer skill alone.
- **Disconnect**: the tick loop freezes, so the walker stays
  mid-rope and resumes on reconnect.
- **Net catch**: a fall always lands the walker in the safety net
  below (no hard-fall variant); the net is drawn under the rope.
