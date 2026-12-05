# Dune Derby — TikTok LIVE Game

A desert race where every viewer gets their own camel — or horse, in
horse mode — with their name and photo on the saddle banner. Racers
gallop across the dunes on a base speed; gifts surge them toward the
finish line. First across wins, or the furthest racer wins when the
race timer runs out. A podium crowns the top 3, then the next race
lobby opens.

## How to play (viewers)

- **💬 Comment `ME`** — join the race with your own racer (name +
  photo on the saddle banner). One racer per viewer per race; repeat
  `ME` does nothing. The exact keyword is not stated on the source
  page; `ME` is the suggested default, shown on screen. The streamer
  can enable any-comment join (`anyCommentJoin`, default off).
- **⏳ Late joiners** — during a race, `ME` queues you for the next
  race (shown on screen); the `lateJoinRule` setting can switch this
  to joining immediately at the back of the field.
- **❤️ Likes** — every 10 likes gives the liker's racer a speed
  nudge; likes from a viewer with no racer raise a shared tailwind
  that speeds up the whole field.
- **🎁 Gifts** — surges for the gifter's racer (table below).
- **🔁 Share / ➕ Follow** — a free boost for your racer.
- **🐎 Comment `HORSE` or `CAMEL`** — between races (lobby/podium),
  switches the derby mode for the next race. The current mode is
  always visible in the HUD. `alternateModes` can auto-swap modes
  every race instead.
- **Join** — a join flash at the dunes (cosmetic).

## Input → action table

A surge is extra speed (m/s) for a duration, on top of each racer's
random base gallop. One surge is active per racer at a time; further
surges queue (cap 3) so the pack stays readable. Surges sent during
the lobby fire at the start line, strongest first.

| Input | Surge | Extra speed | Duration | Effect |
|---|---|---|---|---|
| Like (per 10) | nudge | +7 m/s | 1.0s | Liker's racer; no racer → shared tailwind +3 m/s for 4s |
| Gift small (1–99) | boost | +20 m/s | 1.2s | Short speed burst |
| Gift medium (100–499) | big boost | +30 m/s | 2.0s | Longer surge with a dust trail 💨 |
| Gift large (500+) | desert storm | +45 m/s | 3.5s | Longest, fastest surge + golden storm trail 🌪️✨ |
| Share | free boost | +14 m/s | 1.2s | 10s per-viewer cooldown |
| Follow | free boost | +14 m/s | 1.2s | — |
| Join (room entry) | — | — | — | Join flash only |

## The race loop

Lobby (racers gather at the start line; the countdown starts at the
first join) → race (camera lanes show the leaders, a progress strip
tracks the whole field, top-5 leaderboard + timer/leader/distance
HUD) → first finish or timer expiry (furthest wins) → podium (top 3
with name, photo and distance, next-race countdown) → next lobby,
with queued late joiners auto-entered. Same-tick crossers are a
photo-finish: more total gift value that race wins. If the field is
smaller than `minField` (5) at the start, bot racers fill it; an
entirely empty room gets a bot race so the scene lives. Only the top
`visibleRacerCap` (12) racers render as lanes; everyone else is
tracked in the progress strip.

## Edge cases

- **Spam** — likes batched per viewer, one racer per viewer, repeat
  `ME` ignored, surge queue capped per racer, share cooldown.
- **Empty room** — bot racers fill the field to 5 and get occasional
  small surges; they are marked 🤖 and can place, but a single large
  gift outruns them.
- **Tie** — photo-finish by total gift value, then distance.
- **Disconnect** — positions and timers freeze; mode, race number
  and races completed are saved and restored.
- **Gift from a non-racer** — the gifter is entered automatically
  (at the back, mid-race) so a paid gift is never wasted; same for
  follow/share free boosts. Set `giftAutoJoin: false` to disable.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: join keyword and
any-comment join, camel/horse mode + mode keywords + auto-alternate,
late-join rule, track length, lobby/race/podium timers, visible
racer cap, bot field size and names, base speeds, the full
gift→surge table, surge queue cap, like-to-nudge ratio and tailwind
strength.

## How to test

```bash
bash tests/run-all.sh 069-dune-derby
```

Or open `http://127.0.0.1:8901/games/069-dune-derby/?sim=1` and use
the simulator panel.

## Test sequence (`tests/sequences/069-dune-derby.json`)

Join flash, four `ME` joins, a `HORSE` mode switch in the lobby,
likes from a racer (nudge) and a non-racer (shared tailwind), small
and medium gifts, share and follow free boosts, a large desert-storm
gift, a late `ME`, a cheer comment, more likes and gifts. The large
surge carries its racer across the test-length track inside the
harness window, so the screenshot shows the podium with the top 3.

## Judgment calls

- **Join keyword / gift mapping** are not stated on the source page;
  `ME` and the surge table above are the suggested defaults, all
  editable settings.
- **Test scale**: track is 160m, lobby 5s and podium 20s so the
  harness genuinely reaches the podium; real-stream values (1000m,
  30s lobby, 3-minute race cap, 15s podium) are in the settings
  comments.
- **Base gallop**: racers also move at a small random base speed so
  the field visibly races between gifts; boosts decide the winner.
- **Mode switching** is a chat keyword (`HORSE`/`CAMEL`) usable
  between races, since there is no streamer settings UI in the
  browser source; the mode is always shown in the HUD.
- **Music**: no audio files ship (offline rule); the engine synth
  plays the start horn, boost pops and the winner's fanfare.

## Deviation from the prompt

The prompt calls for a 3D desert (Unity/Godot) with a tracking
camera. This build is a **2D canvas stand-in**: layered parallax
dunes/mesas, palms, tents, a hot-air balloon, detailed drawn
camels/horses with riders (faces, outfits, gallop animation) in
sorted leader lanes with name tags, dust/golden-storm trails,
tailwind leaves, a whole-field progress strip and a drawn podium
celebration — original art only, no external assets, fully offline.
