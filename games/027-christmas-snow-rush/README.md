# Christmas Snow Rush — TikTok LIVE Game

First-person Christmas snow-vacuum tycoon: start with a small hand
vacuum, suck up snow, brew it into hot cocoa in the kettle, and grow
into giant vacuum trucks across six parts of town. Tycoon progression,
not a single match — no lose condition, tension comes from chat making
it harder.

## How to play (viewers)

- **🎁 Gift (1–99 coins, small)** — elves: they shovel alongside the
  player for 20s (+2 snow/sec each, max 3 on screen), with the
  sender's name tag.
- **🎁 Gift (100–499 coins, medium)** — hazard: snowfall burst (+25
  snow back), snowdrift pile (+15 snow back), or frozen vacuum
  (clearing pauses 5s), cycling in that order. Rate-limited per type
  (30s) plus a 15s global gap between any two hazards.
- **🎁 Gift (500+ coins, large)** — reindeer sleigh: sweeps a 40-snow
  patch at once, with the sender's name on the fly-by.
- **❤️ Likes** — suction boost, batched: every 50 likes = x2 clear
  rate for 5s.
- **💬 Comment** — town ticker only (your words scroll across the
  ticker).
- **➕ Follow** — one-off +25 cocoa bonus.
- **Share / Join** — shout-outs only.

## The loop

Vacuum/shovel snow → snow brews into hot cocoa (currency) → cocoa buys
better tools (Hand Vacuum → Snow Blower → Plow Truck → Vacuum Truck →
Giant Vacuum Truck) → bigger tools clear faster → clear a town part's
snow target to unlock the next of six → chat gifts help (sleighs,
elves) or hinder (hazards) → clear all six = campaign win, then
optionally restart with harder snowfall (targets x1.5).

## Town parts

1. Town Square (100 snow) · 2. Candy Cane Lane (150) · 3. Reindeer Row
   (200) · 4. Gingerbread Street (250) · 5. Frosty Park (300) ·
   6. Santa's Workshop (400). Tools persist across parts within a
   session. Each part takes roughly 5–10 minutes at early tool levels.

## Streamer controls

VACUUM BURST button (+5 snow) and BUY TOOL UPGRADE (costs cocoa).
Edit the `SETTINGS` object at the top of `game.js`: snow target per
town part, cocoa earnings rate + tool costs, tool list + unlock order,
gift→sleigh/elf/hazard mappings + tier thresholds, hazard rate limits,
snowfall baseline, campaign restart behaviour, music + vacuum volume.

## Audio

Vacuum hum deepening with bigger tools, kettle bubbling + ding when a
part is cleared, sleigh bells, elf chatter implied by the helper
animation, fanfare per town part cleared.

## Edge cases

- Hazards rate-limited per type (30s) and globally (15s); a frozen
  vacuum only pauses clearing for 5s and can never freeze progress
  permanently — the auto-elf keeps a slow baseline going.
- Sleighs/elves capped (max 3 elves on screen; a sleigh clears at most
  the snow remaining in the part).
- Empty room: snow is still clearable by the streamer alone (VACUUM
  BURST + continuous vacuum), and a slow elf auto-helper
  (`SETTINGS.autoElfRate`, 0.5 snow/sec) means progress never fully
  stalls.
- Disconnect: snow progress, cocoa, tool level and town part persist
  across a short reconnect (saved to local storage for up to 10
  minutes); the vacuum pauses while disconnected.

## How to test

```bash
bash tests/run-all.sh 027-christmas-snow-rush
```

Or open `http://127.0.0.1:8901/games/027-christmas-snow-rush/?sim=1`
and use the simulator panel.

## Test sequence (`tests/sequences/027-christmas-snow-rush.json`)

Covers: join, comments (town ticker), likes (suction boost), a small
gift (elves), a medium gift (hazard applied), a large gift (sleigh
clears a visible patch), a second medium gift inside the hazard
cooldown (blocked — rate limit respected), follow (+25 cocoa), and a
share.

## Judgment calls (decided for this build)

- **The small/medium tier conflict, resolved:** the prompt suggested
  small tier for BOTH elves (help) and a hazard, and medium tier for
  BOTH the sleigh (help) and a hazard — one tier can't do opposite
  jobs at once. Default mapping: **small = elves (help), medium =
  hazard, large = sleigh (help)**. The sleigh moves from medium to
  large (a bigger gift for a bigger effect, which fits), and the
  hazard takes medium. To flip: set `SETTINGS.smallTierRole` to
  `'hazard'` (small gifts become hazards, medium stays hazard) or
  change `SETTINGS.hazardTier` / `SETTINGS.sleighTier` to re-map the
  tiers — all three are editable settings at the top of `game.js`.
- Each of the six town parts is a level with a snow target; clearing
  all six is the campaign win. No lose condition; the optional session
  timer from the prompt is not enabled — default is endless tycoon
  with chat as the difficulty.
