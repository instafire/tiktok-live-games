# Viewer Town — TikTok LIVE Game

Every viewer gets a house: comments, likes, follows and gifts grow
it from a gecekondu (tin-roof shanty) through cottage, house,
apartment and tower to a landmark skyscraper, while the whole chat
fills shared city goals that fire sky parades, town decorations and
rush hours. A collaborative city-builder — no win/lose, the session
is endless.

## How to play (viewers)

- **Claim a plot** — any comment, like, follow or gift (or joining
  the room) automatically claims a plot and puts up a starter
  gecekondu with your photo on the sign and your name on it. Pin
  "TYPE ANYTHING TO CLAIM YOUR HOUSE".
- **💬 Comment** — +1 growth to your own house (1 per 2 seconds).
- **❤️ Likes** — every batch of 10 likes adds +1 growth to the
  liker's house.
- **🎁 Gifts** — small +10 growth; medium +30 plus a decoration
  (garden, flag, lights…) on your house; large +100 and an instant
  tier jump, with a construction crane and fireworks.
- **🔁 Share** — +5 growth. **➕ Follow** — your house starts one
  tier higher (Cottage instead of Gecekondu) with a gold sign;
  existing houses below Cottage are bumped up to it.
- **🎯 City goals** — every growth point anyone earns also fills
  the shared city meter. Each goal fires a city event in rotation:
  🎈 sky parade (balloons), ✨ town decorations (lights on every
  house), 🚗 rush hour (tiny cars) — then a bigger goal is set.

## House tiers

| Tier | Growth needed | Look |
|---|---|---|
| 🛖 Gecekondu | 0 | Tin-roof shanty |
| 🏡 Cottage | 10 | Small house, pitched roof |
| 🏠 House | 30 | Two-storey, owner-coloured walls |
| 🏢 Apartment | 60 | Flat-roof block, lit windows |
| 🗼 Tower | 110 | Glass tower with antenna |
| 🏙️ Landmark | 180 | Golden spire skyscraper, glowing |

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Comment | Claim plot if new, +1 growth | 2s per-viewer rate limit |
| Like (per 10) | Claim plot if new, +1 growth | Remainder carries |
| Gift small (1–99) | +10 growth | |
| Gift medium (100–499) | +30 growth + decoration 🌻 | |
| Gift large (500+) | +100 growth + tier jump 🏗️🎆 | Crane + fireworks |
| Share | +5 growth | 10s per-viewer cooldown |
| Follow | Start at Cottage 🏡, gold sign | Bumps existing shanties up |
| Join (room entry) | Plot claimed, welcome banner | "TYPE ANYTHING…" prompt |

All values are suggested defaults (not stated on the source page)
and editable in `SETTINGS` at the top of `game.js`. Tier-up banners
queue and show one at a time in arrival order, so a gift burst
never overlaps them.

## The loop

Viewers act → their house grows and pops into the next tier with a
banner → the city-goal meter climbs → at each goal a city event
fires across the whole town → a new, bigger goal is set (goals keep
doubling after the configured list, so the town never finishes).
HUD: houses vs plot cap, city-goal progress with the next event
named, events fired, tallest house, waiting-list count, top-5
tallest leaderboard and the town feed. Each plot shows the CSS
house for its tier, the owner's photo sign and name, decoration
emoji, and a tier/growth tag.

## Edge cases

- **Empty room** — four AI residents (🤖 Mayor Mia and friends)
  already live in town, and after 8s without a human event an AI
  house renovates every 5s, so the skyline and city goal keep
  moving. AI seed growth is the starting skyline and does not count
  toward the city meter; trickle growth does.
- **Spam** — per-viewer comment growth rate limit, like-batching,
  share cooldown, tier-up banner queue.
- **House cap** — 24 plots on screen; new viewers join a waiting
  list shown on screen, and their growth is **banked, never lost**,
  then applied when they move in. A plot frees when its owner is
  inactive for 10 minutes while someone is waiting (AI residents
  never lose their homes).
- **Two tier-ups in the same second** — both houses pop immediately;
  banners queue in timestamp order.
- **Disconnect** — houses, tiers, growth, waiting list and
  city-goal progress persist and restore.

## Streamer settings

Edit `SETTINGS` at the top of `game.js`: tier names/thresholds,
growth per comment/like batch/gift tier/share, medium-gift
decoration on/off and the decoration set, large-gift tier jump
on/off, follow start tier, city-goal values and event rotation,
event duration, plot cap, inactivity freeing, AI residents and
trickle.

## How to test

```bash
bash tests/run-all.sh 088-viewer-town
```

Or open `http://127.0.0.1:8901/games/088-viewer-town/?sim=1` and
use the simulator panel.

## Test sequence (`tests/sequences/088-viewer-town.json`)

Join claims Ava's plot, comments and likes grow houses, a small
gift tiers Ava up to Cottage, a medium gift puts Maya straight into
a decorated House, share and follow (Ethan starts at Cottage), then
a large gift crane-jumps Noah to a Tower and pushes the city meter
past the first goal — the 🎈 sky parade fires. More comments, likes
and a small gift tier Liam up to Cottage, so the screenshot shows
the parade over a nine-house town with a tier-up banner up.

## Judgment calls

- **Join flow / gift table / structure** are not stated on the
  source page; the prompt's suggested defaults are implemented as
  editable settings.
- **Large-gift tier jump**: +100 growth, then growth is raised to
  the next tier's threshold above wherever the +100 landed — a
  large gift always jumps at least one extra tier (unless already
  a Landmark). `largeTierJump: false` makes it a flat +100.
- **Follow** on an existing house above Cottage grants the gold
  sign (and bumps sub-Cottage houses up), so a follow always does
  something visible.
- **Waiting-list growth is banked** rather than dropped, and plots
  free on inactivity only while someone waits — the prompt's two
  options combined.
- **Test scale**: city goals 100/300/600 (real: 100/500/1000/2500,
  then doubling), event duration 8s (real: 15s), plot cap 24
  (real: 100 with a second district) so the harness genuinely
  tiers houses up and fires a city event; real values are in the
  settings comments.
- **Music**: no audio files ship (offline rule); the engine synth
  plays claim pops, tier-up fanfares and gift chimes.

## Deviation from the prompt

The prompt suggests a 3D miniature town (Unity/Godot, isometric
camera that zooms to tier-ups, photo billboards). This build is a
**CSS town-grid stand-in**: a 6×4 plot grid over grass with dashed
plot borders, six CSS-drawn house tiers (tin roof → golden spire),
owner photo signs, decoration emoji, balloon/car/light city events
animated in CSS. No external assets, fully offline.
