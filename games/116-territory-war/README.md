# 116 Territory War

The strategic sibling of Territory Plus: no rolling balls — viewers
enlist in a country and gifts launch tiered military attacks that
repaint territory and crack capital forts. Most territory when the
timer ends wins; capitals held break ties (exact tie = shared
victory). Lobby → war → results ceremony → next round, looping.

## How viewers play
- **Enlist** by commenting the country **name, flag emoji, or
  number** — all three accepted (`Brazil`, `🇧🇷`, and `1` all join
  Brazil; list: 1 🇧🇷 Brazil, 2 🇺🇸 USA, 3 🇮🇳 India, 4 🇩🇪 Germany,
  5 🇯🇵 Japan, 6 🇬🇪 Georgia). Aliases resolve variants (`america`,
  `bharat`, `deutschland`…); ambiguous names resolve to the
  configured country and the matched flag is shown on screen
  (`Georgia` → 🇬🇪). Commenting a new country switches sides. No
  match → the accepted formats + country list are re-shown.
- **Gifts trigger attacks:** small = 🪖 soldier squad (paints a
  border area), medium = tank (larger paint + 22 fort damage),
  large = 🚀 missile (big paint + 45 fort damage), 2000+ coins =
  🛰️ orbital strike (huge paint + 75). Tanks/missiles target the
  nearest enemy capital; a capital at 0 HP flips to the attacker
  with a horn + banner. Per-country attack cap (6 live) and a
  global missile cap (1 live) queue overflow FIFO — paid gifts
  never drop, missiles never overlap into noise.
- **Likes reinforce:** every 100 likes shields the liker's country
  (incoming paint radius shrinks, fort damage and repaint chance
  halved) for the shield duration; overflow banks.
- **Non-country comments** from enlisted viewers are battle cries
  (flag particles + morale point). **Follow** plants a flag
  (small frontier paint) and joins the roster; **share** launches
  one bonus squad. Unjoined followers/sharers auto-enlist the
  weakest country. **Join** prompts with the enlist formats.
- **Unjoined gifters** auto-enlist the weakest country so the
  attack always launches (`unjoinedGift: 'weakest'`; flip to
  `'prompt-hold'` to hold the gift until they enlist — held gifts
  release on enlist, never drop).
- **Streamer:** Start war (`S`), End round (`E`), Reset (`R`), bots
  toggle. One-country rooms wait in the lobby; with bots on, bot
  attacks keep the front moving in a quiet room — any viewer event
  pre-empts bots, gifts never trigger them.

## Judgment calls / defaults
- Join format (not stated): name + flag + number all accepted, per
  the prompt's suggested default; `joinFormats` can disable any.
- Attack tiers (not stated): squad/tank/missile by engine tier,
  orbital strike above `megaCoinsThreshold: 2000`. All gifts help
  the gifter's country — no sabotage job; `attackTarget:
  'weakest-enemy'` flips capital targeting from nearest to lowest HP.
- Early victory (all capitals captured) is **off by default** per
  the prompt (`earlyVictory: false`); 92% domination still ends the
  round (`dominationPct`).
- Test-shortened timers (real values in SETTINGS comments): lobby
  3.5 s (real 45 s), war 8 s (real 5 min), ceremony 6 s (real 12 s),
  final-stretch 3 s (real 60 s), shield 5 s (real 10 s). For a real
  stream set `lobbyMs: 45000, warMs: 300000, ceremonyMs: 12000,
  finalWarningMs: 60000, shieldMs: 10000, quietMs: 20000`.
- Round wins + attacker board persist 30 min across reloads
  (disconnect freeze/resume is the engine's event queue).

## Deviation
Prompt recommends Unity/Godot. This is a canvas build: the map is a
schematic ellipse-union continent grid (no GeoJSON, no external
tiles), territory is the cell grid the prompt suggests with drawn
shifting borders, units are canvas/emoji art (drawn tank, marching
squad, arcing missile), audio is engine synth only (drums, thuds,
launch beeps, fanfare), fully offline. Distinct from 115 Territory
Plus: enlistment formats, launched attacks instead of rolling
paint balls, shields, and capital-focused targeting.

## Test
`bash tests/run-all.sh 116-territory-war` — sequence enlists by
name, flag, number, and the ambiguous `Georgia`, shields with
likes, fires squad/tank/missile/orbital gifts, battle-cry, follow
flag-plant, share squad, a side-switch, and runs the war timer out
to the results ceremony.
