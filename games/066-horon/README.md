# Horon — TikTok LIVE Game

A continuous folk-dance celebration: horon, halay, Azerbaijani
village wedding, Romanian, Bulgarian and Greek circle dances,
Arab dabke and a wedding-hall finale rotate in one circle.
Viewers join the dance floor as dancers with name + photo badges,
likes raise the tempo and party energy, gifts bring flower
crowns, gold rain and wedding roles, and at full energy a
ceremony moment plays before the next dance begins. No win or
loss — energy is the score.

## How to play (viewers)

- **💬 Comment `me`** — join the dance floor (suggested default;
  the source page gives no exact keyword). `joinOnAnyComment`
  switches to any-comment joining. One dancer per viewer; repeat
  `me` while dancing gets an acknowledgement.
- **➕ Follow** — join the dance floor.
- **🔁 Share** — join the dance floor and add party energy.
- **❤️ Likes** — batched; each batch raises the music tempo
  (capped) and adds party energy.
- **🎁 Gifts** — crowns, gold and wedding roles (table below).
  A gifter not yet dancing joins the circle first.
- **Join** — welcome flash; no dance effect.

## Input → action table

Gift mapping is not stated on the source page beyond "gifts and
likes speed up the music, and gifts bring wedding roles, gold,
xonça trays, wedding bread and flower crowns" — suggested
defaults, editable in settings.

| Input | Effect |
|---|---|
| Comment `me` | Join the circle as a dancer (+2 energy) |
| Follow | Join the circle (+2 energy) |
| Share | Join + energy (+8) |
| Like | Batched: tempo up (cap 150 BPM) + energy up |
| Gift small (1–99) | 🌸 flower crown + spotlight moment (+8 energy) |
| Gift medium (100–499) | 🪙 gold coin rain over your dancer (+18 energy) |
| Gift large (500+) | 👑 wedding role (lead dancer / guest of honour), name announced, ceremony moment (+30 energy) |
| Join | Welcome flash (cosmetic) |

## The celebration loop

A dance style plays (rotation through the eight traditions) →
dancers join and the circle forms around the musicians → energy
builds with joins, likes, shares and gifts, and decays slowly
when the room is quiet → at the energy milestone (100%) a
ceremony moment plays: 🧺 xonça tray presentation, 🍞 wedding
bread shared, 🪙 gold rain, 👑 crowns (each toggleable) → energy
resets to baseline and the next dance style begins, with its own
costume colours, scene gradient, instruments and rhythm. A
large-gift wedding-role ceremony also closes the segment and
rotates the dance; if the gift itself hits the milestone, the
role and milestone ceremonies merge into one announcement.
Optional timed rotation: `danceSegmentMs` (suggested 2–4 min).

Each style is visually distinct — Horon (teal/gold, kemençe),
Halay (red/gold, davul-zurna), Azerbaijani Wedding (pink/gold,
tar + xonça), Romanian Circle (white/red, violin-accordion),
Bulgarian Horo (green/red, gaida), Greek Syrtos (blue/white,
bouzouki), Arab Dabke (purple/gold, oud-darbuka), Wedding Hall
(gold/ivory, piano-strings). Dancers bob on the beat; the bob
rate follows the live tempo.

## Edge cases

- **Spam** — one dancer per viewer; likes batched into tempo
  steps; tempo capped so the dance stays readable; gift effects
  queued in arrival order.
- **Dancer cap** — 40 (suggested); beyond it the oldest dancers
  step out to watch and cheer (named under the musicians) and can
  rejoin with `me`.
- **Empty room** — a bot troupe keeps the circle full, stepping
  aside as real dancers arrive.
- **Disconnect** — energy/ceremony timers freeze; dancers, dance
  style, energy and contributors persist and restore on reload.
- **Cultural sensitivity** — traditions are presented by name
  with their instruments and festive colours, no parody costumes;
  any style can be removed from the `DANCES` rotation.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: join keyword / any-
comment mode, dancer cap, bot troupe size, energy start/baseline/
milestone/decay and every gain, tempo base/cap and like ratios,
ceremony length, dance segment length, wedding-role label,
ceremony moment toggles, music on/off, contributor points. The
dance rotation itself is the `DANCES` list.

## How to test

```bash
bash tests/run-all.sh 066-horon
```

Or open `http://127.0.0.1:8901/games/066-horon/?sim=1`.

## Test sequence (`tests/sequences/066-horon.json`)

Join flash, `me` joins, follow and share joins, like batches
raising tempo + energy, small gift (flower crown spotlight),
medium gift (gold rain), a large gift whose energy hits the
100% milestone (merged wedding-role + milestone ceremony with
xonça/bread/gold/crowns), more joins during and after the
ceremony, and a final crown. The screenshot shows the next dance
(Halay) already turning after the ceremony.

## Judgment calls

- **Join keyword** `me` is the suggested safer default, with the
  any-comment alternative as a setting.
- **Test-friendly scale**: energy gains are sized so the sequence
  genuinely reaches the 100% milestone and the ceremony rotates
  to the next dance inside the harness window; ceremony length
  3.4s (real ~8s). Gains/decay are all settings.
- **Wedding role label** defaults to "👑 Wedding Lead" (lead
  dancer / guest of honour) rather than assigning bride/groom;
  rename in settings.
- **Music**: original synth folk-ish rhythm only — drum thump
  plus a modal melody per style, tempo following the party. No
  external, licensed or ripped tracks; a streamer track can play
  under the OBS source with `musicOn: false`.

## Deviation from the prompt

The prompt calls for realistic 3D dancers and a wedding hall
(Unity/Godot). This build is a **canvas 2D stand-in**: detailed
folk-costume dancer characters (faces, hair/headwear, embroidered
vests, skirts/aprons or trousers, chest photo/initial badges)
stepping on the live tempo in a turning circle around three
musicians, in a layered village square (string lights, houses,
plaza carpet, lanterns, crowd silhouettes) with per-style scenery
palettes, gold-rain/petal particles and a ceremony card — all
original canvas art, no external assets, works fully offline.
