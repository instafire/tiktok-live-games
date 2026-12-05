# Diamond Cave — TikTok LIVE Game

A first-person diamond vacuum game: stand in an underground mine before a
mountain of cut diamonds and vacuum them into a glass canister until the
counter hits zero. Chat helps with drones, buckets and tornadoes — or
sabotages with crystal showers, avalanches and power cuts.

## How to play (viewers)

- **💬 Comment** — drops a named diamond into the pile with your name and
  photo (1 per viewer per 30s). "Comment to drop YOUR diamond!"
- **❤️ Like** — vacuum suction: each like = +1 suction for 0.5s.
- **🎁 Gift, small tier (1–99 coins)** — alternates: **helper drone**
  (vacuums on its own for 20s) / **crystal shower** (adds 2,000 diamonds
  back). 1st small gift = drone, 2nd = shower, 3rd = drone, …
- **🎁 Gift, medium tier (100–499)** — alternates: **giant bucket**
  (scoops 5,000 diamonds at once) / **power cut** (lights and vacuum dead
  for 8s; drones and tornado pause and resume after).
- **🎁 Gift, large tier (500+)** — alternates: **diamond tornado**
  (huge vacuum for 15s) / **avalanche** (adds 20,000 diamonds back).
- **Follow** — gem sparkle burst. **Share** — 25 diamonds vacuumed
  instantly. **Join** — welcome only.

## Win / mountains

Objective: vacuum the mountain (100,000 diamonds) down to 0 — that is the
win. No lose condition; sabotage only adds diamonds back. At 0 a win screen
shows top helpers and saboteurs, then a new, larger mountain spawns (1.5x
the last, capped at 1,000,000). An avalanche or shower at the starting
total caps the pile at the mountain's starting size — it can never grow
past the mountain it started as.

## Shop

Banked diamonds (everything vacuumed goes into the bank) buy the next
vacuum or upgrade in the ladder — click the highlighted shop item on the
page to buy it. Six vacuums: Hand Scoop (2/s, start) → Shop Vac (10/s,
💎500) → Turbo Vac (25/s, 💎2,000) → Industrial Vac (60/s, 💎8,000) →
Plasma Vac (150/s, 💎25,000) → Quantum Vac (400/s, 💎80,000). Six
upgrades, each multiplying suction: Wider Hose (x1.25, 💎300) → Diamond
Polish (x1.25, 💎1,200) → Suction Boost (x1.5, 💎5,000) → Heat Lamp
(x1.5, 💎15,000) → Magnet Coil (x2, 💎40,000) → Infinity Core (x2,
💎120,000). Auto-buy is **OFF** by default — toggle it with the Auto-buy
button; when on, banked diamonds are spent automatically on the next
vacuum/upgrade as soon as it is affordable. A purchase with insufficient
diamonds is greyed out, no error.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: starting mountain size,
like → suction value, gift-tier mapping, power-cut duration, shop ladder
(six vacuums, six upgrades, prices), auto-buy toggle, mute
(`TikLive.audio.setMuted(true)` from the `?sim=1` panel).

## How to test

```bash
bash tests/run-all.sh 015-diamond-cave
```

Or open `http://127.0.0.1:8901/games/015-diamond-cave/?sim=1` and use the
simulator panel.

**Win path:** `?diamonds=N` overrides the starting mountain size at boot.
Verify manually: open `.../games/015-diamond-cave/?diamonds=60&sim=1`, run
the demo sequence — the bucket (−5,000) alone clears the mountain, the win
screen shows, and a new 90-diamond mountain spawns after 10s.

## Test sequence (`tests/sequences/015-diamond-cave.json`)

Covers: join, named-diamond comment, likes (suction), a small gift (helper
drone), a medium gift (giant bucket), a large gift (diamond tornado), a
second small gift (crystal shower — the alternation's sabotage side), a
second medium gift (power cut), a second large gift (avalanche), follow
(sparkle burst), share (bonus vacuum). The harness asserts game state
changes after the sequence.

## Notes / deviations

- The prompt assigns three help mechanics (drone, bucket, tornado) and
  three sabotage mechanics (crystal shower, avalanche, power cut) across
  three gift tiers, so each tier carries both a help job and a sabotage
  job. Each tier alternates deterministically, 1st = help, 2nd = sabotage,
  3rd = help, … — documented here and in `game.js`, following the batch-1
  pattern from 007-gold-magnet. Both jobs of every tier fire in the test
  sequence.
- Power cut during a tornado or while drones are working: their timers are
  extended by the cut duration, so they pause and resume when power
  returns.
- Empty room: slow base auto-vacuum (2/s) so the counter still falls.
  Counter, banked diamonds and shop level persist 5 minutes across reloads.
- All settings are editable in the `SETTINGS` object at the top of `game.js`.
