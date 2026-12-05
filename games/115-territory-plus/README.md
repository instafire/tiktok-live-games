# 115 Territory Plus

A paint war on a schematic world map. Viewers join a country by
commenting its **number** from the on-screen numbered list; their
glossy ball rolls the map painting cells in that country's colour,
and gifts send storm squads at enemy castles. Most map painted when
the timer ends wins; castles held break ties (exact tie = shared
victory). Lobby → war → winner ceremony → next round, looping.

## How viewers play
- **Join:** comment `1`–`6` (`1`=🇧🇷 Brazil, `2`=🇮🇳 India, `3`=🇺🇸 USA,
  `4`=🇯🇵 Japan, `5`=🇨🇦 Canada, `6`=🇦🇺 Australia; `#2` / `team 2`
  also parse). Your named ball spawns in that colour. Commenting a
  different number switches country (ball recolours). An invalid
  number is ignored and the numbered list flashes with a re-prompt.
  Non-number comments are chat only.
- **Gifts storm castles:** small = 1 storm ball, medium = 3,
  large = 6, 2000+ coins = 10-ball mega squad. Squads roll at the
  nearest enemy castle (setting: `stormTarget`), damage it on
  impact, and a castle at 0 HP flips to the attacker's country with
  a paint burst + horn. Ball caps (14/country, 60 total) queue
  overflow FIFO — paid gifts never drop.
- **Likes paint:** every 50 likes from a joined viewer splats a
  paint patch for their country (overflow banks; unjoined likers
  are prompted to pick a number).
- **Follow** spawns a 🚩 flag ball; **share** sends one bonus ball.
  Unjoined followers/sharers auto-join the weakest country.
  **Join** (room entry) prompts with the number list.
- **Unjoined gifters** auto-join the weakest country so the gift
  always lands (`unjoinedGift: 'weakest'`; flip to `'prompt-hold'`
  to hold the gift until they comment a number — held gifts release
  on join, never drop).
- **Streamer:** Start war (`S`), End round (`E`), Reset (`R`), bots
  toggle. One-country rooms wait in the lobby; with bots on, bot
  balls fill the lobby and keep the map moving in a quiet room —
  any viewer event pre-empts bots, gifts never trigger them.

## Judgment calls / defaults
- Win metric (not stated): painted-area % wins, castles held is the
  tiebreaker; `winMetric: 'castles'` swaps them.
- Gift mapping (not stated): all gifts help the gifter's country —
  there is no sabotage job. `stormTarget: 'weakest-enemy'` flips
  squad targeting from nearest to lowest-HP castle.
- Mega squad above a coin threshold (`megaCoinsThreshold: 2000`),
  same pattern as other games' top tier.
- Test-shortened timers (real values in SETTINGS comments): lobby
  3.5 s (real 45 s), war 8 s (real 5 min), ceremony 6 s (real 12 s),
  final-stretch warning 3 s (real 60 s), ball speed raised. For a
  real stream set `lobbyMs: 45000, warMs: 300000, ceremonyMs: 12000,
  finalWarningMs: 60000, ballSpeed: 90, quietMs: 20000`.
- Round wins + painter board persist 30 min across reloads
  (disconnect freeze/resume is the engine's event queue).

## Deviation
Prompt recommends Unity/Godot. This is a canvas build: the map is a
schematic ellipse-union continent grid (no GeoJSON, no external
tiles), territory is the cell grid the prompt suggests, balls and
castles are canvas/emoji art, audio is engine synth only (pop,
thud, cha-ching, fanfare, war-drum thuds — no anthem files),
fully offline.

## Test
`bash tests/run-all.sh 115-territory-plus` — sequence joins by
number (incl. an invalid `9` and a switch), fires small/medium/
large/2500-coin gifts, like-patches, follow/share balls, and runs
the war timer out to the winner ceremony.
