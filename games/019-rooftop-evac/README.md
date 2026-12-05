# Rooftop Evac — TikTok LIVE Game

A cartoon zombie escape: the rescuer climbs burning towers floor by floor
to the rescue helicopter on the roof, while the chat votes upgrades and
sends help — or zombies. Five buildings per campaign (default); completing
all five is a campaign win.

## How to play (viewers)

- **💬 Comment `1`, `2` or `3`** — votes for one of three upgrade cards
  during a vote round (15s window, offered at floors 4 and 8 of each
  building, plus an opening round shortly after the game starts). One vote
  per viewer per round; ties go to the earliest-voted card; no votes at all
  = card 1 by default. The winning upgrade applies immediately.
- **🎁 Gift — one tier, two opposite jobs (alternates).** Each tier
  alternates between helping and sending a zombie, so both mechanics fire
  over time instead of one tier being permanently "good" or "bad"
  (same pattern as 007-gold-magnet's medium tier):
  - **Small gift:** 1st/3rd/5th… = 🩹 health pack (+25 HP); 2nd/4th… =
    zombie, types 1–5 (Shambler, Crawler, Groaner, Biter, Stumbler).
  - **Medium gift:** 1st/3rd/5th… = 🛡️ barricade (blocks 3 zombie hits);
    2nd/4th… = zombie, types 6–10 (Runner, Spitter, Brute, Screamer,
    Lurker).
  - **Large gift:** always a zombie, types 11–15 — the tough ones
    (Tank, Hunter, Pyro Zombie, Alpha, Nightmare).
  - Named zombies carry the sender's name above their head.
- **❤️ Like** — small climb-speed boost, batched (per 50 likes, 3s).
- **Follow** — one-off +15 HP for the rescuer. **Share** — small climb
  boost. **Join** — welcome only; voting and gifting are the ways in
  (no separate join keyword, per the prompt).

## The run

The rescuer auto-climbs (8s per floor by default) and auto-attacks the
nearest zombie in range. Zombies shamble in from the right and hit the
rescuer when they reach him; fire damage ticks every 5s. **Health 0 =
run ends and the current building restarts** (floor 1, health restored) —
not the whole campaign. Reaching the roof = helicopter escape and the next
building; clearing all 5 buildings = campaign win.

## Zombie gifts and the spawn cap

Zombie gifts queue spawns at 2 per second (setting), so a gift flood
can't insta-swamp the rescuer. In an empty room, wild zombies still spawn
at a slow baseline rate (one every 20s, types 1–5) so the game plays.

## The 216-card upgrade pool (procedurally assembled)

The prompt states a pool of 216 upgrade cards but does not list them. The
pool is **procedurally assembled from six families** — health, damage,
speed, armour, ammo, special — each with 6 base cards × 6 levels
(6 × 6 × 6 = 216 distinct named cards, e.g. "First Aid Kit III",
"Chainsaw VI"). Edit the `UPGRADE_FAMILIES` table in `game.js` to change
the pool; the size stays 216 by construction. `getState()` reports
`upgradePoolSize: 216`.

## The 15 zombie kinds

A setting in `game.js` (`zombieTypes`): name + look + speed + health for
each of the 15 kinds, grouped small 1–5 / medium 6–10 / large 11–15.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: buildings per campaign,
floors per building, rescuer health/damage, zombie damage, fire damage,
spawn cap and baseline rate, vote window and vote floors, health-pack and
follow amounts, roof/death timings, `autoStartNextBuilding`. Disconnect
pauses the run; health and floor are intact on reconnect.

## How to test

```bash
bash tests/run-all.sh 019-rooftop-evac
```

Or open `http://127.0.0.1:8901/games/019-rooftop-evac/?sim=1` and use the
simulator panel.

**Win path:** `?floors=N&buildings=M` overrides floors/buildings at boot.
Verify manually: open `.../games/019-rooftop-evac/?floors=2&buildings=1&sim=1`,
run the demo sequence, and watch the rescuer reach the roof, the helicopter
escape, and the campaign-win screen.

## Test sequence (`tests/sequences/019-rooftop-evac.json`)

Covers: join, votes `1`/`2`/`2` (vote round open at boot; 2 wins),
likes (climb boost), two small gifts (health pack, then a type 1–5 zombie),
two medium gifts (barricade, then a type 6–10 zombie), a large gift
(type 11–15 zombie), a non-vote comment, share, and follow (health boost).
