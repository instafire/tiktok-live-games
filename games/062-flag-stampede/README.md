# Flag Stampede — TikTok LIVE Game

A country animal race: each nation's team backs one cartoon animal
sprinter on a shared dirt track, and viewer likes, gifts, follows
and shares make their country's animal run faster toward the finish
line. The first animal across the line wins; everyone else is
ranked by distance on the podium. A race timer caps the race —
furthest-travelled animal wins at expiry. After the podium screen
the next race auto-starts.

## How to play (viewers)

- **💬 Comment your country** — name (`Mexico`), flag emoji (`🇯🇵`)
  or ISO code (`FR`), case-insensitive. First comment assigns you
  to that country's team for the race; switching is locked by
  default (`allowTeamSwitch`). Your name + photo appear in your
  country's supporter list and on its animal's nameplate.
  On-screen instruction: "Comment your country to join the race".
- **❤️ Likes** — each step of 10 likes moves your animal 1m
  (batched per viewer).
- **📣 Any other comment** — a cheer: feeds the shared hype meter;
  at the milestone (10) every animal gets a +2m speed pulse.
- **🎁 Gifts** — sprint / dash / stampede surge (table below). A
  gifter with no team joins the smallest country.
- **➕ Follow / 🔁 Share** — one free dash each for your country.
- **Join** — a join flash greets you; no race effect.

## Input → action table

The source page publishes no gift→action mapping; these are the
prompt's suggested defaults, all editable in `SETTINGS`. Distances
are metres on a 100m test track (real stream: 1000m, dashes ×10).

| Input | Effect |
|---|---|
| Comment country name / flag / ISO | Join that team (once per race, locked) |
| Comment (other) | Cheer: +1 hype (2s cooldown); milestone = all animals +2m |
| Like | +1m per 10 likes, batched per viewer |
| Gift small (1–99) | Sprint burst +6m |
| Gift medium (100–499) | Bigger dash +14m with dust cloud |
| Gift large (500+) | Stampede surge +30m at surge speed with trail |
| Follow | Free dash +6m |
| Share | Free dash +6m (10s cooldown) |
| Join (room entry) | Join flash only |

Dashes queue per animal — one surge runs at a time
(`maxSurgesAtOnce`), extras wait visibly in the standings so
movement stays readable. Dashes banked during the lobby release
when the race starts.

## The race loop

Lobby (countries and animals assemble, idle-bobbing at the start
line) → race (animals advance in supporter-driven bursts; progress
strip at the top shows every flag, lanes show distance-to-finish,
leaderboard ranks countries by distance) → first finish or timer
expiry → podium (winner, runner-up, third, top-3 supporters,
race-win tally) → countdown to the next race. If fewer than two
real countries joined, bot animals fill the field to three and
dash on their own so an empty room still races. A photo-finish
(two animals crossing in the same tick) goes to the greater total
gift value that race.

## Edge cases

- **Spam** — one team join per viewer per race, duplicate country
  comments ignored for 5s, cheers on a 2s cooldown, likes batched,
  gift effects queued, surges capped per animal.
- **Empty room** — bot animals (Canada 🦫, Australia 🦘,
  Germany 🐗…) race a demo so the screen moves.
- **Race full** — beyond `maxCountries` (6) new countries join as
  supporters of the smallest team.
- **Disconnect** — movement freezes and events queue in the
  engine; distances, teams and wins are saved and restored on
  reconnect/restart.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: country roster with one
animal per country, max countries, team-switch lock, track length,
lobby / race / podium lengths, like-to-step ratio, dash distances
per gift tier, free-dash distance, hype milestone and pulse,
animal move/surge speeds, surge cap, bot animals on/off and bot
dash rate, instruction text.

## How to test

```bash
bash tests/run-all.sh 062-flag-stampede
```

Or open `http://127.0.0.1:8901/games/062-flag-stampede/?sim=1`
and use the simulator panel.

## Test sequence (`tests/sequences/062-flag-stampede.json`)

Join flash, country joins by name (`Brazil`, `Mexico`), ISO (`JP`,
`mx`) and flag emoji (`🇧🇷`), a cheer comment, likes stepping the
Brazil jaguar, small sprint, a Mexico medium dash, large stampede
surge, share and follow free dashes, more likes, a medium dash, a
Japan small sprint, and a second large surge that carries Brazil
across the finish — the screenshot shows the podium with the
winning flag/animal and top supporters.

## Judgment calls

- **Gift mapping** is not stated on the source page; the prompt's
  suggested table is implemented verbatim (sprint / dash+dust /
  stampede surge, follow/share free dash) as editable settings.
- **Animals**: the source page names none, so the roster assigns
  one mascot animal per country (Brazil 🐆, Japan 🦊, Mexico 🐎,
  Australia 🦘…), editable in settings.
- **Scale is test-friendly** (100m track, lobby 3.5s, race cap
  14s, podium 12s) so the harness genuinely reaches a finish;
  real-stream values (1000m, 30s / 3min / 15s, dashes ×10) are in
  settings comments.
- **Camera**: instead of a tracking camera, the whole track fits
  the 9:16 frame with a flag progress strip — every animal stays
  visible at phone size, which serves the same legibility goal.
- **Teamless helpers**: gifts/shares/follows from a viewer with no
  team place them on the smallest country; likes only step an
  animal once you have joined its team.
- **Audio**: engine synth only (start whistle, dash pops, gift
  cha-ching, hype fanfare, finish fanfare); no music files ship.

## Deviation from the prompt

The prompt calls for bright cartoon 3D (Unity/Godot). This build
is a **detailed 2D canvas stand-in**: a stadium savanna track
(grandstand crowd, flag bunting, acacia trees, distance markers,
START/FINISH arch) with per-species cartoon animal sprinters —
jaguar spots, tiger stripes, lion mane, elephant trunk, kangaroo
hop, flying eagle/parrot and more — each carrying a country
jockey waving its flag, with gallop animation, dust clouds,
surge speed-lines, leader crown and podium medals. No external
assets, works fully offline.
