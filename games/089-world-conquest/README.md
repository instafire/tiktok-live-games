# World Conquest — TikTok LIVE Game

Turn the LIVE into a world war: viewers land armies on a 30-territory
map under their country's banner with their photo on the capital
token, every gift becomes soldiers (plus tanks and planes), comments
march, and adjacent armies settle territory with best-of-3 dice
battles. Hold every territory — or the most when the session timer
ends — and you're crowned world ruler before a fresh map loads.

## How to play (viewers)

- **💬 Comment your country** (e.g. `CANADA`, `Brazil`, `Japan` — a
  built-in list of ~60 common countries, case-insensitive, works
  inside a sentence) — your army lands on a neutral territory under
  that flag. Pin "TYPE YOUR COUNTRY TO CONQUER".
- **💬 Comment `ME`** — land as an independent army 🏴 instead.
- **💬 Any comment** (once landed) — your army marches on the weakest
  neighbouring enemy/neutral territory and fights a dice battle
  (rate-limited per viewer; one battle per army per cooldown).
- **❤️ Likes** — every batch of 10 likes recruits +1 soldier for the
  liker's army.
- **🎁 Gifts are reinforcements** — small = +10 soldiers; medium =
  +25 soldiers and a tank 🛡️; large = +60 soldiers, a plane ✈️, and
  an immediate dice battle against a neighbour (bypasses the battle
  cooldown). Tanks/planes add to your dice strength bonus.
- **🔁 Share** — +5 soldiers rally to your army.
- **➕ Follow** — land immediately with a starting army of 20
  soldiers (existing armies get +20).
- **Join** — prompt to type a country.

Dice battles: each side rolls 3 dice, higher total wins; army
strength (soldiers/tanks/planes) adds a capped bonus shown on the
dice card. A tie re-rolls once, then the defender holds. The loser
loses soldiers; the winner takes the territory. Losing your last
territory exiles your army — your next comment re-lands it.

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Comment country name | Land army under that flag, 10 soldiers | ~60-country built-in list |
| Comment `ME` | Land independent army 🏴 | 10 soldiers |
| Comment (landed) | 🥾 March + dice battle vs weakest neighbour | Per-viewer rate limit; per-army battle cooldown |
| Like (per 10) | +1 soldier to liker's army | Batched per liker |
| Gift small (1–99) | +10 soldiers | |
| Gift medium (100–499) | +25 soldiers + 🛡️ tank | Tank adds dice bonus |
| Gift large (500+) | +60 soldiers + ✈️ plane + immediate battle | Bypasses battle cooldown |
| Share | +5 soldiers | 10s per-viewer cooldown |
| Follow | Land with 20 soldiers | Existing army: +20 |
| Join (room entry) | — | "TYPE YOUR COUNTRY" prompt |

All values are suggested defaults (not stated on the source page)
and editable in `SETTINGS` at the top of `game.js`.

## The round loop

War phase: armies land on neutral territories, march, and battle;
the map recolours as owners change, capitals show the owner's photo,
and the ruler-progress bar tracks the leader's share of the map.
The last stretch is the **final war** — battle cooldowns and dice
animations halve so borders move twice as fast. The session ends
when one army holds **all 30 territories** (instant conquest win)
or the timer expires and the largest holder (ties: more soldiers,
then earlier landing) is crowned **world ruler** with a full-screen
photo celebration and top-3 standings. Then a new map loads with a
shuffled territory layout and every army re-lands fresh.

HUD: phase banner (WAR / FINAL WAR / RULER), session timer, map
number, army count, last ruler, ruler-progress bar, territories-held
leaderboard (with soldier/tank/plane counts) and the war feed. The
last battle result is pinned above the columns.

## Edge cases

- **Spam** — march rate limit per viewer, battle cooldown per army,
  battles queued so dice cards play one at a time, like-batching.
- **Empty room** — four AI armies (🤖) land under mythical banners
  and skirmish on a timer so the map keeps changing; a human typing
  a country mid-war lands straight in alongside them.
- **One dominant army** — rebellion mechanic: an army holding at
  most half the leader's territories gets +2 on its dice when
  attacking the leader (`rebellionEnabled`).
- **Tie** — equal dice totals re-roll once; a second tie means the
  defender holds, shown on the dice card and result line.
- **Exile** — losing your last territory exiles the army; the next
  comment (or gift) re-lands it on neutral or weakest-held land.
- **Map fully owned, new viewer lands** — they invade the
  weakest-garrison territory.
- **Disconnect** — session timers freeze; map number, ruler history
  and win counts persist and restore.
- **Gift/share from an unlanded viewer** — they land as an
  independent army first, then the reinforcements apply. A paid
  gift always does something.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: map size, army cap,
starting/follow/share soldier counts, likes per soldier, gift
soldier table, tank/plane toggles, dice per side, attacker
advantage, strength-bonus cap, rebellion on/off and bonus, march
and battle cooldowns, session length and final-war length, bot
armies, ruler prize text.

## How to test

```bash
bash tests/run-all.sh 089-world-conquest
```

Or open `http://127.0.0.1:8901/games/089-world-conquest/?sim=1` and
use the simulator panel.

## Test sequence (`tests/sequences/089-world-conquest.json`)

Join prompt, landings by country name (Canada, Brazil, Japan) and by
`ME`, a comment march into a dice battle, likes recruiting soldiers,
small-gift reinforcements, medium-gift tank, large-gift plane with
its immediate battle, another march, share rally, a follow landing
with 20 soldiers, that army marching, a small gift, and a final
charge. The test-shortened session timer then crowns the largest
holder, so the screenshot shows the world-ruler celebration.

## Judgment calls

- **Join flow / gift table / structure** are not stated on the
  source page; the prompt's suggested defaults are implemented as
  editable settings. Landing army size (10) is a picked default;
  the follow landing (20) is from the prompt.
- **Country matching** uses a built-in list of ~60 common countries
  (plus multi-word names like "south korea"), matched as a phrase
  inside the comment, longest match wins. Flag-emoji comments are
  not parsed — typing the name is the documented flow.
- **March targeting** picks the weakest neighbouring territory so
  chat marches visibly take land; battles only ever happen between
  adjacent territories (the neighbour graph is orthogonal grid
  adjacency).
- **Dice strength bonus** (soldiers/tanks/planes, capped) is an
  addition so gift-built armies actually fight harder; it is shown
  on the dice card and can be zeroed via `strengthBonusCap: 0`.
- **Rebellion** was picked over "timer ends it" for the dominant-
  army edge case; both are present and the rebellion is switchable.
- **Test scale**: session 12s (real: 30 min), final war 4s (real:
  2 min), march cooldown 1.2s (real: 2s), battle cooldown 1.8s
  (real: 5s) so the harness genuinely sees battles, territory
  changes and a crowned ruler; real values are in the settings
  comments.
- **Music**: no audio files ship (offline rule); the engine synth
  plays dice rattles, victory fanfares and defeat stings.

## Deviation from the prompt

The prompt suggests a stylised 3D (or 2D top-down) world map in
Unity/Godot with a camera that zooms to each battle. This build is a **canvas stand-in** in the same spirit: a 6×5 territory map
with a neighbour graph, each territory drawn as a terrain landmass
(forest, coast, desert, snow, lava, rock) tinted in its owner's colour,
a detailed general (face, helmet plume, sash, medals, waving banner,
photo medallion) on each capital, soldier squads and planted flags on
held land, watchtowers on neutral land, drawn tanks and circling
planes for gift units, battle explosions, and tumbling dice over a
full-width battle card — no external assets, fully offline. Territories
are named regions rather than real country shapes, since viewers pick
their own country banner independently of where they land.
